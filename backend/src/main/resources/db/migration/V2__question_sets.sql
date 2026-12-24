-- Add 3 question sets (A, B, C) per exam and persist each student's randomly assigned set.
ALTER TABLE questions
  ADD COLUMN question_set CHAR(1) NOT NULL DEFAULT 'A'
    CHECK (question_set IN ('A', 'B', 'C'));
CREATE INDEX idx_questions_exam_set ON questions (exam_id, question_set);

ALTER TABLE exam_attempts
  ADD COLUMN assigned_set CHAR(1) NOT NULL DEFAULT 'A'
    CHECK (assigned_set IN ('A', 'B', 'C'));
