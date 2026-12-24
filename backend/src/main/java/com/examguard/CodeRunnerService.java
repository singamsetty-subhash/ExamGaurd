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
 * Runs student code against visible sample input via a configured Judge0 endpoint.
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

    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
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
        if (!isConfigured()) {
            throw new ApiException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "Code runner is not configured yet. Set JUDGE0_URL (and optional JUDGE0_API_KEY) to enable Run test case."
            );
        }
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

            boolean passed = statusId == 3 || (stdout != null && stdout.trim().equals(expectedOutput.trim()));

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("status", statusDesc);
            out.put("passed", passed);
            out.put("input", stdin);
            out.put("expectedOutput", expectedOutput);
            out.put("stdout", stdout == null ? "" : stdout);
            out.put("stderr", stderr == null ? "" : stderr);
            out.put("compileOutput", compileOutput == null ? "" : compileOutput);
            out.put("timeSec", time);
            out.put("memoryKb", memoryKb);
            return out;
        } catch (ApiException e) {
            throw e;
        } catch (IOException | InterruptedException e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Could not reach code runner service: " + e.getMessage());
        }
    }

    private static String nullableText(JsonNode root, String field) {
        JsonNode n = root.path(field);
        return n.isMissingNode() || n.isNull() ? null : n.asText();
    }
}
