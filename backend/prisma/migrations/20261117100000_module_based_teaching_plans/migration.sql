-- Preserve old weekly plans; new plans use ordered modules without course dates.
ALTER TABLE "teaching_plans"
  ALTER COLUMN "start_date" DROP NOT NULL,
  ALTER COLUMN "end_date" DROP NOT NULL,
  ALTER COLUMN "week_count" DROP NOT NULL,
  ALTER COLUMN "sessions_per_week" DROP NOT NULL,
  ADD COLUMN "module_count" INTEGER;

-- Staging is separate so resources keep their required lesson/submission XOR constraint.
CREATE TABLE "teaching_plan_files" (
  "id" BIGSERIAL PRIMARY KEY,
  "course_id" BIGINT NOT NULL,
  "user_id" BIGINT NOT NULL,
  "client_key" VARCHAR(100) NOT NULL,
  "file_name" VARCHAR(255) NOT NULL,
  "storage_key" VARCHAR(500) NOT NULL,
  "file_size_bytes" BIGINT NOT NULL,
  "mime_type" VARCHAR(100) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "teaching_plan_files_storage_key_key" ON "teaching_plan_files"("storage_key");
CREATE INDEX "teaching_plan_files_created_at_idx" ON "teaching_plan_files"("created_at");
