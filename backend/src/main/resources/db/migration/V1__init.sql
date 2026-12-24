-- ExamGuard schema, MySQL 8. All DATETIME values are UTC, set by the server.

CREATE TABLE roles (
  id TINYINT UNSIGNED PRIMARY KEY,
  name VARCHAR(20) NOT NULL UNIQUE
);
INSERT INTO roles VALUES (1,'ADMIN'),(2,'STUDENT');

CREATE TABLE users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  role_id TINYINT UNSIGNED NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  status ENUM('PENDING_APPROVAL','APPROVED','REJECTED','SUSPENDED') NOT NULL DEFAULT 'PENDING_APPROVAL',
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (role_id) REFERENCES roles(id),
  KEY idx_users_status (role_id, status)
);

CREATE TABLE student_profiles (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  student_id VARCHAR(40) NOT NULL,
  department VARCHAR(100) NOT NULL,
  institution VARCHAR(160) NOT NULL,
  UNIQUE KEY uq_student (institution, student_id),
  KEY idx_student_id (student_id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE refresh_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  family_id CHAR(36) NOT NULL,           -- reuse of a rotated token revokes the family
  token_hash CHAR(64) NOT NULL UNIQUE,   -- SHA-256; raw token is never stored
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id),
  KEY idx_rt_family (family_id)
);

CREATE TABLE settings (
  setting_key VARCHAR(60) PRIMARY KEY,
  setting_value VARCHAR(255) NOT NULL
);
INSERT INTO settings VALUES ('heartbeat.interval.ms','2000'),('heartbeat.timeout.ms','6000');

CREATE TABLE exams (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  instructions TEXT,
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  duration_minutes INT UNSIGNED NOT NULL,
  max_submissions INT UNSIGNED NOT NULL DEFAULT 10,
  negative_mark_per_wrong DECIMAL(6,2) NOT NULL DEFAULT 0,
  randomize_questions BOOLEAN NOT NULL DEFAULT FALSE,
  eligibility_type ENUM('ALL_APPROVED','DEPARTMENT','SELECTED') NOT NULL DEFAULT 'ALL_APPROVED',
  eligibility_department VARCHAR(100),
  status ENUM('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
  results_published BOOLEAN NOT NULL DEFAULT FALSE,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3),                -- soft delete keeps history
  FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_exam_window CHECK (ends_at > starts_at),
  CONSTRAINT chk_exam_duration CHECK (duration_minutes > 0),
  KEY idx_exam_window (status, starts_at, ends_at)
);
-- Scheduled / active / completed are derived from the window at query time.
-- Maximum marks and question count are derived from questions.

CREATE TABLE exam_eligibility (
  exam_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (exam_id, student_id),
  FOREIGN KEY (exam_id) REFERENCES exams(id),
  FOREIGN KEY (student_id) REFERENCES users(id)
);

CREATE TABLE exam_languages (
  exam_id BIGINT UNSIGNED NOT NULL,
  language ENUM('C','CPP','JAVA','PYTHON','JAVASCRIPT') NOT NULL,
  PRIMARY KEY (exam_id, language),
  FOREIGN KEY (exam_id) REFERENCES exams(id)
);

-- exam_id NULL = question bank entry. Adding it to an exam copies it, so later
-- bank edits never change a past exam.
CREATE TABLE questions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  exam_id BIGINT UNSIGNED,
  title VARCHAR(200) NOT NULL,
  problem_statement TEXT NOT NULL,
  input_format TEXT NOT NULL,
  output_format TEXT NOT NULL,
  constraints_text TEXT NOT NULL,
  sample_input TEXT NOT NULL,
  sample_output TEXT NOT NULL,
  max_marks DECIMAL(7,2) NOT NULL,
  time_limit_ms INT UNSIGNED NOT NULL DEFAULT 2000,
  memory_limit_kb INT UNSIGNED NOT NULL DEFAULT 262144,
  position INT UNSIGNED NOT NULL DEFAULT 0,
  deleted_at DATETIME(3),
  FOREIGN KEY (exam_id) REFERENCES exams(id),
  CONSTRAINT chk_marks CHECK (max_marks > 0)
);

CREATE TABLE test_cases (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  question_id BIGINT UNSIGNED NOT NULL,
  input_data MEDIUMTEXT NOT NULL,
  expected_output MEDIUMTEXT NOT NULL,
  hidden BOOLEAN NOT NULL DEFAULT TRUE,
  weight DECIMAL(6,2) NOT NULL DEFAULT 1,
  position INT UNSIGNED NOT NULL DEFAULT 0,
  FOREIGN KEY (question_id) REFERENCES questions(id)
);

CREATE TABLE exam_attempts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  exam_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  attempt_no INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('IN_PROGRESS','SUBMITTED','AUTO_SUBMITTED','TERMINATED') NOT NULL DEFAULT 'IN_PROGRESS',
  question_order JSON,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deadline_at DATETIME(3) NOT NULL,      -- min(start + duration, exam end)
  ended_at DATETIME(3),
  active_key TINYINT GENERATED ALWAYS AS (IF(status='IN_PROGRESS',1,NULL)) STORED,
  UNIQUE KEY uq_one_active (exam_id, student_id, active_key),
  UNIQUE KEY uq_attempt_no (exam_id, student_id, attempt_no),
  KEY idx_attempt_status (status, deadline_at),
  FOREIGN KEY (exam_id) REFERENCES exams(id),
  FOREIGN KEY (student_id) REFERENCES users(id)
);

CREATE TABLE exam_sessions (
  id CHAR(36) PRIMARY KEY,
  attempt_id BIGINT UNSIGNED NOT NULL,
  ip_address VARCHAR(45),
  user_agent VARCHAR(400),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_heartbeat_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  closed_at DATETIME(3),
  FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id)
);

CREATE TABLE student_answers (           -- auto-saved drafts
  attempt_id BIGINT UNSIGNED NOT NULL,
  question_id BIGINT UNSIGNED NOT NULL,
  language ENUM('C','CPP','JAVA','PYTHON','JAVASCRIPT') NOT NULL,
  source_code MEDIUMTEXT NOT NULL,
  saved_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (attempt_id, question_id, language),
  FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id),
  FOREIGN KEY (question_id) REFERENCES questions(id)
);

CREATE TABLE submissions (               -- immutable source
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  attempt_id BIGINT UNSIGNED NOT NULL,
  question_id BIGINT UNSIGNED NOT NULL,
  language ENUM('C','CPP','JAVA','PYTHON','JAVASCRIPT') NOT NULL,
  source_code MEDIUMTEXT NOT NULL,
  status ENUM('QUEUED','RUNNING','ACCEPTED','WRONG_ANSWER','COMPILATION_ERROR','RUNTIME_ERROR',
              'TIME_LIMIT_EXCEEDED','MEMORY_LIMIT_EXCEEDED','INTERNAL_ERROR') NOT NULL DEFAULT 'QUEUED',
  score DECIMAL(7,2),
  idempotency_key CHAR(36) NOT NULL,
  submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_idem (attempt_id, idempotency_key),
  KEY idx_sub_q (attempt_id, question_id, submitted_at),
  KEY idx_sub_status (status),
  FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id),
  FOREIGN KEY (question_id) REFERENCES questions(id)
);

CREATE TABLE submission_results (
  submission_id BIGINT UNSIGNED NOT NULL,
  test_case_id BIGINT UNSIGNED NOT NULL,
  judge0_token VARCHAR(64),
  status VARCHAR(30) NOT NULL,
  time_ms INT UNSIGNED,
  memory_kb INT UNSIGNED,
  PRIMARY KEY (submission_id, test_case_id),
  FOREIGN KEY (submission_id) REFERENCES submissions(id),
  FOREIGN KEY (test_case_id) REFERENCES test_cases(id)
);

CREATE TABLE violations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  attempt_id BIGINT UNSIGNED NOT NULL,   -- student and exam follow from the attempt
  session_id CHAR(36),
  type ENUM('TAB_HIDDEN','FOCUS_LOST','FULLSCREEN_EXIT','COPY','PASTE','CUT','NAVIGATION','HEARTBEAT_TIMEOUT') NOT NULL,
  details JSON,
  caused_termination BOOLEAN NOT NULL DEFAULT FALSE,
  termination_reason VARCHAR(255),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  terminating_attempt BIGINT UNSIGNED GENERATED ALWAYS AS (IF(caused_termination, attempt_id, NULL)) VIRTUAL,
  UNIQUE KEY uq_one_termination (terminating_attempt),
  KEY idx_viol_attempt (attempt_id, created_at),
  FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id),
  FOREIGN KEY (session_id) REFERENCES exam_sessions(id)
);

CREATE TABLE activity_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_id BIGINT UNSIGNED,
  attempt_id BIGINT UNSIGNED,
  action VARCHAR(60) NOT NULL,
  details JSON,                          -- mark adjustments store old, new and reason
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_log_attempt (attempt_id, created_at),
  FOREIGN KEY (actor_id) REFERENCES users(id),
  FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id)
);

CREATE TABLE exam_results (
  attempt_id BIGINT UNSIGNED PRIMARY KEY,
  auto_score DECIMAL(8,2) NOT NULL,
  adjustment DECIMAL(8,2) NOT NULL DEFAULT 0,
  final_score DECIMAL(8,2) GENERATED ALWAYS AS (auto_score + adjustment) STORED,
  evaluated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id)
);
