package com.examguard;

import com.examguard.ApiErrors.ApiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.Stream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Runs student code against visible sample input using (in order):
 * 1. Judge0 (when JUDGE0_URL is configured — recommended isolated sandbox for production exams)
 * 2. Integrated local compilers installed on the host/container (gcc, g++, javac/java, python3, node)
 * 3. Wandbox HTTP/1.1 fallback when a compiler is not installed locally (e.g. gcc on Windows)
 */
@Service
public class CodeRunnerService {
    private static final int MAX_OUTPUT_BYTES = 64 * 1024;
    private static final Map<String, Integer> JUDGE0_LANG_IDS = Map.of(
            "C", 50, "CPP", 54, "JAVA", 62, "PYTHON", 71, "JAVASCRIPT", 63
    );
    private static final Map<String, String> WANDBOX_COMPILERS = Map.of(
            "C", "gcc-13.2.0-c",
            "CPP", "gcc-13.2.0",
            "JAVA", "openjdk-jdk-21+35",
            "PYTHON", "cpython-3.15.2",
            "JAVASCRIPT", "nodejs-20.17.0"
    );

    private final HttpClient http = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(10))
            .build();
    private final ExecutorService ioPool = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "code-runner-io");
        t.setDaemon(true);
        return t;
    });
    private final ObjectMapper mapper;
    private final String baseUrl;
    private final String apiKey;
    private final String apiHost;
    private final String pythonBin;
    private final boolean hasGcc;
    private final boolean hasGpp;
    private final boolean hasJavac;
    private final boolean hasNode;
    private final boolean hasGnuTime;
    private final Semaphore runnerSlots;

    CodeRunnerService(
            ObjectMapper mapper,
            @Value("${app.judge0-url:}") String baseUrl,
            @Value("${app.judge0-api-key:}") String apiKey,
            @Value("${app.judge0-api-host:}") String apiHost,
            @Value("${app.runner-max-concurrent:6}") int maxConcurrent) {
        this.mapper = mapper;
        this.baseUrl = baseUrl == null ? "" : baseUrl.trim().replaceAll("/+$", "");
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.apiHost = apiHost == null ? "" : apiHost.trim();
        this.hasGcc = probe("gcc", "--version");
        this.hasGpp = probe("g++", "--version");
        this.hasJavac = probe("javac", "-version") && probe("java", "-version");
        this.hasNode = probe("node", "--version");
        this.hasGnuTime = Files.isExecutable(Path.of("/usr/bin/time"));
        this.pythonBin = probe("python3", "--version") ? "python3" : (probe("python", "--version") ? "python" : null);
        this.runnerSlots = new Semaphore(Math.max(1, maxConcurrent), true);
    }

    public boolean isConfigured() {
        return !baseUrl.isEmpty();
    }

    public Map<String, Object> runSample(
            String language, String sourceCode, String stdin, String expectedOutput,
            int timeLimitMs, int memoryLimitKb) {
        if (isConfigured()) {
            return runJudge0(language, sourceCode, stdin, expectedOutput, timeLimitMs, memoryLimitKb);
        }
        if (hasLocalCompiler(language)) {
            boolean acquired = false;
            try {
                acquired = runnerSlots.tryAcquire(30, TimeUnit.SECONDS);
                if (!acquired) {
                    throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                            "Compiler queue is busy right now. Please retry in a few seconds.");
                }
                return runLocal(language, sourceCode, stdin, expectedOutput, timeLimitMs);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Execution interrupted. Please retry.");
            } finally {
                if (acquired) runnerSlots.release();
            }
        }
        return runWandbox(language, sourceCode, stdin, expectedOutput);
    }

    private boolean hasLocalCompiler(String lang) {
        return switch (lang) {
            case "C" -> hasGcc;
            case "CPP" -> hasGpp;
            case "JAVA" -> hasJavac;
            case "PYTHON" -> pythonBin != null;
            case "JAVASCRIPT" -> hasNode;
            default -> false;
        };
    }

    // ---------- 1. Judge0 (preferred for isolated production exams) ----------
    private Map<String, Object> runJudge0(
            String language, String sourceCode, String stdin, String expectedOutput,
            int timeLimitMs, int memoryLimitKb) {
        Integer langId = JUDGE0_LANG_IDS.get(language);
        if (langId == null) throw new ApiException(HttpStatus.BAD_REQUEST, "Unsupported language: " + language);
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("language_id", langId);
            payload.put("source_code", sourceCode);
            payload.put("stdin", stdin);
            payload.put("expected_output", expectedOutput);
            payload.put("cpu_time_limit", Math.max(1.0, Math.min(15.0, timeLimitMs / 1000.0)));
            payload.put("memory_limit", Math.max(16384, Math.min(512000, memoryLimitKb)));

            HttpRequest.Builder req = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + "/submissions?base64_encoded=false&wait=true"))
                    .timeout(Duration.ofSeconds(20))
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(payload)));

            if (!apiKey.isEmpty()) {
                if (!apiHost.isEmpty()) {
                    req.header("X-RapidAPI-Key", apiKey).header("X-RapidAPI-Host", apiHost);
                } else {
                    req.header("X-Auth-Token", apiKey);
                }
            }

            HttpResponse<String> resp = http.send(req.build(), HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() >= 400) {
                throw new ApiException(HttpStatus.BAD_GATEWAY, "Judge0 returned HTTP " + resp.statusCode());
            }
            JsonNode root = mapper.readTree(resp.body());
            int statusId = root.path("status").path("id").asInt(0);
            String desc = root.path("status").path("description").asText("Unknown");
            String stdout = nullableText(root, "stdout");
            String stderr = nullableText(root, "stderr");
            String compileOut = nullableText(root, "compile_output");
            String time = nullableText(root, "time");
            Integer memKb = root.path("memory").isMissingNode() || root.path("memory").isNull()
                    ? null : root.path("memory").asInt();
            boolean passed = statusId == 3 || (statusId == 4 && normalize(stdout).equals(normalize(expectedOutput)));
            return result(desc, passed, stdin, expectedOutput, stdout, stderr, compileOut, time, memKb);
        } catch (ApiException e) {
            throw e;
        } catch (IOException | InterruptedException e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Could not reach Judge0: " + e.getMessage());
        }
    }

    // ---------- 2. Integrated local compilers (gcc, g++, javac, python3, node) ----------
    private Map<String, Object> runLocal(
            String language, String sourceCode, String stdin, String expectedOutput, int timeLimitMs) {
        Path dir = null;
        int timeoutMs = Math.max(1000, Math.min(5000, timeLimitMs));
        try {
            dir = Files.createTempDirectory("examguard-run-");
            boolean isWin = System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
            List<String> compileCmd = null;
            List<String> runCmd;

            switch (language) {
                case "C" -> {
                    Path src = dir.resolve("main.c");
                    Path bin = dir.resolve(isWin ? "main.exe" : "main");
                    Files.writeString(src, sourceCode, StandardCharsets.UTF_8);
                    compileCmd = List.of("gcc", "-O2", "-pipe", src.toString(), "-lm", "-o", bin.toString());
                    runCmd = List.of(bin.toString());
                }
                case "CPP" -> {
                    Path src = dir.resolve("main.cpp");
                    Path bin = dir.resolve(isWin ? "main.exe" : "main");
                    Files.writeString(src, sourceCode, StandardCharsets.UTF_8);
                    compileCmd = List.of("g++", "-O2", "-std=c++17", "-pipe", src.toString(), "-o", bin.toString());
                    runCmd = List.of(bin.toString());
                }
                case "JAVA" -> {
                    Path src = dir.resolve("Main.java");
                    Files.writeString(src, sourceCode, StandardCharsets.UTF_8);
                    compileCmd = List.of("javac", src.toString());
                    runCmd = List.of("java", "-Xmx256m", "-cp", dir.toString(), "Main");
                }
                case "PYTHON" -> {
                    Path src = dir.resolve("main.py");
                    Files.writeString(src, sourceCode, StandardCharsets.UTF_8);
                    runCmd = List.of(pythonBin, src.toString());
                }
                case "JAVASCRIPT" -> {
                    Path src = dir.resolve("main.js");
                    Files.writeString(src, sourceCode, StandardCharsets.UTF_8);
                    runCmd = List.of("node", src.toString());
                }
                default -> throw new ApiException(HttpStatus.BAD_REQUEST, "Unsupported language: " + language);
            }

            if (compileCmd != null) {
                ExecResult comp = exec(compileCmd, dir, "", 12_000);
                if (comp.timedOut) {
                    return result("Compilation Timeout", false, stdin, expectedOutput, "", "", "Compilation timed out.", null, null);
                }
                if (comp.exitCode != 0) {
                    return result("Compilation Error", false, stdin, expectedOutput, "", "",
                            joinNonEmpty(comp.stderr, comp.stdout), null, null);
                }
            }

            List<String> finalRunCmd = runCmd;
            if (hasGnuTime) {
                finalRunCmd = new ArrayList<>();
                finalRunCmd.add("/usr/bin/time");
                finalRunCmd.add("-f");
                finalRunCmd.add("\n__EG_MEM_KB__=%M");
                finalRunCmd.addAll(runCmd);
            }
            ExecResult run = exec(finalRunCmd, dir, stdin, timeoutMs);
            Integer peakMemKb = null;
            String cleanStderr = run.stderr;
            if (hasGnuTime && cleanStderr != null && cleanStderr.contains("__EG_MEM_KB__=")) {
                int idx = cleanStderr.lastIndexOf("__EG_MEM_KB__=");
                String numPart = cleanStderr.substring(idx + "__EG_MEM_KB__=".length()).trim().split("\\s+")[0];
                try { peakMemKb = Integer.parseInt(numPart); } catch (NumberFormatException ignored) {}
                cleanStderr = cleanStderr.substring(0, idx).trim();
            }
            String elapsed = String.format(Locale.ROOT, "%.2f", run.elapsedSec);
            if (run.timedOut) {
                return result("Time Limit Exceeded", false, stdin, expectedOutput, run.stdout,
                        "Execution exceeded " + timeoutMs + " ms.", "", elapsed, peakMemKb);
            }
            if (run.exitCode != 0) {
                return result("Runtime Error", false, stdin, expectedOutput, run.stdout, cleanStderr, "", elapsed, peakMemKb);
            }
            boolean passed = normalize(run.stdout).equals(normalize(expectedOutput));
            return result(passed ? "Accepted" : "Wrong Answer", passed, stdin, expectedOutput,
                    run.stdout, cleanStderr, "", elapsed, peakMemKb);
        } catch (IOException e) {
            throw new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to run code locally: " + e.getMessage());
        } finally {
            deleteTree(dir);
        }
    }

    // ---------- 3. Wandbox HTTP/1.1 fallback ----------
    private Map<String, Object> runWandbox(
            String language, String sourceCode, String stdin, String expectedOutput) {
        String compiler = WANDBOX_COMPILERS.get(language);
        if (compiler == null) throw new ApiException(HttpStatus.BAD_REQUEST, "Unsupported language: " + language);
        String code = "JAVA".equals(language)
                ? sourceCode.replaceFirst("\\bpublic\\s+class\\s+", "class ")
                : sourceCode;
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("compiler", compiler);
            payload.put("code", code);
            payload.put("stdin", stdin);

            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://wandbox.org/api/compile.json"))
                    .timeout(Duration.ofSeconds(25))
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .header("User-Agent", "curl/8.5.0")
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(payload)))
                    .build();

            long t0 = System.nanoTime();
            HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
            double elapsedSec = (System.nanoTime() - t0) / 1_000_000_000.0;

            if (resp.statusCode() >= 400) {
                throw new ApiException(HttpStatus.BAD_GATEWAY,
                        "External compiler returned HTTP " + resp.statusCode()
                                + " for " + language + ". Install gcc/g++ locally or run in Docker to compile offline.");
            }
            JsonNode root = mapper.readTree(resp.body());
            String exitStatus = root.path("status").asText("");
            String stdout = nullableText(root, "program_output");
            String stderr = nullableText(root, "program_error");
            String compileError = nullableText(root, "compiler_error");
            String compileOut = nullableText(root, "compiler_output");
            boolean compiledOk = compileError == null || compileError.isBlank();
            boolean exitOk = "0".equals(exitStatus);
            boolean passed = compiledOk && exitOk && normalize(stdout).equals(normalize(expectedOutput));
            String desc = !compiledOk && (stdout == null || stdout.isBlank()) ? "Compilation Error"
                    : !exitOk ? "Runtime Error"
                    : passed ? "Accepted" : "Wrong Answer";
            return result(desc, passed, stdin, expectedOutput, stdout, stderr,
                    joinNonEmpty(compileError, compileOut), String.format(Locale.ROOT, "%.2f", elapsedSec), null);
        } catch (ApiException e) {
            throw e;
        } catch (IOException | InterruptedException e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Could not reach compiler service: " + e.getMessage());
        }
    }

    private ExecResult exec(List<String> cmd, Path cwd, String stdin, long timeoutMs) throws IOException {
        ProcessBuilder pb = new ProcessBuilder(cmd).directory(cwd.toFile());
        long t0 = System.nanoTime();
        Process proc = pb.start();
        Future<String> outF = ioPool.submit(() -> readLimited(proc.getInputStream()));
        Future<String> errF = ioPool.submit(() -> readLimited(proc.getErrorStream()));
        try (OutputStream os = proc.getOutputStream()) {
            if (stdin != null && !stdin.isEmpty()) {
                os.write(stdin.getBytes(StandardCharsets.UTF_8));
                os.write('\n');
                os.flush();
            }
        } catch (IOException ignored) {
            // process may exit before reading stdin
        }
        boolean finished;
        try {
            finished = proc.waitFor(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            proc.destroyForcibly();
            finished = false;
        }
        double elapsed = (System.nanoTime() - t0) / 1_000_000_000.0;
        if (!finished) {
            proc.destroyForcibly();
            return new ExecResult(-1, true, safeGet(outF), safeGet(errF), elapsed);
        }
        return new ExecResult(proc.exitValue(), false, safeGet(outF), safeGet(errF), elapsed);
    }

    private static String readLimited(InputStream is) {
        try (is) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[4096];
            int n;
            while ((n = is.read(chunk)) != -1 && buf.size() < MAX_OUTPUT_BYTES) {
                buf.write(chunk, 0, Math.min(n, MAX_OUTPUT_BYTES - buf.size()));
            }
            return buf.toString(StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "";
        }
    }

    private static String safeGet(Future<String> f) {
        try { return f.get(2, TimeUnit.SECONDS); } catch (Exception e) { return ""; }
    }

    private static boolean probe(String... cmd) {
        try {
            Process p = new ProcessBuilder(cmd).redirectErrorStream(true).start();
            p.getInputStream().readAllBytes();
            return p.waitFor(5, TimeUnit.SECONDS) && p.exitValue() == 0;
        } catch (Exception e) {
            return false;
        }
    }

    private static void deleteTree(Path dir) {
        if (dir == null) return;
        try (Stream<Path> walk = Files.walk(dir)) {
            walk.sorted(Comparator.reverseOrder()).forEach(p -> {
                try { Files.deleteIfExists(p); } catch (IOException ignored) {}
            });
        } catch (IOException ignored) {}
    }

    private record ExecResult(int exitCode, boolean timedOut, String stdout, String stderr, double elapsedSec) {}

    private static Map<String, Object> result(
            String status, boolean passed, String input, String expected,
            String stdout, String stderr, String compileOutput, String timeSec, Integer memoryKb) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", status);
        out.put("passed", passed);
        out.put("input", input);
        out.put("expectedOutput", expected);
        out.put("stdout", stdout == null ? "" : stdout);
        out.put("stderr", stderr == null ? "" : stderr);
        out.put("compileOutput", compileOutput == null ? "" : compileOutput);
        out.put("timeSec", timeSec);
        out.put("memoryKb", memoryKb);
        return out;
    }

    private static String normalize(String s) {
        return s == null ? "" : s.replace("\r\n", "\n").trim();
    }

    private static String joinNonEmpty(String a, String b) {
        String s1 = a == null ? "" : a.trim();
        String s2 = b == null ? "" : b.trim();
        if (s1.isEmpty()) return s2;
        if (s2.isEmpty()) return s1;
        return s1 + "\n" + s2;
    }

    private static String nullableText(JsonNode root, String field) {
        JsonNode n = root.path(field);
        return n.isMissingNode() || n.isNull() ? null : n.asText();
    }
}
