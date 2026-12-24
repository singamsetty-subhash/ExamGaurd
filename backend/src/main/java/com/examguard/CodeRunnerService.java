package com.examguard;

import com.examguard.ApiErrors.ApiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Runs student code against visible sample input via a configured Judge0 endpoint,
 * or automatically falls back to Wandbox's public sandbox when JUDGE0_URL is unset.
 * Never executes untrusted code on the application host.
 */
@Service
public class CodeRunnerService {
    private static final Map<String, Integer> JUDGE0_LANG_IDS = Map.of(
            "C", 50,
            "CPP", 54,
            "JAVA", 62,
            "PYTHON", 71,
            "JAVASCRIPT", 63
    );

    private static final Map<String, String> WANDBOX_COMPILERS = Map.of(
            "C", "gcc-13.2.0-c",
            "CPP", "gcc-13.2.0",
            "JAVA", "openjdk-jdk-21+35",
            "PYTHON", "cpython-3.15.2",
            "JAVASCRIPT", "nodejs-20.17.0"
    );

    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();
    private final ObjectMapper mapper;
    private final String baseUrl;
    private final String apiKey;
    private final String apiHost;

    CodeRunnerService(
            ObjectMapper mapper,
            @Value("${app.judge0-url:}") String baseUrl,
            @Value("${app.judge0-api-key:}") String apiKey,
            @Value("${app.judge0-api-host:}") String apiHost) {
        this.mapper = mapper;
        this.baseUrl = baseUrl == null ? "" : baseUrl.trim().replaceAll("/+$", "");
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.apiHost = apiHost == null ? "" : apiHost.trim();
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
        return runWandbox(language, sourceCode, stdin, expectedOutput);
    }

    private Map<String, Object> runJudge0(
            String language, String sourceCode, String stdin, String expectedOutput,
            int timeLimitMs, int memoryLimitKb) {
        Integer langId = JUDGE0_LANG_IDS.get(language);
        if (langId == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Unsupported language for runner: " + language);
        }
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
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(payload)));

            if (!apiKey.isEmpty()) {
                if (!apiHost.isEmpty()) {
                    req.header("X-RapidAPI-Key", apiKey);
                    req.header("X-RapidAPI-Host", apiHost);
                } else {
                    req.header("X-Auth-Token", apiKey);
                }
            }

            HttpResponse<String> resp = client.send(req.build(), HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() >= 400) {
                throw new ApiException(HttpStatus.BAD_GATEWAY,
                        "Code runner returned HTTP " + resp.statusCode() + ". Check JUDGE0_URL / API key.");
            }

            JsonNode root = mapper.readTree(resp.body());
            JsonNode statusNode = root.path("status");
            int statusId = statusNode.path("id").asInt(0);
            String statusDesc = statusNode.path("description").asText("Unknown");
            String stdout = nullableText(root, "stdout");
            String stderr = nullableText(root, "stderr");
            String compileOutput = nullableText(root, "compile_output");
            String time = nullableText(root, "time");
            Integer memoryKb = root.path("memory").isMissingNode() || root.path("memory").isNull()
                    ? null : root.path("memory").asInt();

            boolean passed = statusId == 3 || (statusId == 4 && normalize(stdout).equals(normalize(expectedOutput)));
            return result(statusDesc, passed, stdin, expectedOutput, stdout, stderr, compileOutput, time, memoryKb);
        } catch (ApiException e) {
            throw e;
        } catch (IOException | InterruptedException e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Could not reach code runner service: " + e.getMessage());
        }
    }

    private Map<String, Object> runWandbox(
            String language, String sourceCode, String stdin, String expectedOutput) {
        String compiler = WANDBOX_COMPILERS.get(language);
        if (compiler == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Unsupported language for runner: " + language);
        }
        // Wandbox saves Java source as prog.java, so strip "public" from "public class Main".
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
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(payload)))
                    .build();

            long t0 = System.nanoTime();
            HttpResponse<String> resp = client.send(req, HttpResponse.BodyHandlers.ofString());
            double elapsedSec = (System.nanoTime() - t0) / 1_000_000_000.0;

            if (resp.statusCode() >= 400) {
                throw new ApiException(HttpStatus.BAD_GATEWAY,
                        "Sandbox runner returned HTTP " + resp.statusCode() + ". Please try again.");
            }

            JsonNode root = mapper.readTree(resp.body());
            String exitStatus = root.path("status").asText("");
            String stdout = nullableText(root, "program_output");
            String stderr = nullableText(root, "program_error");
            String compileError = nullableText(root, "compiler_error");
            String compileOut = nullableText(root, "compiler_output");
            String combinedCompile = joinNonEmpty(compileError, compileOut);

            boolean compiledOk = compileError == null || compileError.isBlank();
            boolean exitOk = "0".equals(exitStatus);
            boolean outputMatch = normalize(stdout).equals(normalize(expectedOutput));
            boolean passed = compiledOk && exitOk && outputMatch;

            String statusDesc;
            if (!compiledOk && (stdout == null || stdout.isBlank())) {
                statusDesc = "Compilation Error";
            } else if (!exitOk) {
                statusDesc = "Runtime Error";
            } else if (passed) {
                statusDesc = "Accepted";
            } else {
                statusDesc = "Wrong Answer";
            }

            return result(
                    statusDesc,
                    passed,
                    stdin,
                    expectedOutput,
                    stdout,
                    stderr,
                    combinedCompile,
                    String.format(java.util.Locale.ROOT, "%.2f", elapsedSec),
                    null
            );
        } catch (ApiException e) {
            throw e;
        } catch (IOException | InterruptedException e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Could not reach sandbox runner: " + e.getMessage());
        }
    }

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
        if (s == null) return "";
        return s.replace("\r\n", "\n").trim();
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
