-- Run with: mysql --force examguard_test < constraints_test.sql
-- Statements marked EXPECT FAIL must be rejected (4 in total).
INSERT INTO users(id,role_id,full_name,email,password_hash) VALUES
 (1,1,'Admin','a@x.test','h'),(2,2,'Stu','s@x.test','h');
INSERT INTO exams(id,title,starts_at,ends_at,duration_minutes,created_by)
 VALUES (1,'T','2026-01-01','2026-01-02',60,1);
INSERT INTO exam_attempts(id,exam_id,student_id,attempt_no,deadline_at) VALUES (1,1,2,1,'2026-01-01 01:00');
-- EXPECT FAIL: second active attempt
INSERT INTO exam_attempts(exam_id,student_id,attempt_no,deadline_at) VALUES (1,2,2,'2026-01-01 01:00');
INSERT INTO violations(attempt_id,type,caused_termination) VALUES (1,'TAB_HIDDEN',TRUE);
-- EXPECT FAIL: second termination record
INSERT INTO violations(attempt_id,type,caused_termination) VALUES (1,'FOCUS_LOST',TRUE);
INSERT INTO violations(attempt_id,type) VALUES (1,'FOCUS_LOST');
UPDATE exam_attempts SET status='TERMINATED' WHERE id=1 AND status='IN_PROGRESS';
SELECT ROW_COUNT() AS first_terminate_expect_1;
UPDATE exam_attempts SET status='TERMINATED' WHERE id=1 AND status='IN_PROGRESS';
SELECT ROW_COUNT() AS repeat_terminate_expect_0;
-- EXPECT FAIL: end before start
INSERT INTO exams(title,starts_at,ends_at,duration_minutes,created_by) VALUES ('B','2026-01-02','2026-01-01',60,1);
-- EXPECT FAIL: duplicate email
INSERT INTO users(role_id,full_name,email,password_hash) VALUES (2,'D','s@x.test','h');
SELECT COUNT(*) AS violations_expect_2 FROM violations;
