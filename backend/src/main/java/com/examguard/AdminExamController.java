package com.examguard;

import com.examguard.ApiErrors.ApiException;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin/exams")
public class AdminExamController {
    private static final Set<String> VALID_SETS = Set.of("A", "B", "C");
    private static final Set<String> VALID_LANGS = Set.of("C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT");
    private static final Set<String> VALID_ELIG = Set.of("ALL_APPROVED", "DEPARTMENT");
    private static final Set<String> VALID_STATUS = Set.of("DRAFT", "PUBLISHED", "ARCHIVED");

    record ExamReq(
            @NotBlank @Size(max = 200) String title,
            String description,
            String instructions,
            @NotNull Instant startsAt,
            @NotNull Instant endsAt,
            @Min(1) @Max(600) int durationMinutes,
            @Min(1) @Max(100) Integer maxSubmissions,
            Boolean randomizeQuestions,
            String eligibilityType,
            @Size(max = 100) String eligibilityDepartment,
            @NotEmpty List<String> languages) {}

    record StatusReq(@NotBlank String status) {}
    record RestartExamReq(@Min(5) @Max(10080) Integer openMinutes, Boolean allowAllRetake) {}
    record AdjustScoreReq(@NotNull BigDecimal adjustment, String reason) {}

    record TestCaseReq(
            @NotNull String inputData,
            @NotNull String expectedOutput,
            Boolean hidden,
            BigDecimal weight) {}

    record QuestionReq(
            @NotBlank String questionSet,
            @NotBlank @Size(max = 200) String title,
            @NotBlank String problemStatement,
            @NotBlank String inputFormat,
            @NotBlank String outputFormat,
            @NotBlank String constraintsText,
            @NotBlank String sampleInput,
            @NotBlank String sampleOutput,
            @NotNull @DecimalMin("0.01") BigDecimal maxMarks,
            @Min(100) @Max(30000) Integer timeLimitMs,
            @Min(16384) @Max(1048576) Integer memoryLimitKb,
            Integer position,
            List<@Valid TestCaseReq> testCases) {}

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final SubmissionEvaluator evaluator;
    private final int maxConcurrentDevices;

    AdminExamController(
            JdbcTemplate jdbc, ObjectMapper mapper, SubmissionEvaluator evaluator,
            @Value("${app.max-concurrent-devices:150}") int maxConcurrentDevices) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.evaluator = evaluator;
        this.maxConcurrentDevices = Math.max(1, maxConcurrentDevices);
    }

    @GetMapping
    List<Map<String, Object>> list() {
        Instant now = Instant.now();
        List<Map<String, Object>> exams = jdbc.queryForList("""
                SELECT e.id, e.title, e.description, e.instructions, e.starts_at, e.ends_at,
                       e.duration_minutes, e.max_submissions, e.randomize_questions,
                       e.eligibility_type, e.eligibility_department, e.status, e.created_at,
                       (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id AND q.deleted_at IS NULL AND q.question_set = 'A') AS set_a,
                       (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id AND q.deleted_at IS NULL AND q.question_set = 'B') AS set_b,
                       (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id AND q.deleted_at IS NULL AND q.question_set = 'C') AS set_c,
                       (SELECT COUNT(*) FROM exam_attempts a WHERE a.exam_id = e.id) AS attempt_count
                FROM exams e
                WHERE e.deleted_at IS NULL
                ORDER BY e.id DESC
                """);
        List<Map<String, Object>> out = new ArrayList<>();
        for (var e : exams) {
            long id = ((Number) e.get("id")).longValue();
            List<String> langs = jdbc.queryForList(
                    "SELECT language FROM exam_languages WHERE exam_id = ? ORDER BY language", String.class, id);
            Instant startsAt = toInstant(e.get("starts_at"));
            Instant endsAt = toInstant(e.get("ends_at"));
            String status = (String) e.get("status");
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", id);
            m.put("title", e.get("title"));
            m.put("description", nullToEmpty(e.get("description")));
            m.put("instructions", nullToEmpty(e.get("instructions")));
            m.put("startsAt", startsAt);
            m.put("endsAt", endsAt);
            m.put("durationMinutes", ((Number) e.get("duration_minutes")).intValue());
            m.put("maxSubmissions", ((Number) e.get("max_submissions")).intValue());
            m.put("randomizeQuestions", toBool(e.get("randomize_questions")));
            m.put("eligibilityType", e.get("eligibility_type"));
            m.put("eligibilityDepartment", e.get("eligibility_department"));
            m.put("status", status);
            m.put("windowState", computeWindow(status, startsAt, endsAt, now));
            m.put("languages", langs);
            m.put("setCounts", Map.of(
                    "A", ((Number) e.get("set_a")).intValue(),
                    "B", ((Number) e.get("set_b")).intValue(),
                    "C", ((Number) e.get("set_c")).intValue()));
            m.put("attemptCount", ((Number) e.get("attempt_count")).intValue());
            out.add(m);
        }
        return out;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Map<String, Object> create(Authentication auth, @Valid @RequestBody ExamReq r) {
        validateExam(r);
        Long adminId = (Long) auth.getPrincipal();
        var keys = new GeneratedKeyHolder();
        String elig = r.eligibilityType() == null ? "ALL_APPROVED" : r.eligibilityType().trim().toUpperCase(Locale.ROOT);
        String dept = "DEPARTMENT".equals(elig) ? r.eligibilityDepartment().trim() : null;
        jdbc.update(con -> {
            PreparedStatement ps = con.prepareStatement("""
                    INSERT INTO exams (title, description, instructions, starts_at, ends_at,
                                       duration_minutes, max_submissions, randomize_questions,
                                       eligibility_type, eligibility_department, status, created_by)
                    VALUES (?,?,?,?,?,?,?,?,?,?,'DRAFT',?)
                    """, Statement.RETURN_GENERATED_KEYS);
            ps.setString(1, r.title().trim());
            ps.setString(2, blankToNull(r.description()));
            ps.setString(3, blankToNull(r.instructions()));
            ps.setTimestamp(4, Timestamp.from(r.startsAt()));
            ps.setTimestamp(5, Timestamp.from(r.endsAt()));
            ps.setInt(6, r.durationMinutes());
            ps.setInt(7, r.maxSubmissions() == null ? 1 : r.maxSubmissions());
            ps.setBoolean(8, Boolean.TRUE.equals(r.randomizeQuestions()));
            ps.setString(9, elig);
            ps.setString(10, dept);
            ps.setLong(11, adminId);
            return ps;
        }, keys);
        long id = Objects.requireNonNull(keys.getKey()).longValue();
        saveLanguages(id, r.languages());
        return detail(id);
    }

    @GetMapping("/{id}")
    Map<String, Object> detail(@PathVariable long id) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT id, title, description, instructions, starts_at, ends_at,
                       duration_minutes, max_submissions, randomize_questions,
                       eligibility_type, eligibility_department, status
                FROM exams WHERE id = ? AND deleted_at IS NULL
                """, id);
        if (rows.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "Exam not found");
        var e = rows.get(0);
        Instant startsAt = toInstant(e.get("starts_at"));
        Instant endsAt = toInstant(e.get("ends_at"));
        String status = (String) e.get("status");
        List<String> langs = jdbc.queryForList(
                "SELECT language FROM exam_languages WHERE exam_id = ? ORDER BY language", String.class, id);

        List<Map<String, Object>> qs = jdbc.queryForList("""
                SELECT id, question_set, title, problem_statement, input_format, output_format,
                       constraints_text, sample_input, sample_output, max_marks,
                       time_limit_ms, memory_limit_kb, position
                FROM questions
                WHERE exam_id = ? AND deleted_at IS NULL
                ORDER BY question_set, position, id
                """, id);
        List<Map<String, Object>> questions = new ArrayList<>();
        for (var q : qs) {
            long qid = ((Number) q.get("id")).longValue();
            List<Map<String, Object>> tcs = jdbc.queryForList("""
                    SELECT id, input_data, expected_output, hidden, weight, position
                    FROM test_cases WHERE question_id = ? ORDER BY position, id
                    """, qid);
            List<Map<String, Object>> testCases = new ArrayList<>();
            for (var t : tcs) {
                Map<String, Object> tm = new LinkedHashMap<>();
                tm.put("id", ((Number) t.get("id")).longValue());
                tm.put("inputData", t.get("input_data"));
                tm.put("expectedOutput", t.get("expected_output"));
                tm.put("hidden", toBool(t.get("hidden")));
                tm.put("weight", t.get("weight"));
                testCases.add(tm);
            }
            Map<String, Object> qm = new LinkedHashMap<>();
            qm.put("id", qid);
            qm.put("questionSet", q.get("question_set"));
            qm.put("title", q.get("title"));
            qm.put("problemStatement", q.get("problem_statement"));
            qm.put("inputFormat", q.get("input_format"));
            qm.put("outputFormat", q.get("output_format"));
            qm.put("constraintsText", q.get("constraints_text"));
            qm.put("sampleInput", q.get("sample_input"));
            qm.put("sampleOutput", q.get("sample_output"));
            qm.put("maxMarks", q.get("max_marks"));
            qm.put("timeLimitMs", ((Number) q.get("time_limit_ms")).intValue());
            qm.put("memoryLimitKb", ((Number) q.get("memory_limit_kb")).intValue());
            qm.put("position", ((Number) q.get("position")).intValue());
            qm.put("testCases", testCases);
            questions.add(qm);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("title", e.get("title"));
        out.put("description", nullToEmpty(e.get("description")));
        out.put("instructions", nullToEmpty(e.get("instructions")));
        out.put("startsAt", startsAt);
        out.put("endsAt", endsAt);
        out.put("durationMinutes", ((Number) e.get("duration_minutes")).intValue());
        out.put("maxSubmissions", ((Number) e.get("max_submissions")).intValue());
        out.put("randomizeQuestions", toBool(e.get("randomize_questions")));
        out.put("eligibilityType", e.get("eligibility_type"));
        out.put("eligibilityDepartment", e.get("eligibility_department"));
        out.put("status", status);
        out.put("windowState", computeWindow(status, startsAt, endsAt, Instant.now()));
        out.put("languages", langs);
        out.put("questions", questions);
        return out;
    }

    @PatchMapping("/{id}")
    @Transactional
    Map<String, Object> update(@PathVariable long id, @Valid @RequestBody ExamReq r) {
        requireExam(id);
        validateExam(r);
        String elig = r.eligibilityType() == null ? "ALL_APPROVED" : r.eligibilityType().trim().toUpperCase(Locale.ROOT);
        String dept = "DEPARTMENT".equals(elig) ? r.eligibilityDepartment().trim() : null;
        jdbc.update("""
                UPDATE exams
                SET title = ?, description = ?, instructions = ?, starts_at = ?, ends_at = ?,
                    duration_minutes = ?, max_submissions = ?, randomize_questions = ?,
                    eligibility_type = ?, eligibility_department = ?
                WHERE id = ? AND deleted_at IS NULL
                """,
                r.title().trim(), blankToNull(r.description()), blankToNull(r.instructions()),
                Timestamp.from(r.startsAt()), Timestamp.from(r.endsAt()),
                r.durationMinutes(), r.maxSubmissions() == null ? 1 : r.maxSubmissions(),
                Boolean.TRUE.equals(r.randomizeQuestions()), elig, dept, id);
        saveLanguages(id, r.languages());
        return detail(id);
    }

    @PatchMapping("/{id}/status")
    @Transactional
    Map<String, Object> updateStatus(@PathVariable long id, @Valid @RequestBody StatusReq req) {
        requireExam(id);
        String next = req.status().trim().toUpperCase(Locale.ROOT);
        if (!VALID_STATUS.contains(next))
            throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid exam status");
        if ("PUBLISHED".equals(next)) {
            Integer qCount = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM questions WHERE exam_id = ? AND deleted_at IS NULL",
                    Integer.class, id);
            if (qCount == null || qCount == 0)
                throw new ApiException(HttpStatus.CONFLICT, "Add at least one coding question before publishing");
        }
        jdbc.update("UPDATE exams SET status = ? WHERE id = ? AND deleted_at IS NULL", next, id);
        return detail(id);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void remove(@PathVariable long id) {
        requireExam(id);
        jdbc.update("UPDATE exams SET deleted_at = NOW(3) WHERE id = ?", id);
    }

    @PostMapping("/{id}/questions")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Map<String, Object> addQuestion(@PathVariable long id, @Valid @RequestBody QuestionReq q) {
        requireExam(id);
        String set = normalizeSet(q.questionSet());
        int pos = q.position() != null ? q.position() : nextPosition(id, set);
        var keys = new GeneratedKeyHolder();
        jdbc.update(con -> {
            PreparedStatement ps = con.prepareStatement("""
                    INSERT INTO questions (exam_id, question_set, title, problem_statement, input_format,
                                           output_format, constraints_text, sample_input, sample_output,
                                           max_marks, time_limit_ms, memory_limit_kb, position)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
                    """, Statement.RETURN_GENERATED_KEYS);
            ps.setLong(1, id);
            ps.setString(2, set);
            ps.setString(3, q.title().trim());
            ps.setString(4, q.problemStatement().trim());
            ps.setString(5, q.inputFormat().trim());
            ps.setString(6, q.outputFormat().trim());
            ps.setString(7, q.constraintsText().trim());
            ps.setString(8, q.sampleInput());
            ps.setString(9, q.sampleOutput());
            ps.setBigDecimal(10, q.maxMarks());
            ps.setInt(11, q.timeLimitMs() == null ? 5000 : q.timeLimitMs());
            ps.setInt(12, q.memoryLimitKb() == null ? 262144 : q.memoryLimitKb());
            ps.setInt(13, pos);
            return ps;
        }, keys);
        long qid = Objects.requireNonNull(keys.getKey()).longValue();
        replaceTestCases(qid, q.testCases());
        return detail(id);
    }

    @PutMapping("/{examId}/questions/{qId}")
    @Transactional
    Map<String, Object> updateQuestion(@PathVariable long examId, @PathVariable long qId,
                                       @Valid @RequestBody QuestionReq q) {
        requireExam(examId);
        String set = normalizeSet(q.questionSet());
        int updated = jdbc.update("""
                UPDATE questions
                SET question_set = ?, title = ?, problem_statement = ?, input_format = ?,
                    output_format = ?, constraints_text = ?, sample_input = ?, sample_output = ?,
                    max_marks = ?, time_limit_ms = ?, memory_limit_kb = ?, position = COALESCE(?, position)
                WHERE id = ? AND exam_id = ? AND deleted_at IS NULL
                """,
                set, q.title().trim(), q.problemStatement().trim(), q.inputFormat().trim(),
                q.outputFormat().trim(), q.constraintsText().trim(), q.sampleInput(), q.sampleOutput(),
                q.maxMarks(), q.timeLimitMs() == null ? 5000 : q.timeLimitMs(),
                q.memoryLimitKb() == null ? 262144 : q.memoryLimitKb(), q.position(), qId, examId);
        if (updated == 0) throw new ApiException(HttpStatus.NOT_FOUND, "Question not found");
        if (q.testCases() != null) replaceTestCases(qId, q.testCases());
        return detail(examId);
    }

    @DeleteMapping("/{examId}/questions/{qId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void deleteQuestion(@PathVariable long examId, @PathVariable long qId) {
        requireExam(examId);
        int updated = jdbc.update(
                "UPDATE questions SET deleted_at = NOW(3) WHERE id = ? AND exam_id = ? AND deleted_at IS NULL",
                qId, examId);
        if (updated == 0) throw new ApiException(HttpStatus.NOT_FOUND, "Question not found");
    }

    @GetMapping("/{id}/monitor")
    Map<String, Object> monitor(@PathVariable long id) {
        requireExam(id);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT a.id, a.student_id, a.attempt_no, a.status, a.assigned_set, a.started_at, a.deadline_at, a.ended_at,
                       u.full_name, u.email, sp.student_id AS roll_no, sp.department,
                       (SELECT COUNT(*) FROM submissions s WHERE s.attempt_id = a.id) AS submission_count,
                       (SELECT COUNT(*) FROM violations v WHERE v.attempt_id = a.id) AS violation_count,
                       (SELECT MAX(es.last_heartbeat_at) FROM exam_sessions es WHERE es.attempt_id = a.id) AS last_heartbeat_at,
                       (SELECT COUNT(*) FROM activity_logs al WHERE al.attempt_id = a.id AND al.action = 'RETAKE_GRANTED') AS retake_granted
                FROM exam_attempts a
                JOIN users u ON u.id = a.student_id
                LEFT JOIN student_profiles sp ON sp.user_id = u.id
                WHERE a.exam_id = ?
                ORDER BY a.id DESC
                """, id);
        List<Map<String, Object>> items = new ArrayList<>();
        Map<String, Integer> setDistribution = new LinkedHashMap<>(Map.of("A", 0, "B", 0, "C", 0));
        for (var r : rows) {
            String assignedSet = (String) r.get("assigned_set");
            setDistribution.computeIfPresent(assignedSet, (k, v) -> v + 1);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("attemptId", ((Number) r.get("id")).longValue());
            m.put("attemptNo", ((Number) r.get("attempt_no")).intValue());
            m.put("fullName", r.get("full_name"));
            m.put("email", r.get("email"));
            m.put("rollNo", nullToEmpty(r.get("roll_no")));
            m.put("department", nullToEmpty(r.get("department")));
            m.put("status", r.get("status"));
            m.put("assignedSet", assignedSet);
            m.put("startedAt", toInstant(r.get("started_at")));
            m.put("deadlineAt", toInstant(r.get("deadline_at")));
            m.put("endedAt", toInstant(r.get("ended_at")));
            m.put("lastHeartbeatAt", toInstant(r.get("last_heartbeat_at")));
            m.put("submissionCount", ((Number) r.get("submission_count")).intValue());
            m.put("violationCount", ((Number) r.get("violation_count")).intValue());
            m.put("retakeGranted", ((Number) r.get("retake_granted")).intValue() > 0);
            items.add(m);
        }
        Integer activeDevices = jdbc.queryForObject("""
                SELECT COUNT(DISTINCT es.attempt_id)
                FROM exam_sessions es
                JOIN exam_attempts ea ON ea.id = es.attempt_id
                WHERE ea.status = 'IN_PROGRESS'
                  AND es.closed_at IS NULL
                  AND es.last_heartbeat_at >= ?
                """, Integer.class, Timestamp.from(Instant.now().minus(java.time.Duration.ofSeconds(45))));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("attempts", items);
        out.put("setDistribution", setDistribution);
        out.put("activeDevices", activeDevices == null ? 0 : activeDevices);
        out.put("maxDevices", maxConcurrentDevices);
        return out;
    }

    @PostMapping("/{id}/restart")
    @Transactional
    Map<String, Object> restartExam(@PathVariable long id, Authentication auth,
                                    @RequestBody(required = false) RestartExamReq req) {
        requireExam(id);
        Integer qCount = jdbc.queryForObject(
                "SELECT COUNT(*) FROM questions WHERE exam_id = ? AND deleted_at IS NULL",
                Integer.class, id);
        if (qCount == null || qCount == 0)
            throw new ApiException(HttpStatus.CONFLICT, "Add at least one coding question before restarting");

        int openMin = (req != null && req.openMinutes() != null) ? req.openMinutes() : 120;
        boolean allowAll = req != null && Boolean.TRUE.equals(req.allowAllRetake());
        Instant now = Instant.now();
        Instant newEnd = now.plus(java.time.Duration.ofMinutes(openMin));
        Long adminId = (Long) auth.getPrincipal();

        jdbc.update("""
                UPDATE exams
                SET starts_at = ?, ends_at = ?, status = 'PUBLISHED'
                WHERE id = ? AND deleted_at IS NULL
                """, Timestamp.from(now), Timestamp.from(newEnd), id);

        int retakesGranted = 0;
        if (allowAll) {
            List<Long> latestAttempts = jdbc.queryForList("""
                    SELECT a.id FROM exam_attempts a
                    WHERE a.exam_id = ?
                      AND a.id = (SELECT MAX(a2.id) FROM exam_attempts a2 WHERE a2.exam_id = a.exam_id AND a2.student_id = a.student_id)
                    """, Long.class, id);
            for (Long aid : latestAttempts) {
                if (grantRetakeInternal(id, aid, adminId, now)) retakesGranted++;
            }
        }

        Map<String, Object> result = new LinkedHashMap<>(detail(id));
        result.put("retakesGranted", retakesGranted);
        return result;
    }

    @PostMapping("/{examId}/attempts/{attemptId}/restart")
    @Transactional
    Map<String, Object> restartAttempt(@PathVariable long examId, @PathVariable long attemptId, Authentication auth) {
        requireExam(examId);
        List<Map<String, Object>> found = jdbc.queryForList(
                "SELECT id, status FROM exam_attempts WHERE id = ? AND exam_id = ?", attemptId, examId);
        if (found.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "Attempt not found");

        Long adminId = (Long) auth.getPrincipal();
        Instant now = Instant.now();
        grantRetakeInternal(examId, attemptId, adminId, now);
        return Map.of("attemptId", attemptId, "retakeGranted", true);
    }

    @DeleteMapping("/{examId}/attempts/{attemptId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void deleteAttempt(@PathVariable long examId, @PathVariable long attemptId) {
        requireExam(examId);
        Integer exists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM exam_attempts WHERE id = ? AND exam_id = ?",
                Integer.class, attemptId, examId);
        if (exists == null || exists == 0)
            throw new ApiException(HttpStatus.NOT_FOUND, "Attempt not found");

        jdbc.update("DELETE FROM submission_results WHERE submission_id IN (SELECT id FROM submissions WHERE attempt_id = ?)", attemptId);
        jdbc.update("DELETE FROM submissions WHERE attempt_id = ?", attemptId);
        jdbc.update("DELETE FROM student_answers WHERE attempt_id = ?", attemptId);
        jdbc.update("DELETE FROM violations WHERE attempt_id = ?", attemptId);
        jdbc.update("DELETE FROM activity_logs WHERE attempt_id = ?", attemptId);
        jdbc.update("DELETE FROM exam_sessions WHERE attempt_id = ?", attemptId);
        jdbc.update("DELETE FROM exam_results WHERE attempt_id = ?", attemptId);
        jdbc.update("DELETE FROM exam_attempts WHERE id = ? AND exam_id = ?", attemptId, examId);
    }

    private boolean grantRetakeInternal(long examId, long attemptId, Long adminId, Instant now) {
        // Close any active attempt/session so uq_one_active allows a fresh attempt when the student restarts
        jdbc.update("""
                UPDATE exam_attempts SET status = 'TERMINATED', ended_at = ?
                WHERE id = ? AND exam_id = ? AND status = 'IN_PROGRESS'
                """, Timestamp.from(now), attemptId, examId);
        jdbc.update("UPDATE exam_sessions SET closed_at = ? WHERE attempt_id = ? AND closed_at IS NULL",
                Timestamp.from(now), attemptId);

        Integer already = jdbc.queryForObject(
                "SELECT COUNT(*) FROM activity_logs WHERE attempt_id = ? AND action = 'RETAKE_GRANTED'",
                Integer.class, attemptId);
        if (already != null && already > 0) return false;

        jdbc.update("""
                INSERT INTO activity_logs (actor_id, attempt_id, action, details, created_at)
                VALUES (?, ?, 'RETAKE_GRANTED', ?, ?)
                """, adminId, attemptId, "{\"reason\":\"Admin restarted exam attempt\"}", Timestamp.from(now));
        return true;
    }

    @GetMapping("/{id}/results")
    Map<String, Object> examResults(@PathVariable long id) {
        requireExam(id);

        // Latest attempt per student for this exam
        List<Map<String, Object>> attempts = jdbc.queryForList("""
                SELECT a.id, a.student_id, a.attempt_no, a.status, a.assigned_set,
                       a.started_at, a.ended_at,
                       u.full_name, u.email,
                       sp.student_id AS roll_no, sp.department, sp.institution,
                       COALESCE(er.auto_score, 0) AS auto_score,
                       COALESCE(er.adjustment, 0) AS adjustment,
                       (SELECT COUNT(*) FROM violations v WHERE v.attempt_id = a.id) AS violation_count
                FROM exam_attempts a
                JOIN users u ON u.id = a.student_id
                LEFT JOIN student_profiles sp ON sp.user_id = u.id
                LEFT JOIN exam_results er ON er.attempt_id = a.id
                WHERE a.exam_id = ?
                  AND a.id = (
                      SELECT MAX(a2.id) FROM exam_attempts a2
                      WHERE a2.exam_id = a.exam_id AND a2.student_id = a.student_id
                  )
                ORDER BY a.id DESC
                """, id);

        Map<String, BigDecimal> maxMarksBySet = new HashMap<>();
        for (String set : VALID_SETS) {
            BigDecimal mm = jdbc.queryForObject("""
                    SELECT COALESCE(SUM(max_marks), 0)
                    FROM questions
                    WHERE exam_id = ? AND question_set = ? AND deleted_at IS NULL
                    """, BigDecimal.class, id, set);
            maxMarksBySet.put(set, mm == null ? BigDecimal.ZERO : mm);
        }

        List<Map<String, Object>> rows = new ArrayList<>();
        BigDecimal sumFinal = BigDecimal.ZERO;
        BigDecimal highest = BigDecimal.ZERO;
        BigDecimal maxPossibleOverall = BigDecimal.ZERO;
        int submittedCount = 0, terminatedCount = 0;
        int sumFailedRate = 0, failedRateSamples = 0;

        for (var a : attempts) {
            long aid = ((Number) a.get("id")).longValue();
            String assignedSet = String.valueOf(a.get("assigned_set"));
            String status = String.valueOf(a.get("status"));
            if ("SUBMITTED".equals(status) || "AUTO_SUBMITTED".equals(status)) submittedCount++;
            if ("TERMINATED".equals(status)) terminatedCount++;

            BigDecimal maxMarks = maxMarksBySet.getOrDefault(assignedSet, BigDecimal.ZERO);
            if (maxMarks.compareTo(maxPossibleOverall) > 0) maxPossibleOverall = maxMarks;

            // Final (latest) submission per question for this attempt
            List<Map<String, Object>> finalSubs = jdbc.queryForList("""
                    SELECT s.id, s.language, s.source_code, s.score, s.submitted_at
                    FROM submissions s
                    WHERE s.id IN (
                        SELECT MAX(id) FROM submissions WHERE attempt_id = ? GROUP BY question_id
                    )
                    ORDER BY s.id DESC
                    """, aid);

            int tcPassed = 0, tcFailed = 0;
            long sumTimeMs = 0;
            int timeCount = 0;
            Integer peakMemKb = null;
            Instant lastSubAt = null;
            BigDecimal computedAuto = BigDecimal.ZERO;
            List<String> timeComps = new ArrayList<>();
            List<String> spaceComps = new ArrayList<>();

            for (var s : finalSubs) {
                long sid = ((Number) s.get("id")).longValue();
                if (s.get("score") instanceof BigDecimal bd) computedAuto = computedAuto.add(bd);
                Instant sat = toInstant(s.get("submitted_at"));
                if (lastSubAt == null || (sat != null && sat.isAfter(lastSubAt))) lastSubAt = sat;

                var est = ComplexityEstimator.estimate(String.valueOf(s.get("language")), String.valueOf(s.get("source_code")));
                timeComps.add(est.timeComplexity());
                spaceComps.add(est.spaceComplexity());

                List<Map<String, Object>> tcr = jdbc.queryForList(
                        "SELECT status, time_ms, memory_kb FROM submission_results WHERE submission_id = ?", sid);
                for (var r : tcr) {
                    if ("ACCEPTED".equals(String.valueOf(r.get("status")))) tcPassed++;
                    else tcFailed++;
                    if (r.get("time_ms") instanceof Number n) {
                        sumTimeMs += n.longValue();
                        timeCount++;
                    }
                    if (r.get("memory_kb") instanceof Number n) {
                        int mkb = n.intValue();
                        peakMemKb = peakMemKb == null ? mkb : Math.max(peakMemKb, mkb);
                    }
                }
            }

            BigDecimal autoScore = !finalSubs.isEmpty() ? computedAuto
                    : (a.get("auto_score") instanceof BigDecimal bd ? bd : BigDecimal.ZERO);
            BigDecimal adjustment = a.get("adjustment") instanceof BigDecimal bd ? bd : BigDecimal.ZERO;
            BigDecimal finalScore = autoScore.add(adjustment);

            sumFinal = sumFinal.add(finalScore);
            if (finalScore.compareTo(highest) > 0) highest = finalScore;

            int tcTotal = tcPassed + tcFailed;
            Integer failedRatePct = tcTotal > 0 ? (int) Math.round(tcFailed * 100.0 / tcTotal) : null;
            if (failedRatePct != null) {
                sumFailedRate += failedRatePct;
                failedRateSamples++;
            }

            // Sample test run failure rate
            List<Map<String, Object>> runLogs = jdbc.queryForList(
                    "SELECT details FROM activity_logs WHERE attempt_id = ? AND action = 'TEST_RUN'", aid);
            int runTotal = 0, runFailed = 0;
            for (var rl : runLogs) {
                Object parsed = parseJson(rl.get("details"));
                if (parsed instanceof Map<?, ?> dm) {
                    runTotal++;
                    if (!Boolean.TRUE.equals(dm.get("passed"))) runFailed++;
                }
            }
            Integer runFailedRatePct = runTotal > 0 ? (int) Math.round(runFailed * 100.0 / runTotal) : null;

            Instant startedAt = toInstant(a.get("started_at"));
            Instant endedAt = toInstant(a.get("ended_at"));
            Instant finishRef = endedAt != null ? endedAt : lastSubAt;
            Long timeTakenSec = (startedAt != null && finishRef != null)
                    ? Math.max(0L, java.time.Duration.between(startedAt, finishRef).getSeconds()) : null;

            Integer pct = maxMarks.compareTo(BigDecimal.ZERO) > 0
                    ? (int) Math.round(finalScore.doubleValue() * 100.0 / maxMarks.doubleValue()) : null;

            Map<String, Object> m = new LinkedHashMap<>();
            m.put("attemptId", aid);
            m.put("attemptNo", ((Number) a.get("attempt_no")).intValue());
            m.put("fullName", a.get("full_name"));
            m.put("email", a.get("email"));
            m.put("rollNo", nullToEmpty(a.get("roll_no")));
            m.put("department", nullToEmpty(a.get("department")));
            m.put("institution", nullToEmpty(a.get("institution")));
            m.put("assignedSet", assignedSet);
            m.put("status", status);
            m.put("submissionsCount", finalSubs.size());
            m.put("autoScore", autoScore);
            m.put("adjustment", adjustment);
            m.put("finalScore", finalScore);
            m.put("maxMarks", maxMarks);
            m.put("percentage", pct);
            m.put("passedCases", tcPassed);
            m.put("failedCases", tcFailed);
            m.put("totalCases", tcTotal);
            m.put("failedRatePct", failedRatePct);
            m.put("runTotal", runTotal);
            m.put("runFailed", runFailed);
            m.put("runFailedRatePct", runFailedRatePct);
            m.put("timeTakenSec", timeTakenSec);
            m.put("avgTimeMs", timeCount > 0 ? Math.round((double) sumTimeMs / timeCount) : null);
            m.put("peakMemoryKb", peakMemKb);
            m.put("timeComplexity", timeComps.isEmpty() ? null : String.join(", ", new LinkedHashSet<>(timeComps)));
            m.put("spaceComplexity", spaceComps.isEmpty() ? null : String.join(", ", new LinkedHashSet<>(spaceComps)));
            m.put("violationCount", ((Number) a.get("violation_count")).intValue());
            m.put("startedAt", startedAt);
            m.put("endedAt", endedAt);
            rows.add(m);
        }

        // Rank by finalScore DESC, then timeTakenSec ASC, then violationCount ASC
        rows.sort((r1, r2) -> {
            int sc = ((BigDecimal) r2.get("finalScore")).compareTo((BigDecimal) r1.get("finalScore"));
            if (sc != 0) return sc;
            long t1 = r1.get("timeTakenSec") instanceof Long l ? l : Long.MAX_VALUE;
            long t2 = r2.get("timeTakenSec") instanceof Long l ? l : Long.MAX_VALUE;
            int tc = Long.compare(t1, t2);
            if (tc != 0) return tc;
            return Integer.compare((Integer) r1.get("violationCount"), (Integer) r2.get("violationCount"));
        });
        for (int i = 0; i < rows.size(); i++) {
            rows.get(i).put("rank", i + 1);
        }

        BigDecimal avgScore = !rows.isEmpty()
                ? sumFinal.divide(BigDecimal.valueOf(rows.size()), 2, java.math.RoundingMode.HALF_UP)
                : BigDecimal.ZERO;

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalStudents", rows.size());
        summary.put("submittedCount", submittedCount);
        summary.put("terminatedCount", terminatedCount);
        summary.put("avgScore", avgScore);
        summary.put("highestScore", highest);
        summary.put("maxMarks", maxPossibleOverall);
        summary.put("avgFailedRatePct", failedRateSamples > 0
                ? (int) Math.round((double) sumFailedRate / failedRateSamples) : null);

        return Map.of("summary", summary, "rows", rows);
    }

    @PatchMapping("/{examId}/attempts/{attemptId}/adjustment")
    @Transactional
    Map<String, Object> adjustScore(@PathVariable long examId, @PathVariable long attemptId,
                                    Authentication auth, @Valid @RequestBody AdjustScoreReq req) {
        requireExam(examId);
        Integer exists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM exam_attempts WHERE id = ? AND exam_id = ?",
                Integer.class, attemptId, examId);
        if (exists == null || exists == 0)
            throw new ApiException(HttpStatus.NOT_FOUND, "Attempt not found");

        evaluator.recalculateExamResult(attemptId);
        jdbc.update("UPDATE exam_results SET adjustment = ?, evaluated_at = NOW(3) WHERE attempt_id = ?",
                req.adjustment(), attemptId);

        Long adminId = (Long) auth.getPrincipal();
        Map<String, Object> log = new LinkedHashMap<>();
        log.put("adjustment", req.adjustment());
        log.put("reason", req.reason() == null ? "" : req.reason().trim());
        try {
            jdbc.update("""
                    INSERT INTO activity_logs (actor_id, attempt_id, action, details, created_at)
                    VALUES (?, ?, 'SCORE_ADJUSTED', ?, NOW(3))
                    """, adminId, attemptId, mapper.writeValueAsString(log));
        } catch (JsonProcessingException ignored) {}

        return Map.of("attemptId", attemptId, "adjustment", req.adjustment());
    }

    @PostMapping("/{examId}/attempts/{attemptId}/evaluate")
    @Transactional
    Map<String, Object> evaluateAttempt(@PathVariable long examId, @PathVariable long attemptId) {
        requireExam(examId);
        List<Long> subIds = jdbc.queryForList(
                "SELECT id FROM submissions WHERE attempt_id = ? ORDER BY id ASC",
                Long.class, attemptId);
        for (Long sid : subIds) {
            evaluator.evaluateSubmission(sid);
        }
        return attemptDetail(examId, attemptId);
    }

    @GetMapping("/{examId}/attempts/{attemptId}")
    Map<String, Object> attemptDetail(@PathVariable long examId, @PathVariable long attemptId) {
        requireExam(examId);
        List<Map<String, Object>> attempts = jdbc.queryForList("""
                SELECT a.id, a.attempt_no, a.status, a.assigned_set, a.started_at, a.deadline_at, a.ended_at,
                       u.full_name, u.email, sp.student_id AS roll_no
                FROM exam_attempts a
                JOIN users u ON u.id = a.student_id
                LEFT JOIN student_profiles sp ON sp.user_id = u.id
                WHERE a.id = ? AND a.exam_id = ?
                """, attemptId, examId);
        if (attempts.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "Attempt not found");
        var a = attempts.get(0);
        Instant startedAt = toInstant(a.get("started_at"));
        Instant endedAt = toInstant(a.get("ended_at"));
        String assignedSet = String.valueOf(a.get("assigned_set"));

        BigDecimal totalMaxMarks = jdbc.queryForObject("""
                SELECT COALESCE(SUM(max_marks), 0)
                FROM questions
                WHERE exam_id = ? AND question_set = ? AND deleted_at IS NULL
                """, BigDecimal.class, examId, assignedSet);

        List<Map<String, Object>> subs = jdbc.queryForList("""
                SELECT s.id, s.question_id, q.title AS question_title, q.max_marks,
                       s.language, s.source_code, s.status, s.score, s.submitted_at
                FROM submissions s
                JOIN questions q ON q.id = s.question_id
                WHERE s.attempt_id = ?
                ORDER BY s.id DESC
                """, attemptId);
        List<Map<String, Object>> violations = jdbc.queryForList("""
                SELECT id, type, details, created_at
                FROM violations WHERE attempt_id = ? ORDER BY id DESC
                """, attemptId);

        // Test run stats from activity_logs (TEST_RUN)
        List<Map<String, Object>> runLogs = jdbc.queryForList("""
                SELECT details FROM activity_logs
                WHERE attempt_id = ? AND action = 'TEST_RUN'
                """, attemptId);
        int totalRuns = 0, failedRuns = 0, passedRuns = 0;
        for (var rl : runLogs) {
            Object parsed = parseJson(rl.get("details"));
            if (parsed instanceof Map<?, ?> dm) {
                totalRuns++;
                if (Boolean.TRUE.equals(dm.get("passed"))) passedRuns++;
                else failedRuns++;
            }
        }
        int runFailedRatePct = totalRuns > 0 ? (int) Math.round(failedRuns * 100.0 / totalRuns) : 0;

        int overallPassedCases = 0, overallFailedCases = 0;
        Integer peakMemoryKb = null;
        long totalTimeMs = 0;
        int timeSamples = 0;
        Instant lastSubmittedAt = null;
        Map<Long, BigDecimal> finalScoreByQ = new HashMap<>();
        Set<Long> seenQuestions = new HashSet<>();

        List<Map<String, Object>> subOut = new ArrayList<>();
        for (var s : subs) {
            long sid = ((Number) s.get("id")).longValue();
            long qid = ((Number) s.get("question_id")).longValue();
            boolean isFinal = seenQuestions.add(qid); // subs are ordered DESC by id
            String lang = String.valueOf(s.get("language"));
            String code = String.valueOf(s.get("source_code"));
            Instant submittedAt = toInstant(s.get("submitted_at"));
            if (lastSubmittedAt == null || (submittedAt != null && submittedAt.isAfter(lastSubmittedAt))) {
                lastSubmittedAt = submittedAt;
            }
            Long timeTakenSec = (startedAt != null && submittedAt != null)
                    ? Math.max(0L, java.time.Duration.between(startedAt, submittedAt).getSeconds()) : null;

            BigDecimal score = s.get("score") instanceof BigDecimal bd ? bd : null;
            if (isFinal && score != null) {
                finalScoreByQ.put(qid, score);
            }

            List<Map<String, Object>> tcrRows = jdbc.queryForList("""
                    SELECT sr.test_case_id, tc.hidden, sr.status, sr.time_ms, sr.memory_kb
                    FROM submission_results sr
                    LEFT JOIN test_cases tc ON tc.id = sr.test_case_id
                    WHERE sr.submission_id = ?
                    ORDER BY (tc.position IS NULL), tc.position, sr.test_case_id
                    """, sid);

            int tcPassed = 0, tcFailed = 0;
            Integer subMaxTimeMs = null, subMaxMemKb = null;
            long subSumTime = 0;
            int subTimeCount = 0;
            List<Map<String, Object>> tcrOut = new ArrayList<>();
            for (var r : tcrRows) {
                String st = String.valueOf(r.get("status"));
                if ("ACCEPTED".equals(st)) tcPassed++;
                else tcFailed++;
                Integer tms = r.get("time_ms") instanceof Number n ? n.intValue() : null;
                Integer mkb = r.get("memory_kb") instanceof Number n ? n.intValue() : null;
                if (tms != null) {
                    subMaxTimeMs = subMaxTimeMs == null ? tms : Math.max(subMaxTimeMs, tms);
                    subSumTime += tms;
                    subTimeCount++;
                    totalTimeMs += tms;
                    timeSamples++;
                }
                if (mkb != null) {
                    subMaxMemKb = subMaxMemKb == null ? mkb : Math.max(subMaxMemKb, mkb);
                    peakMemoryKb = peakMemoryKb == null ? mkb : Math.max(peakMemoryKb, mkb);
                }
                Map<String, Object> tm = new LinkedHashMap<>();
                tm.put("testCaseId", ((Number) r.get("test_case_id")).longValue());
                tm.put("hidden", toBool(r.get("hidden")));
                tm.put("status", st);
                tm.put("timeMs", tms);
                tm.put("memoryKb", mkb);
                tcrOut.add(tm);
            }
            int tcTotal = tcPassed + tcFailed;
            overallPassedCases += tcPassed;
            overallFailedCases += tcFailed;
            Integer failedRatePct = tcTotal > 0 ? (int) Math.round(tcFailed * 100.0 / tcTotal) : null;

            ComplexityEstimator.Estimate est = ComplexityEstimator.estimate(lang, code);

            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", sid);
            m.put("questionId", qid);
            m.put("questionTitle", s.get("question_title"));
            m.put("maxMarks", s.get("max_marks"));
            m.put("score", score);
            m.put("language", lang);
            m.put("sourceCode", code);
            m.put("status", s.get("status"));
            m.put("submittedAt", submittedAt);
            m.put("timeTakenSec", timeTakenSec);
            m.put("testCasesPassed", tcPassed);
            m.put("testCasesFailed", tcFailed);
            m.put("testCasesTotal", tcTotal);
            m.put("failedRatePct", failedRatePct);
            m.put("avgTimeMs", subTimeCount > 0 ? Math.round((double) subSumTime / subTimeCount) : null);
            m.put("maxTimeMs", subMaxTimeMs);
            m.put("maxMemoryKb", subMaxMemKb);
            m.put("timeComplexity", est.timeComplexity());
            m.put("spaceComplexity", est.spaceComplexity());
            m.put("isFinal", isFinal);
            m.put("testCaseResults", tcrOut);
            subOut.add(m);
        }

        BigDecimal autoScore = finalScoreByQ.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add);
        Instant finishRef = endedAt != null ? endedAt : lastSubmittedAt;
        Long timeTakenTotalSec = (startedAt != null && finishRef != null)
                ? Math.max(0L, java.time.Duration.between(startedAt, finishRef).getSeconds()) : null;
        int overallTcTotal = overallPassedCases + overallFailedCases;
        Integer overallFailedRatePct = overallTcTotal > 0
                ? (int) Math.round(overallFailedCases * 100.0 / overallTcTotal) : null;

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("attemptId", attemptId);
        out.put("attemptNo", ((Number) a.get("attempt_no")).intValue());
        out.put("fullName", a.get("full_name"));
        out.put("email", a.get("email"));
        out.put("rollNo", nullToEmpty(a.get("roll_no")));
        out.put("status", a.get("status"));
        out.put("assignedSet", assignedSet);
        out.put("startedAt", startedAt);
        out.put("deadlineAt", toInstant(a.get("deadline_at")));
        out.put("endedAt", endedAt);
        out.put("timeTakenTotalSec", timeTakenTotalSec);
        out.put("autoScore", autoScore);
        out.put("totalMaxMarks", totalMaxMarks == null ? BigDecimal.ZERO : totalMaxMarks);
        out.put("overallPassedCases", overallPassedCases);
        out.put("overallFailedCases", overallFailedCases);
        out.put("overallTotalCases", overallTcTotal);
        out.put("overallFailedRatePct", overallFailedRatePct);
        out.put("avgTimeMs", timeSamples > 0 ? Math.round((double) totalTimeMs / timeSamples) : null);
        out.put("peakMemoryKb", peakMemoryKb);
        out.put("runStats", Map.of(
                "totalRuns", totalRuns,
                "passedRuns", passedRuns,
                "failedRuns", failedRuns,
                "failedRatePct", runFailedRatePct
        ));
        out.put("submissions", subOut);
        out.put("violations", violations.stream().map(v -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", ((Number) v.get("id")).longValue());
            m.put("type", v.get("type"));
            m.put("details", parseJson(v.get("details")));
            m.put("createdAt", toInstant(v.get("created_at")));
            return m;
        }).toList());
        return out;
    }

    private void validateExam(ExamReq r) {
        if (!r.endsAt().isAfter(r.startsAt()))
            throw new ApiException(HttpStatus.BAD_REQUEST, "End time must be after start time");
        String elig = r.eligibilityType() == null ? "ALL_APPROVED" : r.eligibilityType().trim().toUpperCase(Locale.ROOT);
        if (!VALID_ELIG.contains(elig))
            throw new ApiException(HttpStatus.BAD_REQUEST, "Unsupported eligibility type");
        if ("DEPARTMENT".equals(elig) && (r.eligibilityDepartment() == null || r.eligibilityDepartment().isBlank()))
            throw new ApiException(HttpStatus.BAD_REQUEST, "Department is required for department eligibility");
        for (String lang : r.languages()) {
            if (!VALID_LANGS.contains(lang.trim().toUpperCase(Locale.ROOT)))
                throw new ApiException(HttpStatus.BAD_REQUEST, "Unsupported language: " + lang);
        }
    }

    private void saveLanguages(long examId, List<String> langs) {
        jdbc.update("DELETE FROM exam_languages WHERE exam_id = ?", examId);
        Set<String> unique = new LinkedHashSet<>();
        for (String l : langs) unique.add(l.trim().toUpperCase(Locale.ROOT));
        for (String l : unique)
            jdbc.update("INSERT INTO exam_languages (exam_id, language) VALUES (?,?)", examId, l);
    }

    private void replaceTestCases(long questionId, List<TestCaseReq> cases) {
        if (cases == null) return;
        jdbc.update("DELETE FROM test_cases WHERE question_id = ?", questionId);
        int pos = 0;
        for (TestCaseReq tc : cases) {
            BigDecimal weight = tc.weight() == null ? BigDecimal.ONE : tc.weight();
            jdbc.update("""
                    INSERT INTO test_cases (question_id, input_data, expected_output, hidden, weight, position)
                    VALUES (?,?,?,?,?,?)
                    """, questionId, tc.inputData(), tc.expectedOutput(),
                    tc.hidden() == null || tc.hidden(), weight, pos++);
        }
    }

    private void requireExam(long id) {
        Integer found = jdbc.queryForObject(
                "SELECT COUNT(*) FROM exams WHERE id = ? AND deleted_at IS NULL", Integer.class, id);
        if (found == null || found == 0) throw new ApiException(HttpStatus.NOT_FOUND, "Exam not found");
    }

    private int nextPosition(long examId, String set) {
        Integer max = jdbc.queryForObject(
                "SELECT COALESCE(MAX(position), -1) FROM questions WHERE exam_id = ? AND question_set = ? AND deleted_at IS NULL",
                Integer.class, examId, set);
        return (max == null ? -1 : max) + 1;
    }

    private static String normalizeSet(String s) {
        String up = s.trim().toUpperCase(Locale.ROOT);
        if (!VALID_SETS.contains(up))
            throw new ApiException(HttpStatus.BAD_REQUEST, "Question set must be A, B, or C");
        return up;
    }

    private static String computeWindow(String status, Instant start, Instant end, Instant now) {
        if ("DRAFT".equals(status) || "ARCHIVED".equals(status)) return status;
        if (now.isBefore(start)) return "SCHEDULED";
        if (now.isBefore(end)) return "ACTIVE";
        return "ENDED";
    }

    private Object parseJson(Object raw) {
        if (raw == null) return null;
        try {
            return mapper.readValue(raw.toString(), Object.class);
        } catch (JsonProcessingException e) {
            return raw.toString();
        }
    }

    static Instant toInstant(Object o) {
        if (o == null) return null;
        if (o instanceof Instant i) return i;
        if (o instanceof Timestamp t) return t.toInstant();
        if (o instanceof java.time.OffsetDateTime odt) return odt.toInstant();
        if (o instanceof java.time.LocalDateTime ldt) return ldt.toInstant(java.time.ZoneOffset.UTC);
        return Instant.parse(o.toString());
    }

    static boolean toBool(Object o) {
        if (o instanceof Boolean b) return b;
        if (o instanceof Number n) return n.intValue() != 0;
        return Boolean.parseBoolean(String.valueOf(o));
    }

    private static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }
    private static String nullToEmpty(Object s) { return s == null ? "" : s.toString(); }
}
