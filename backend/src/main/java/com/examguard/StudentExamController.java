package com.examguard;

import com.examguard.ApiErrors.ApiException;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.SecureRandom;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Duration;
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
@RequestMapping("/api/student")
public class StudentExamController {
    private static final SecureRandom RNG = new SecureRandom();
    private static final int MAX_VIOLATIONS = 1;
    private static final Set<String> VIOLATION_TYPES = Set.of(
            "TAB_HIDDEN", "FOCUS_LOST", "FULLSCREEN_EXIT", "COPY", "PASTE", "CUT", "NAVIGATION");
    private static final Set<String> STRIKE_TYPES = Set.of(
            "TAB_HIDDEN", "FOCUS_LOST", "FULLSCREEN_EXIT");

    record DraftReq(@NotNull Long questionId, @NotBlank String language, @NotNull String sourceCode) {}
    record RunReq(@NotNull Long questionId, @NotBlank String language, @NotNull String sourceCode) {}
    record SubmitReq(@NotNull Long questionId, @NotBlank String language,
                     @NotNull String sourceCode, @NotBlank @Size(max = 36) String idempotencyKey) {}
    record HeartbeatReq(String sessionId) {}
    record ViolationReq(String sessionId, @NotBlank String type, Map<String, Object> details) {}

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final CodeRunnerService runner;
    private final SubmissionEvaluator evaluator;
    private final int maxConcurrentDevices;

    StudentExamController(
            JdbcTemplate jdbc, ObjectMapper mapper, CodeRunnerService runner,
            SubmissionEvaluator evaluator,
            @Value("${app.max-concurrent-devices:150}") int maxConcurrentDevices) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.runner = runner;
        this.evaluator = evaluator;
        this.maxConcurrentDevices = Math.max(1, maxConcurrentDevices);
    }

    @GetMapping("/exams")
    @Transactional
    List<Map<String, Object>> listExams(Authentication auth) {
        long studentId = (Long) auth.getPrincipal();
        Instant now = Instant.now();
        String dept = jdbc.queryForList(
                "SELECT department FROM student_profiles WHERE user_id = ?", String.class, studentId)
                .stream().findFirst().orElse("");

        List<Map<String, Object>> exams = jdbc.queryForList("""
                SELECT e.id, e.title, e.description, e.instructions, e.starts_at, e.ends_at,
                       e.duration_minutes, e.max_submissions, e.eligibility_type, e.eligibility_department
                FROM exams e
                WHERE e.deleted_at IS NULL AND e.status = 'PUBLISHED'
                  AND (e.eligibility_type = 'ALL_APPROVED'
                       OR (e.eligibility_type = 'DEPARTMENT' AND LOWER(e.eligibility_department) = LOWER(?)))
                ORDER BY e.starts_at ASC, e.id DESC
                """, dept);

        List<Map<String, Object>> out = new ArrayList<>();
        for (var e : exams) {
            long examId = ((Number) e.get("id")).longValue();
            Instant startsAt = AdminExamController.toInstant(e.get("starts_at"));
            Instant endsAt = AdminExamController.toInstant(e.get("ends_at"));
            List<String> langs = jdbc.queryForList(
                    "SELECT language FROM exam_languages WHERE exam_id = ? ORDER BY language", String.class, examId);
            List<String> availableSets = jdbc.queryForList("""
                    SELECT DISTINCT question_set FROM questions
                    WHERE exam_id = ? AND deleted_at IS NULL ORDER BY question_set
                    """, String.class, examId);

            // Latest attempt for this student
            List<Map<String, Object>> attemptRows = jdbc.queryForList("""
                    SELECT a.id, a.status, a.assigned_set, a.started_at, a.deadline_at, a.ended_at,
                           (SELECT COUNT(*) FROM activity_logs al WHERE al.attempt_id = a.id AND al.action = 'RETAKE_GRANTED') AS retake_granted
                    FROM exam_attempts a WHERE a.exam_id = ? AND a.student_id = ?
                    ORDER BY a.id DESC LIMIT 1
                    """, examId, studentId);

            Map<String, Object> attempt = null;
            if (!attemptRows.isEmpty()) {
                var a = attemptRows.get(0);
                boolean retakeGranted = ((Number) a.get("retake_granted")).intValue() > 0;
                if (!retakeGranted) {
                    long attemptId = ((Number) a.get("id")).longValue();
                    String status = autoCloseIfExpired(attemptId, (String) a.get("status"),
                            AdminExamController.toInstant(a.get("deadline_at")), now);
                    attempt = new LinkedHashMap<>();
                    attempt.put("id", attemptId);
                    attempt.put("status", status);
                    attempt.put("assignedSet", a.get("assigned_set"));
                    attempt.put("startedAt", AdminExamController.toInstant(a.get("started_at")));
                    attempt.put("deadlineAt", AdminExamController.toInstant(a.get("deadline_at")));
                    attempt.put("endedAt", AdminExamController.toInstant(a.get("ended_at")));
                }
            }

            String window = now.isBefore(startsAt) ? "UPCOMING" : now.isBefore(endsAt) ? "ACTIVE" : "ENDED";
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", examId);
            m.put("title", e.get("title"));
            m.put("description", e.get("description") == null ? "" : e.get("description"));
            m.put("instructions", e.get("instructions") == null ? "" : e.get("instructions"));
            m.put("startsAt", startsAt);
            m.put("endsAt", endsAt);
            m.put("durationMinutes", ((Number) e.get("duration_minutes")).intValue());
            m.put("maxSubmissions", ((Number) e.get("max_submissions")).intValue());
            m.put("languages", langs);
            m.put("setCount", availableSets.size());
            m.put("windowState", window);
            m.put("serverNow", now);
            m.put("attempt", attempt);
            out.add(m);
        }
        return out;
    }

    @PostMapping("/exams/{id}/start")
    @Transactional
    Map<String, Object> startExam(@PathVariable long id, Authentication auth, HttpServletRequest req) {
        long studentId = (Long) auth.getPrincipal();
        Instant now = Instant.now();

        Map<String, Object> exam = requireEligibleExam(id, studentId);
        Instant startsAt = AdminExamController.toInstant(exam.get("starts_at"));
        Instant endsAt = AdminExamController.toInstant(exam.get("ends_at"));

        // Resume existing active attempt if present, or allow fresh retake if admin granted one
        List<Map<String, Object>> existing = jdbc.queryForList("""
                SELECT a.id, a.attempt_no, a.status, a.assigned_set, a.deadline_at,
                       (SELECT COUNT(*) FROM activity_logs al WHERE al.attempt_id = a.id AND al.action = 'RETAKE_GRANTED') AS retake_granted
                FROM exam_attempts a WHERE a.exam_id = ? AND a.student_id = ?
                ORDER BY a.id DESC LIMIT 1
                """, id, studentId);
        int nextAttemptNo = 1;
        if (!existing.isEmpty()) {
            var a = existing.get(0);
            long attemptId = ((Number) a.get("id")).longValue();
            int prevNo = ((Number) a.get("attempt_no")).intValue();
            boolean retakeGranted = ((Number) a.get("retake_granted")).intValue() > 0;
            String status = autoCloseIfExpired(attemptId, (String) a.get("status"),
                    AdminExamController.toInstant(a.get("deadline_at")), now);
            if ("IN_PROGRESS".equals(status) && !retakeGranted) {
                String sessionId = createSession(attemptId, req);
                return Map.of("attemptId", attemptId, "sessionId", sessionId,
                        "assignedSet", a.get("assigned_set"), "resumed", true);
            }
            if (!retakeGranted) {
                throw new ApiException(HttpStatus.CONFLICT, "You have already completed this examination");
            }
            nextAttemptNo = prevNo + 1;
        }

        if (now.isBefore(startsAt))
            throw new ApiException(HttpStatus.CONFLICT, "This examination has not started yet");
        if (!now.isBefore(endsAt))
            throw new ApiException(HttpStatus.CONFLICT, "This examination window has ended");

        Integer activeDevices = jdbc.queryForObject("""
                SELECT COUNT(DISTINCT es.attempt_id)
                FROM exam_sessions es
                JOIN exam_attempts ea ON ea.id = es.attempt_id
                WHERE ea.status = 'IN_PROGRESS'
                  AND es.closed_at IS NULL
                  AND es.last_heartbeat_at >= ?
                """, Integer.class, Timestamp.from(now.minus(Duration.ofSeconds(45))));
        if (activeDevices != null && activeDevices >= maxConcurrentDevices) {
            throw new ApiException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "Exam capacity reached (" + maxConcurrentDevices + " active devices online). Please wait a moment and try again."
            );
        }

        List<String> availableSets = jdbc.queryForList("""
                SELECT DISTINCT question_set FROM questions
                WHERE exam_id = ? AND deleted_at IS NULL ORDER BY question_set
                """, String.class, id);
        if (availableSets.isEmpty())
            throw new ApiException(HttpStatus.CONFLICT, "This examination has no questions yet");

        // Randomly assign one of the populated question sets (A, B, or C)
        String assignedSet = availableSets.get(RNG.nextInt(availableSets.size()));

        List<Long> qIds = new ArrayList<>(jdbc.queryForList("""
                SELECT id FROM questions
                WHERE exam_id = ? AND question_set = ? AND deleted_at IS NULL
                ORDER BY position, id
                """, Long.class, id, assignedSet));
        if (AdminExamController.toBool(exam.get("randomize_questions"))) {
            Collections.shuffle(qIds, RNG);
        }

        int durationMin = ((Number) exam.get("duration_minutes")).intValue();
        Instant cap = now.plus(Duration.ofMinutes(durationMin));
        Instant deadline = cap.isBefore(endsAt) ? cap : endsAt;
        String orderJson = toJson(qIds);

        final int attemptNo = nextAttemptNo;
        var keys = new GeneratedKeyHolder();
        jdbc.update(con -> {
            PreparedStatement ps = con.prepareStatement("""
                    INSERT INTO exam_attempts (exam_id, student_id, attempt_no, status, assigned_set,
                                               question_order, started_at, deadline_at)
                    VALUES (?,?,?,'IN_PROGRESS',?,?,?,?)
                    """, Statement.RETURN_GENERATED_KEYS);
            ps.setLong(1, id);
            ps.setLong(2, studentId);
            ps.setInt(3, attemptNo);
            ps.setString(4, assignedSet);
            ps.setString(5, orderJson);
            ps.setTimestamp(6, Timestamp.from(now));
            ps.setTimestamp(7, Timestamp.from(deadline));
            return ps;
        }, keys);
        long attemptId = Objects.requireNonNull(keys.getKey()).longValue();
        String sessionId = createSession(attemptId, req);
        return Map.of("attemptId", attemptId, "sessionId", sessionId,
                "assignedSet", assignedSet, "resumed", false);
    }

    @GetMapping("/attempts/{attemptId}")
    @Transactional
    Map<String, Object> workspace(@PathVariable long attemptId, Authentication auth) {
        long studentId = (Long) auth.getPrincipal();
        Instant now = Instant.now();
        Map<String, Object> a = requireAttempt(attemptId, studentId);
        long examId = ((Number) a.get("exam_id")).longValue();
        String assignedSet = (String) a.get("assigned_set");
        Instant deadline = AdminExamController.toInstant(a.get("deadline_at"));
        String status = autoCloseIfExpired(attemptId, (String) a.get("status"), deadline, now);

        List<String> langs = jdbc.queryForList(
                "SELECT language FROM exam_languages WHERE exam_id = ? ORDER BY language", String.class, examId);

        List<Map<String, Object>> qRows = jdbc.queryForList("""
                SELECT id, title, problem_statement, input_format, output_format, constraints_text,
                       sample_input, sample_output, max_marks, time_limit_ms, memory_limit_kb, position
                FROM questions
                WHERE exam_id = ? AND question_set = ? AND deleted_at IS NULL
                ORDER BY position, id
                """, examId, assignedSet);

        Map<Long, Map<String, Object>> byId = new LinkedHashMap<>();
        for (var q : qRows) {
            long qid = ((Number) q.get("id")).longValue();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", qid);
            m.put("title", q.get("title"));
            m.put("problemStatement", q.get("problem_statement"));
            m.put("inputFormat", q.get("input_format"));
            m.put("outputFormat", q.get("output_format"));
            m.put("constraintsText", q.get("constraints_text"));
            m.put("sampleInput", q.get("sample_input"));
            m.put("sampleOutput", q.get("sample_output"));
            m.put("maxMarks", q.get("max_marks"));
            m.put("timeLimitMs", ((Number) q.get("time_limit_ms")).intValue());
            m.put("memoryLimitKb", ((Number) q.get("memory_limit_kb")).intValue());
            byId.put(qid, m);
        }

        List<Map<String, Object>> orderedQuestions = new ArrayList<>();
        for (Long qid : parseOrder(a.get("question_order"))) {
            Map<String, Object> found = byId.remove(qid);
            if (found != null) orderedQuestions.add(found);
        }
        orderedQuestions.addAll(byId.values());

        List<Map<String, Object>> draftRows = jdbc.queryForList(
                "SELECT question_id, language, source_code, saved_at FROM student_answers WHERE attempt_id = ?",
                attemptId);
        List<Map<String, Object>> drafts = draftRows.stream().map(d -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("questionId", ((Number) d.get("question_id")).longValue());
            m.put("language", d.get("language"));
            m.put("sourceCode", d.get("source_code"));
            m.put("savedAt", AdminExamController.toInstant(d.get("saved_at")));
            return m;
        }).toList();

        List<Map<String, Object>> subRows = jdbc.queryForList("""
                SELECT id, question_id, language, source_code, status, submitted_at
                FROM submissions WHERE attempt_id = ? ORDER BY id DESC
                """, attemptId);
        List<Map<String, Object>> submissions = subRows.stream().map(s -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", ((Number) s.get("id")).longValue());
            m.put("questionId", ((Number) s.get("question_id")).longValue());
            m.put("language", s.get("language"));
            m.put("sourceCode", s.get("source_code"));
            m.put("status", s.get("status"));
            m.put("submittedAt", AdminExamController.toInstant(s.get("submitted_at")));
            return m;
        }).toList();

        Integer violations = jdbc.queryForObject(
                "SELECT COUNT(*) FROM violations WHERE attempt_id = ?", Integer.class, attemptId);
        Integer strikes = jdbc.queryForObject(
                "SELECT COUNT(*) FROM violations WHERE attempt_id = ? AND type IN ('TAB_HIDDEN','FOCUS_LOST','FULLSCREEN_EXIT')",
                Integer.class, attemptId);
        String latestSession = jdbc.queryForList(
                "SELECT id FROM exam_sessions WHERE attempt_id = ? ORDER BY created_at DESC LIMIT 1",
                String.class, attemptId).stream().findFirst().orElse("");

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("attemptId", attemptId);
        out.put("examId", examId);
        out.put("examTitle", a.get("exam_title"));
        out.put("instructions", a.get("instructions") == null ? "" : a.get("instructions"));
        out.put("maxSubmissions", ((Number) a.get("max_submissions")).intValue());
        out.put("status", status);
        out.put("assignedSet", assignedSet);
        out.put("sessionId", latestSession);
        out.put("startedAt", AdminExamController.toInstant(a.get("started_at")));
        out.put("deadlineAt", deadline);
        out.put("endedAt", AdminExamController.toInstant(a.get("ended_at")));
        out.put("serverNow", now);
        out.put("languages", langs);
        out.put("questions", orderedQuestions);
        out.put("drafts", drafts);
        out.put("submissions", submissions);
        out.put("violationCount", violations == null ? 0 : violations);
        out.put("strikeCount", strikes == null ? 0 : strikes);
        out.put("maxViolations", MAX_VIOLATIONS);
        return out;
    }

    @PutMapping("/attempts/{attemptId}/draft")
    @Transactional
    Map<String, Object> saveDraft(@PathVariable long attemptId, Authentication auth,
                                  @Valid @RequestBody DraftReq r) {
        long studentId = (Long) auth.getPrincipal();
        Instant now = Instant.now();
        Map<String, Object> a = requireActiveAttempt(attemptId, studentId, now);
        long examId = ((Number) a.get("exam_id")).longValue();
        String assignedSet = (String) a.get("assigned_set");
        String lang = r.language().trim().toUpperCase(Locale.ROOT);
        requireAllowedLanguage(examId, lang);
        requireQuestionInSet(examId, assignedSet, r.questionId());

        jdbc.update("""
                INSERT INTO student_answers (attempt_id, question_id, language, source_code, saved_at)
                VALUES (?,?,?,?,NOW(3))
                ON DUPLICATE KEY UPDATE source_code = VALUES(source_code), saved_at = NOW(3)
                """, attemptId, r.questionId(), lang, r.sourceCode());
        return Map.of("savedAt", now);
    }

    @PostMapping("/attempts/{attemptId}/run")
    @Transactional
    Map<String, Object> runSample(@PathVariable long attemptId, Authentication auth,
                                  @Valid @RequestBody RunReq r) {
        long studentId = (Long) auth.getPrincipal();
        Instant now = Instant.now();
        Map<String, Object> a = requireActiveAttempt(attemptId, studentId, now);
        long examId = ((Number) a.get("exam_id")).longValue();
        String assignedSet = (String) a.get("assigned_set");
        String lang = r.language().trim().toUpperCase(Locale.ROOT);
        requireAllowedLanguage(examId, lang);

        List<Map<String, Object>> qs = jdbc.queryForList("""
                SELECT sample_input, sample_output, time_limit_ms, memory_limit_kb
                FROM questions
                WHERE id = ? AND exam_id = ? AND question_set = ? AND deleted_at IS NULL
                """, r.questionId(), examId, assignedSet);
        if (qs.isEmpty())
            throw new ApiException(HttpStatus.FORBIDDEN, "Question is not part of your assigned set");
        if (r.sourceCode().isBlank())
            throw new ApiException(HttpStatus.BAD_REQUEST, "Write some code before running test cases");

        var q = qs.get(0);
        Map<String, Object> res = runner.runSample(
                lang,
                r.sourceCode(),
                String.valueOf(q.get("sample_input")),
                String.valueOf(q.get("sample_output")),
                ((Number) q.get("time_limit_ms")).intValue(),
                ((Number) q.get("memory_limit_kb")).intValue()
        );
        // Record every sample test run (pass or fail) for admin failed-test-rate analytics
        Map<String, Object> logDetails = new LinkedHashMap<>();
        logDetails.put("questionId", r.questionId());
        logDetails.put("language", lang);
        logDetails.put("passed", Boolean.TRUE.equals(res.get("passed")));
        logDetails.put("status", res.get("status"));
        logDetails.put("timeMs", SubmissionEvaluator.parseTimeMs(res.get("timeSec")));
        logDetails.put("memoryKb", res.get("memoryKb"));
        jdbc.update("""
                INSERT INTO activity_logs (actor_id, attempt_id, action, details, created_at)
                VALUES (?, ?, 'TEST_RUN', ?, NOW(3))
                """, studentId, attemptId, toJson(logDetails));
        return res;
    }

    @PostMapping("/attempts/{attemptId}/submit-question")
    @Transactional
    Map<String, Object> submitQuestion(@PathVariable long attemptId, Authentication auth,
                                       @Valid @RequestBody SubmitReq r) {
        long studentId = (Long) auth.getPrincipal();
        Instant now = Instant.now();
        Map<String, Object> a = requireActiveAttempt(attemptId, studentId, now);
        long examId = ((Number) a.get("exam_id")).longValue();
        String assignedSet = (String) a.get("assigned_set");
        int maxSubs = ((Number) a.get("max_submissions")).intValue();
        String lang = r.language().trim().toUpperCase(Locale.ROOT);
        requireAllowedLanguage(examId, lang);
        requireQuestionInSet(examId, assignedSet, r.questionId());

        if (r.sourceCode().isBlank())
            throw new ApiException(HttpStatus.BAD_REQUEST, "Cannot submit empty source code");

        List<Map<String, Object>> existing = jdbc.queryForList(
                "SELECT id, status, submitted_at FROM submissions WHERE attempt_id = ? AND idempotency_key = ?",
                attemptId, r.idempotencyKey());
        if (!existing.isEmpty()) {
            var s = existing.get(0);
            return Map.of("id", ((Number) s.get("id")).longValue(), "status", s.get("status"),
                    "submittedAt", AdminExamController.toInstant(s.get("submitted_at")), "duplicate", true);
        }

        Integer used = jdbc.queryForObject(
                "SELECT COUNT(*) FROM submissions WHERE attempt_id = ? AND question_id = ?",
                Integer.class, attemptId, r.questionId());
        if (used != null && used >= maxSubs)
            throw new ApiException(HttpStatus.CONFLICT, "Maximum submissions reached for this question");

        var keys = new GeneratedKeyHolder();
        jdbc.update(con -> {
            PreparedStatement ps = con.prepareStatement("""
                    INSERT INTO submissions (attempt_id, question_id, language, source_code,
                                             status, idempotency_key, submitted_at)
                    VALUES (?,?,?,?,'QUEUED',?,?)
                    """, Statement.RETURN_GENERATED_KEYS);
            ps.setLong(1, attemptId);
            ps.setLong(2, r.questionId());
            ps.setString(3, lang);
            ps.setString(4, r.sourceCode());
            ps.setString(5, r.idempotencyKey());
            ps.setTimestamp(6, Timestamp.from(now));
            return ps;
        }, keys);

        // Mirror latest submitted code into draft
        jdbc.update("""
                INSERT INTO student_answers (attempt_id, question_id, language, source_code, saved_at)
                VALUES (?,?,?,?,NOW(3))
                ON DUPLICATE KEY UPDATE source_code = VALUES(source_code), saved_at = NOW(3)
                """, attemptId, r.questionId(), lang, r.sourceCode());

        long subId = Objects.requireNonNull(keys.getKey()).longValue();
        Map<String, Object> eval = evaluator.evaluateSubmission(subId);
        String finalStatus = String.valueOf(eval.getOrDefault("status", "QUEUED"));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", subId);
        out.put("status", finalStatus);
        out.put("score", eval.get("score"));
        out.put("submittedAt", now);
        out.put("duplicate", false);
        return out;
    }

    @PostMapping("/attempts/{attemptId}/heartbeat")
    @Transactional
    Map<String, Object> heartbeat(@PathVariable long attemptId, Authentication auth,
                                  @RequestBody(required = false) HeartbeatReq r) {
        long studentId = (Long) auth.getPrincipal();
        Instant now = Instant.now();
        Map<String, Object> a = requireAttempt(attemptId, studentId);
        Instant deadline = AdminExamController.toInstant(a.get("deadline_at"));
        String status = autoCloseIfExpired(attemptId, (String) a.get("status"), deadline, now);
        if (r != null && r.sessionId() != null && !r.sessionId().isBlank()) {
            jdbc.update("UPDATE exam_sessions SET last_heartbeat_at = ? WHERE id = ? AND attempt_id = ?",
                    Timestamp.from(now), r.sessionId(), attemptId);
        }
        return Map.of("status", status, "serverNow", now, "deadlineAt", deadline);
    }

    @PostMapping("/attempts/{attemptId}/violations")
    @Transactional
    Map<String, Object> recordViolation(@PathVariable long attemptId, Authentication auth,
                                        @Valid @RequestBody ViolationReq r) {
        long studentId = (Long) auth.getPrincipal();
        Instant now = Instant.now();
        Map<String, Object> a = requireAttempt(attemptId, studentId);
        String status = autoCloseIfExpired(attemptId, (String) a.get("status"),
                AdminExamController.toInstant(a.get("deadline_at")), now);
        String type = r.type().trim().toUpperCase(Locale.ROOT);
        if (!VIOLATION_TYPES.contains(type))
            throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid violation type");

        boolean isStrike = STRIKE_TYPES.contains(type);
        boolean terminatedNow = false;
        boolean deduplicated = false;

        if ("IN_PROGRESS".equals(status)) {
            // Collapse simultaneous blur + tab-hide + fullscreen-exit from a single user action into 1 strike
            if (isStrike) {
                Integer recent = jdbc.queryForObject("""
                        SELECT COUNT(*) FROM violations
                        WHERE attempt_id = ?
                          AND type IN ('TAB_HIDDEN','FOCUS_LOST','FULLSCREEN_EXIT')
                          AND created_at >= ?
                        """, Integer.class, attemptId, Timestamp.from(now.minusMillis(2500)));
                if (recent != null && recent > 0) {
                    deduplicated = true;
                }
            }

            if (!deduplicated) {
                String sid = r.sessionId() != null && !r.sessionId().isBlank() ? r.sessionId() : null;
                if (sid != null) {
                    Integer ok = jdbc.queryForObject(
                            "SELECT COUNT(*) FROM exam_sessions WHERE id = ? AND attempt_id = ?",
                            Integer.class, sid, attemptId);
                    if (ok == null || ok == 0) sid = null;
                }

                int priorStrikes = jdbc.queryForObject(
                        "SELECT COUNT(*) FROM violations WHERE attempt_id = ? AND type IN ('TAB_HIDDEN','FOCUS_LOST','FULLSCREEN_EXIT')",
                        Integer.class, attemptId);
                boolean shouldTerminate = isStrike && (priorStrikes + 1 >= MAX_VIOLATIONS);

                if (shouldTerminate) {
                    int changed = jdbc.update("""
                            UPDATE exam_attempts SET status = 'TERMINATED', ended_at = ?
                            WHERE id = ? AND status = 'IN_PROGRESS'
                            """, Timestamp.from(now), attemptId);
                    if (changed > 0) {
                        terminatedNow = true;
                        status = "TERMINATED";
                        jdbc.update("UPDATE exam_sessions SET closed_at = ? WHERE attempt_id = ? AND closed_at IS NULL",
                                Timestamp.from(now), attemptId);
                    }
                }

                String reason = terminatedNow
                        ? "Immediate termination on lockdown violation: " + type
                        : null;
                jdbc.update("""
                    INSERT INTO violations (attempt_id, session_id, type, details, caused_termination, termination_reason, created_at)
                    VALUES (?,?,?,?,?,?,?)
                        """, attemptId, sid, type, r.details() == null ? null : toJson(r.details()),
                        terminatedNow, reason, Timestamp.from(now));
            }
        }

        Integer count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM violations WHERE attempt_id = ?", Integer.class, attemptId);
        Integer strikes = jdbc.queryForObject(
                "SELECT COUNT(*) FROM violations WHERE attempt_id = ? AND type IN ('TAB_HIDDEN','FOCUS_LOST','FULLSCREEN_EXIT')",
                Integer.class, attemptId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("violationCount", count == null ? 0 : count);
        out.put("strikeCount", strikes == null ? 0 : strikes);
        out.put("maxViolations", MAX_VIOLATIONS);
        out.put("status", status);
        out.put("terminated", "TERMINATED".equals(status));
        out.put("deduplicated", deduplicated);
        return out;
    }

    @PostMapping("/attempts/{attemptId}/finish")
    @Transactional
    Map<String, Object> finish(@PathVariable long attemptId, Authentication auth) {
        long studentId = (Long) auth.getPrincipal();
        Instant now = Instant.now();
        Map<String, Object> a = requireAttempt(attemptId, studentId);
        int changed = jdbc.update("""
                UPDATE exam_attempts SET status = 'SUBMITTED', ended_at = ?
                WHERE id = ? AND status = 'IN_PROGRESS'
                """, Timestamp.from(now), attemptId);
        if (changed > 0) {
            jdbc.update("UPDATE exam_sessions SET closed_at = ? WHERE attempt_id = ? AND closed_at IS NULL",
                    Timestamp.from(now), attemptId);
        }
        String finalStatus = jdbc.queryForObject(
                "SELECT status FROM exam_attempts WHERE id = ?", String.class, attemptId);
        return Map.of("status", finalStatus == null ? a.get("status") : finalStatus, "endedAt", now);
    }

    private Map<String, Object> requireEligibleExam(long examId, long studentId) {
        String dept = jdbc.queryForList(
                "SELECT department FROM student_profiles WHERE user_id = ?", String.class, studentId)
                .stream().findFirst().orElse("");
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT id, title, starts_at, ends_at, duration_minutes, max_submissions,
                       randomize_questions, eligibility_type, eligibility_department
                FROM exams
                WHERE id = ? AND deleted_at IS NULL AND status = 'PUBLISHED'
                  AND (eligibility_type = 'ALL_APPROVED'
                       OR (eligibility_type = 'DEPARTMENT' AND LOWER(eligibility_department) = LOWER(?)))
                """, examId, dept);
        if (rows.isEmpty())
            throw new ApiException(HttpStatus.NOT_FOUND, "Examination not found or not available for your account");
        return rows.get(0);
    }

    private Map<String, Object> requireAttempt(long attemptId, long studentId) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT a.id, a.exam_id, a.student_id, a.status, a.assigned_set, a.question_order,
                       a.started_at, a.deadline_at, a.ended_at,
                       e.title AS exam_title, e.instructions, e.max_submissions
                FROM exam_attempts a
                JOIN exams e ON e.id = a.exam_id
                WHERE a.id = ? AND a.student_id = ?
                """, attemptId, studentId);
        if (rows.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "Attempt not found");
        return rows.get(0);
    }

    private Map<String, Object> requireActiveAttempt(long attemptId, long studentId, Instant now) {
        Map<String, Object> a = requireAttempt(attemptId, studentId);
        String status = autoCloseIfExpired(attemptId, (String) a.get("status"),
                AdminExamController.toInstant(a.get("deadline_at")), now);
        if (!"IN_PROGRESS".equals(status))
            throw new ApiException(HttpStatus.CONFLICT, "This exam attempt is no longer active");
        return a;
    }

    private String autoCloseIfExpired(long attemptId, String currentStatus, Instant deadline, Instant now) {
        if ("IN_PROGRESS".equals(currentStatus) && !now.isBefore(deadline)) {
            int updated = jdbc.update("""
                    UPDATE exam_attempts SET status = 'AUTO_SUBMITTED', ended_at = ?
                    WHERE id = ? AND status = 'IN_PROGRESS'
                    """, Timestamp.from(now), attemptId);
            if (updated > 0) {
                jdbc.update("UPDATE exam_sessions SET closed_at = ? WHERE attempt_id = ? AND closed_at IS NULL",
                        Timestamp.from(now), attemptId);
            }
            return "AUTO_SUBMITTED";
        }
        return currentStatus;
    }

    private void requireAllowedLanguage(long examId, String lang) {
        Integer ok = jdbc.queryForObject(
                "SELECT COUNT(*) FROM exam_languages WHERE exam_id = ? AND language = ?",
                Integer.class, examId, lang);
        if (ok == null || ok == 0)
            throw new ApiException(HttpStatus.BAD_REQUEST, "Language not permitted for this examination");
    }

    private void requireQuestionInSet(long examId, String set, long questionId) {
        Integer ok = jdbc.queryForObject("""
                SELECT COUNT(*) FROM questions
                WHERE id = ? AND exam_id = ? AND question_set = ? AND deleted_at IS NULL
                """, Integer.class, questionId, examId, set);
        if (ok == null || ok == 0)
            throw new ApiException(HttpStatus.FORBIDDEN, "Question is not part of your assigned set");
    }

    private String createSession(long attemptId, HttpServletRequest req) {
        String id = UUID.randomUUID().toString();
        String ua = req.getHeader("User-Agent");
        if (ua != null && ua.length() > 400) ua = ua.substring(0, 400);
        jdbc.update("""
                INSERT INTO exam_sessions (id, attempt_id, ip_address, user_agent, created_at, last_heartbeat_at)
                VALUES (?,?,?,?,NOW(3),NOW(3))
                """, id, attemptId, req.getRemoteAddr(), ua);
        return id;
    }

    private String toJson(Object value) {
        try {
            return mapper.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private List<Long> parseOrder(Object raw) {
        if (raw == null) return List.of();
        try {
            return mapper.readValue(raw.toString(), new TypeReference<>() {});
        } catch (JsonProcessingException e) {
            return List.of();
        }
    }
}
