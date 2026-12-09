CREATE TYPE "AiFeature" AS ENUM ('AI_1', 'AI_3', 'GV_1', 'GV_2');
CREATE TYPE "AiRequestStatus" AS ENUM ('STARTED', 'SUCCESS', 'FAILED', 'REJECTED');

CREATE TABLE "ai_request_logs" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT,
    "feature" "AiFeature" NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "model" VARCHAR(128) NOT NULL,
    "resolved_model" VARCHAR(128),
    "prompt_version" VARCHAR(100) NOT NULL,
    "source" JSONB,
    "status" "AiRequestStatus" NOT NULL DEFAULT 'STARTED',
    "error_code" VARCHAR(40),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "usage_complete" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),
    "duration_ms" INTEGER,
    CONSTRAINT "ai_request_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "idx_ai_request_logs_user_created" ON "ai_request_logs"("user_id", "created_at");
CREATE INDEX "idx_ai_request_logs_feature_created" ON "ai_request_logs"("feature", "created_at");
ALTER TABLE "ai_request_logs" ADD CONSTRAINT "ai_request_logs_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
