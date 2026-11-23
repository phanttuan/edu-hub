ALTER TABLE "courses" ADD COLUMN "start_date" DATE, ADD COLUMN "end_date" DATE, ADD COLUMN "week_count" INTEGER;
ALTER TABLE "modules" ADD COLUMN "planned_week" INTEGER;
CREATE TYPE "TeachingPlanOrigin" AS ENUM ('MANUAL', 'AI');
CREATE TABLE "teaching_plans" (
  "id" BIGSERIAL PRIMARY KEY,
  "course_id" BIGINT NOT NULL,
  "created_by" BIGINT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "start_date" DATE NOT NULL,
  "end_date" DATE NOT NULL,
  "week_count" INTEGER NOT NULL,
  "sessions_per_week" INTEGER NOT NULL,
  "input_snapshot" JSONB NOT NULL,
  "proposed_snapshot" JSONB,
  "applied_snapshot" JSONB NOT NULL,
  "origin" "TeachingPlanOrigin" NOT NULL,
  "ai_request_id" BIGINT,
  "apply_key" UUID NOT NULL,
  "payload_hash" VARCHAR(64) NOT NULL,
  "created_mappings" JSONB NOT NULL
);
CREATE UNIQUE INDEX "teaching_plans_course_id_key" ON "teaching_plans"("course_id");
CREATE UNIQUE INDEX "teaching_plans_apply_key_key" ON "teaching_plans"("apply_key");
ALTER TABLE "teaching_plans" ADD CONSTRAINT "teaching_plans_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "teaching_plans" ADD CONSTRAINT "teaching_plans_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "teaching_plans" ADD CONSTRAINT "teaching_plans_ai_request_id_fkey" FOREIGN KEY ("ai_request_id") REFERENCES "ai_request_logs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
