package com.examguard;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Evaluates a submission against all test cases for its question (or sample I/O if none exist),
 * persists per-test-case metrics into submission_results, updates submission score/status,
 * and recalculates exam_results.auto_score.
 */
@Service
public class SubmissionEvaluator {
    private static final int MAX_CASES_PER_SUBMIT = 20;

    private final JdbcTemplate jdbc;
    private final CodeRunnerService runner;

    SubmissionEvaluator(JdbcTemplate jdbc, CodeRunnerService runner) {
        this.jdbc = jdbc;
        this.runner = runner;
    }

    public Map<String, Object> evaluateSubmission(long submissionId) {
        List<Map<String, Object>> subs = jdbc.queryForList("""
                SELECT s.id, s.attempt_id, s.question_id, s.language, s.source_code,
                       q.sample_input, q.sample_output, q.max_marks, q.time_limit_ms, q.memory_limit_kb
                FROM submissions s
                JOIN questions q ON q.id = s.question_id
                WHERE s.id = ?
                """, submissionId);
        if (subs.isEmpty()) return Map.of();

        var s = subs.get(0);
        long attemptId = ((Number) s.get("attempt_id")).longValue();
        long questionId = ((Number) s.get("question_id")).longValue();
        String lang = String.valueOf(s.get("language"));
        String code = String.valueOf(s.get("source_code"));
        BigDecimal maxMarks = (BigDecimal) s.get("max_marks");
        int timeLimitMs = ((Number) s.get("time_limit_ms")).intValue();
        int memoryLimitKb = ((Number) s.get("memory_limit_kb")).intValue();

        List<Map<String, Object>> cases = jdbc.queryForList("""
                SELECT id, input_data, expected_output, hidden, weight
                FROM test_cases
                WHERE question_id = ?
                ORDER BY position, id
                LIMIT ?
                """, questionId, MAX_CASES_PER_SUBMIT);

        jdbc.update("DELETE FROM submission_results WHERE submission_id = ?", submissionId);

        int passed = 0;
        int failed = 0;
        BigDecimal totalWeight = BigDecimal.ZERO;
        BigDecimal earnedWeight = BigDecimal.ZERO;
        String overallStatus = "ACCEPTED";
        boolean compileErrorHit = false;
        String compileErrMsg = "";

        if (!cases.isEmpty()) {
            for (var tc : cases) {
                long tcId = ((Number) tc.get("id")).longValue();
                BigDecimal weight = tc.get("weight") == null ? BigDecimal.ONE : (BigDecimal) tc.get("weight");
                totalWeight = totalWeight.add(weight);

                if (compileErrorHit) {
                    failed++;
                    jdbc.update("""
                            INSERT INTO submission_results (submission_id, test_case_id, status, time_ms, memory_kb)
                            VALUES (?, ?, 'COMPILATION_ERROR', NULL, NULL)
                            """, submissionId, tcId);
                    continue;
                }

                Map<String, Object> r;
                try {
                    r = runner.runSample(
                            lang, code,
                            String.valueOf(tc.get("input_data")),
                            String.valueOf(tc.get("expected_output")),
                            timeLimitMs, memoryLimitKb
                    );
                } catch (Exception e) {
                    failed++;
                    overallStatus = "INTERNAL_ERROR";
                    jdbc.update("""
                            INSERT INTO submission_results (submission_id, test_case_id, status, time_ms, memory_kb)
                            VALUES (?, ?, 'INTERNAL_ERROR', NULL, NULL)
                            """, submissionId, tcId);
                    continue;
                }

                boolean ok = Boolean.TRUE.equals(r.get("passed"));
                String statusCode = normalizeStatus(String.valueOf(r.get("status")), ok);
                Integer timeMs = parseTimeMs(r.get("timeSec"));
                Integer memoryKb = r.get("memoryKb") instanceof Number n ? n.intValue() : null;

                if (ok) {
                    passed++;
                    earnedWeight = earnedWeight.add(weight);
                } else {
                    failed++;
                    if ("ACCEPTED".equals(overallStatus)) overallStatus = statusCode;
                    if ("COMPILATION_ERROR".equals(statusCode)) {
                        compileErrorHit = true;
                        overallStatus = "COMPILATION_ERROR";
                        compileErrMsg = String.valueOf(r.getOrDefault("compileOutput", ""));
                    }
                }

                jdbc.update("""
                        INSERT INTO submission_results (submission_id, test_case_id, status, time_ms, memory_kb)
                        VALUES (?, ?, ?, ?, ?)
                        """, submissionId, tcId, statusCode, timeMs, memoryKb);
            }
        } else {
            // No rows in test_cases: evaluate against visible sample I/O so score is still accurate
            totalWeight = BigDecimal.ONE;
            try {
                Map<String, Object> r = runner.runSample(
                        lang, code,
                        String.valueOf(s.get("sample_input")),
                        String.valueOf(s.get("sample_output")),
                        timeLimitMs, memoryLimitKb
                );
                boolean ok = Boolean.TRUE.equals(r.get("passed"));
                overallStatus = normalizeStatus(String.valueOf(r.get("status")), ok);
                if (ok) {
                    passed = 1;
                    earnedWeight = BigDecimal.ONE;
                } else {
                    failed = 1;
                }
            } catch (Exception e) {
                failed = 1;
                overallStatus = "INTERNAL_ERROR";
            }
        }

        BigDecimal score = totalWeight.compareTo(BigDecimal.ZERO) > 0
                ? maxMarks.multiply(earnedWeight).divide(totalWeight, 2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;

        jdbc.update("UPDATE submissions SET status = ?, score = ? WHERE id = ?", overallStatus, score, submissionId);
        recalculateExamResult(attemptId);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", overallStatus);
        out.put("score", score);
        out.put("passed", passed);
        out.put("failed", failed);
        out.put("total", passed + failed);
        if (!compileErrMsg.isBlank()) out.put("compileError", compileErrMsg);
        return out;
    }

    public void recalculateExamResult(long attemptId) {
        BigDecimal autoScore = jdbc.queryForObject("""
                SELECT COALESCE(SUM(best_score), 0)
                FROM (
                    SELECT question_id, MAX(COALESCE(score, 0)) AS best_score
                    FROM submissions
                    WHERE attempt_id = ?
                    GROUP BY question_id
                ) t
                """, BigDecimal.class, attemptId);
        jdbc.update("""
                INSERT INTO exam_results (attempt_id, auto_score, adjustment, evaluated_at)
                VALUES (?, ?, 0, NOW())
                ON CONFLICT (attempt_id)
                DO UPDATE SET auto_score = EXCLUDED.auto_score, evaluated_at = NOW()
                """, attemptId, autoScore == null ? BigDecimal.ZERO : autoScore);
    }

    static Integer parseTimeMs(Object timeSec) {
        if (timeSec == null) return null;
        try {
            return (int) Math.round(Double.parseDouble(timeSec.toString().trim()) * 1000.0);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String normalizeStatus(String desc, boolean passed) {
        if (passed) return "ACCEPTED";
        String d = desc == null ? "" : desc.toUpperCase(Locale.ROOT);
        if (d.contains("COMPIL")) return "COMPILATION_ERROR";
        if (d.contains("TIME LIMIT") || d.contains("TIMEOUT")) return "TIME_LIMIT_EXCEEDED";
        if (d.contains("MEMORY")) return "MEMORY_LIMIT_EXCEEDED";
        if (d.contains("RUNTIME") || d.contains("SIG") || d.contains("NZEC")) return "RUNTIME_ERROR";
        if (d.contains("WRONG")) return "WRONG_ANSWER";
        return "INTERNAL_ERROR";
    }
}
