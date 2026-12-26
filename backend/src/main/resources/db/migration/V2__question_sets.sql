-- Add 3 question sets (A, B, C) per exam and persist each student's randomly assigned set.
ALTER TABLE questions
  ADD COLUMN question_set ENUM('A','B','C') NOT NULL DEFAULT 'A' AFTER exam_id,
  ADD KEY idx_questions_exam_set (exam_id, question_set);

ALTER TABLE exam_attempts
  ADD COLUMN assigned_set ENUM('A','B','C') NOT NULL DEFAULT 'A' AFTER status;
