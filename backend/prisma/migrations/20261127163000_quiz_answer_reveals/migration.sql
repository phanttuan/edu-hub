CREATE TABLE "quiz_answer_reveals" (
  "quiz_id" BIGINT NOT NULL REFERENCES "quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "student_id" BIGINT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "revealed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("quiz_id", "student_id")
);
CREATE INDEX "quiz_answer_reveals_student_id_idx" ON "quiz_answer_reveals" ("student_id");
