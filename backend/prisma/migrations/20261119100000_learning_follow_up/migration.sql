CREATE TABLE "learning_follow_ups" (
    "id" BIGSERIAL PRIMARY KEY,
    "course_id" BIGINT NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "finding_key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "members" JSONB NOT NULL,
    "criterion" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "quiz_id" BIGINT REFERENCES "quizzes"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "learning_follow_ups_course_id_created_at_idx" ON "learning_follow_ups"("course_id", "created_at");
CREATE TABLE "learning_skills" (
    "id" BIGSERIAL PRIMARY KEY,
    "course_id" BIGINT NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "name" VARCHAR(120) NOT NULL,
    "key" VARCHAR(120) NOT NULL,
    UNIQUE ("course_id", "key")
);
