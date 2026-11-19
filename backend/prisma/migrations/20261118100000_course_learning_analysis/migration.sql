CREATE TABLE "course_learning_analyses" (
    "id" BIGSERIAL PRIMARY KEY,
    "course_id" BIGINT NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "fingerprint" VARCHAR(64) NOT NULL,
    "claim_token" UUID,
    "claim_until" TIMESTAMPTZ(6),
    "result" JSONB,
    "completed_at" TIMESTAMPTZ(6)
);

CREATE UNIQUE INDEX "course_learning_analyses_course_id_fingerprint_key"
    ON "course_learning_analyses"("course_id", "fingerprint");
