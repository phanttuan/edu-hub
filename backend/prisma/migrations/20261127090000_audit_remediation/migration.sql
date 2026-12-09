-- CreateEnum
CREATE TYPE "AnswerReviewMode" AS ENUM ('NEVER', 'AFTER_LAST_ATTEMPT', 'AFTER_CLOSE');

-- CreateEnum
CREATE TYPE "GradeAggregation" AS ENUM ('MEAN_OF_PERCENT', 'TOTAL_POINTS');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'ACTIVITY_UPDATED';
ALTER TYPE "NotificationType" ADD VALUE 'EVENT_CANCELLED';
ALTER TYPE "NotificationType" ADD VALUE 'SUBMISSION_NEW';
ALTER TYPE "NotificationType" ADD VALUE 'ENROLLMENT_NEW';
ALTER TYPE "NotificationType" ADD VALUE 'ENROLLMENT_UPDATED';

-- AlterEnum
ALTER TYPE "AiRequestStatus" ADD VALUE 'INTERRUPTED';

-- DropForeignKey
ALTER TABLE "submissions" DROP CONSTRAINT "submissions_assignment_id_fkey";

-- DropForeignKey
ALTER TABLE "grades" DROP CONSTRAINT "grades_grade_item_id_fkey";

-- DropForeignKey
ALTER TABLE "grade_histories" DROP CONSTRAINT "grade_histories_grade_item_id_fkey";

-- DropForeignKey
ALTER TABLE "grade_histories" DROP CONSTRAINT "grade_histories_student_id_fkey";

-- DropForeignKey
ALTER TABLE "quiz_attempts" DROP CONSTRAINT "quiz_attempts_quiz_id_fkey";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "google_sub" VARCHAR(255),
ADD COLUMN     "lock_reason" VARCHAR(500),
ADD COLUMN     "must_change_password" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "password_hash" DROP NOT NULL;

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "join_enabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "assignments" ADD COLUMN     "cutoff_at" TIMESTAMPTZ(6),
ADD COLUMN     "grades_released_at" TIMESTAMPTZ(6),
ADD COLUMN     "manual_grade_release" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "submissions" ADD COLUMN     "first_submitted_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "grade_configs" ADD COLUMN     "aggregation" "GradeAggregation" NOT NULL DEFAULT 'MEAN_OF_PERCENT',
ADD COLUMN     "missing_as_zero" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "quizzes" ADD COLUMN     "allow_response_review" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "answer_review" "AnswerReviewMode" NOT NULL DEFAULT 'NEVER',
ADD COLUMN     "order_index" INTEGER NOT NULL DEFAULT 0;

-- Data: giữ hành vi cũ của cờ hiện đáp án (CS-14)
UPDATE "quizzes" SET "answer_review" = 'AFTER_LAST_ATTEMPT' WHERE "show_answers_after_submit" = true;
ALTER TABLE "quizzes" DROP COLUMN "show_answers_after_submit";

-- Data: đề kiểm tra xếp sau bài học / bài tập hiện có trong cùng chủ đề (CS-25)
WITH base AS (
  SELECT m.id AS module_id,
         GREATEST(COALESCE((SELECT MAX(l.order_index) FROM lessons l WHERE l.module_id = m.id), 0),
                  COALESCE((SELECT MAX(a.order_index) FROM assignments a WHERE a.module_id = m.id), 0)) AS max_order
  FROM modules m
), ranked AS (
  SELECT q.id, b.max_order + ROW_NUMBER() OVER (PARTITION BY q.module_id ORDER BY q.created_at, q.id) AS new_order
  FROM quizzes q JOIN base b ON b.module_id = q.module_id
)
UPDATE "quizzes" q SET "order_index" = r.new_order FROM ranked r WHERE r.id = q.id;

-- AlterTable
ALTER TABLE "quiz_questions" ADD COLUMN     "credit_all" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "ip_address" VARCHAR(64),
ADD COLUMN     "user_agent" VARCHAR(500);

-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN     "family_created_at" TIMESTAMPTZ(6),
ADD COLUMN     "family_id" UUID,
ADD COLUMN     "revoked_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "assignment_overrides" (
    "id" BIGSERIAL NOT NULL,
    "assignment_id" BIGINT NOT NULL,
    "student_id" BIGINT NOT NULL,
    "due_at" TIMESTAMPTZ(6),
    "cutoff_at" TIMESTAMPTZ(6),
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "assignment_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_overrides" (
    "id" BIGSERIAL NOT NULL,
    "quiz_id" BIGINT NOT NULL,
    "student_id" BIGINT NOT NULL,
    "extra_attempts" SMALLINT NOT NULL DEFAULT 0,
    "extra_minutes" INTEGER NOT NULL DEFAULT 0,
    "due_at" TIMESTAMPTZ(6),
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "quiz_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_assignment_overrides_student_id" ON "assignment_overrides"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "assignment_overrides_assignment_id_student_id_key" ON "assignment_overrides"("assignment_id", "student_id");

-- CreateIndex
CREATE INDEX "idx_quiz_overrides_student_id" ON "quiz_overrides"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_overrides_quiz_id_student_id_key" ON "quiz_overrides"("quiz_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_google_sub_key" ON "users"("google_sub");

-- CreateIndex
CREATE INDEX "idx_grade_histories_student_id" ON "grade_histories"("student_id");

-- CreateIndex
CREATE INDEX "idx_question_bank_owner_status" ON "question_bank"("owner_id", "status");

-- CreateIndex
CREATE INDEX "idx_quiz_questions_question_id" ON "quiz_questions"("question_id");

-- CreateIndex
CREATE INDEX "idx_attempt_questions_quiz_question_id" ON "attempt_questions"("quiz_question_id");

-- CreateIndex
CREATE INDEX "idx_attempt_answer_choices_choice_id" ON "attempt_answer_choices"("choice_id");

-- CreateIndex
CREATE INDEX "idx_calendar_events_tag_course_id" ON "calendar_events"("tag_course_id");

-- CreateIndex
CREATE INDEX "idx_calendar_events_linked_lesson_id" ON "calendar_events"("linked_lesson_id");

-- CreateIndex
CREATE INDEX "idx_calendar_events_linked_assignment_id" ON "calendar_events"("linked_assignment_id");

-- CreateIndex
CREATE INDEX "idx_calendar_events_linked_quiz_id" ON "calendar_events"("linked_quiz_id");

-- CreateIndex
CREATE INDEX "idx_audit_logs_actor_occurred" ON "audit_logs"("actor_id", "occurred_at");

-- CreateIndex
CREATE INDEX "idx_audit_logs_action_occurred" ON "audit_logs"("action", "occurred_at");

-- CreateIndex
CREATE INDEX "idx_audit_logs_entity" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "idx_refresh_tokens_family" ON "refresh_tokens"("family_id");

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grades" ADD CONSTRAINT "grades_grade_item_id_fkey" FOREIGN KEY ("grade_item_id") REFERENCES "grade_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grade_histories" ADD CONSTRAINT "grade_histories_grade_item_id_fkey" FOREIGN KEY ("grade_item_id") REFERENCES "grade_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grade_histories" ADD CONSTRAINT "grade_histories_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_quiz_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "quizzes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_overrides" ADD CONSTRAINT "assignment_overrides_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_overrides" ADD CONSTRAINT "assignment_overrides_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_overrides" ADD CONSTRAINT "quiz_overrides_quiz_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_overrides" ADD CONSTRAINT "quiz_overrides_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Data: CLOSED trước đây mang nghĩa "ngừng nhận học viên" -> chuyển sang cờ join_enabled (CS-21)
UPDATE "courses" SET "status" = 'ACTIVE', "join_enabled" = false WHERE "status" = 'CLOSED';

-- Data: thời điểm nộp lần đầu (CS-10)
UPDATE "submissions" SET "first_submitted_at" = "submitted_at" WHERE "first_submitted_at" IS NULL;

-- Data: mã Google đang nằm trong cột mật khẩu dạng GOOGLE_OAUTH:<sub> (CS-46)
UPDATE "users" SET "google_sub" = substring("password_hash" from 14), "password_hash" = NULL
WHERE "password_hash" LIKE 'GOOGLE_OAUTH:%';

-- Data: mỗi token cũ là một dòng phiên riêng (CS-44)
UPDATE "refresh_tokens" SET "family_id" = gen_random_uuid(), "family_created_at" = "created_at" WHERE "family_id" IS NULL;
UPDATE "refresh_tokens" SET "revoked_at" = "created_at" WHERE "revoked" = true AND "revoked_at" IS NULL;
