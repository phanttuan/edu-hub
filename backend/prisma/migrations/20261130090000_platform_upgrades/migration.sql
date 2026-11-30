-- Đợt nâng cấp nền tảng (docs/de-xuat-nang-cap.md)
-- NC-A1: tìm kiếm người dùng theo tên / email bằng chỉ mục trigram
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FileUploadStatus" AS ENUM ('PENDING', 'ATTACHED', 'DISCARDED');

-- AlterTable
ALTER TABLE "modules" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6),
ADD COLUMN     "deleted_by" BIGINT;

-- AlterTable
ALTER TABLE "lessons" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6),
ADD COLUMN     "deleted_by" BIGINT;

-- AlterTable
ALTER TABLE "assignments" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6),
ADD COLUMN     "deleted_by" BIGINT;

-- AlterTable
ALTER TABLE "quizzes" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6),
ADD COLUMN     "deleted_by" BIGINT;

-- CreateTable
CREATE TABLE "background_jobs" (
    "id" BIGSERIAL NOT NULL,
    "queue" VARCHAR(40) NOT NULL,
    "type" VARCHAR(80) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "run_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_at" TIMESTAMPTZ(6),
    "locked_by" VARCHAR(100),
    "progress" INTEGER,
    "result" JSONB,
    "last_error" TEXT,
    "dedupe_key" VARCHAR(200),
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "background_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "file_uploads" (
    "id" BIGSERIAL NOT NULL,
    "owner_id" BIGINT NOT NULL,
    "purpose" VARCHAR(40) NOT NULL,
    "storage_key" VARCHAR(500) NOT NULL,
    "resource_type" VARCHAR(20) NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100),
    "file_size_bytes" BIGINT,
    "status" "FileUploadStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attached_at" TIMESTAMPTZ(6),

    CONSTRAINT "file_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "background_jobs_dedupe_key_key" ON "background_jobs"("dedupe_key");

-- CreateIndex
CREATE INDEX "idx_background_jobs_status_run_at" ON "background_jobs"("status", "run_at");

-- CreateIndex
CREATE INDEX "idx_background_jobs_queue_status_run_at" ON "background_jobs"("queue", "status", "run_at");

-- CreateIndex
CREATE INDEX "idx_background_jobs_creator_created" ON "background_jobs"("created_by", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "file_uploads_storage_key_key" ON "file_uploads"("storage_key");

-- CreateIndex
CREATE INDEX "idx_file_uploads_status_created" ON "file_uploads"("status", "created_at");

-- CreateIndex
CREATE INDEX "idx_file_uploads_owner" ON "file_uploads"("owner_id");

-- CreateIndex
CREATE INDEX "idx_users_full_name_trgm" ON "users" USING GIN ("full_name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "idx_users_email_trgm" ON "users" USING GIN ("email" gin_trgm_ops);

-- AddForeignKey
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "file_uploads" ADD CONSTRAINT "file_uploads_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- NC-A5: ràng buộc toàn vẹn — mỗi tệp thuộc đúng một cha, mỗi cột điểm gắn đúng một bài tập hoặc một đề
ALTER TABLE "resources" ADD CONSTRAINT "chk_resources_single_parent" CHECK (
  ("parent_type" = 'LESSON' AND "lesson_id" IS NOT NULL AND "submission_id" IS NULL)
  OR ("parent_type" = 'SUBMISSION' AND "submission_id" IS NOT NULL AND "lesson_id" IS NULL)
);

ALTER TABLE "grade_items" ADD CONSTRAINT "chk_grade_items_single_source" CHECK (
  ("category" = 'ASSIGNMENT' AND "assignment_id" IS NOT NULL AND "quiz_id" IS NULL)
  OR ("category" = 'QUIZ' AND "quiz_id" IS NOT NULL AND "assignment_id" IS NULL)
);

-- NC-A3: tiến độ công việc nền nằm trong 0..100; số lần thử không âm
ALTER TABLE "background_jobs" ADD CONSTRAINT "chk_background_jobs_progress" CHECK ("progress" IS NULL OR ("progress" BETWEEN 0 AND 100));
ALTER TABLE "background_jobs" ADD CONSTRAINT "chk_background_jobs_attempts" CHECK ("attempts" >= 0 AND "max_attempts" >= 1);

-- NC-A5: thùng rác — lọc mục đã xóa mềm và dọn sau 30 ngày
CREATE INDEX "idx_modules_deleted_at" ON "modules"("deleted_at");
CREATE INDEX "idx_lessons_deleted_at" ON "lessons"("deleted_at");
CREATE INDEX "idx_assignments_deleted_at" ON "assignments"("deleted_at");
CREATE INDEX "idx_quizzes_deleted_at" ON "quizzes"("deleted_at");
