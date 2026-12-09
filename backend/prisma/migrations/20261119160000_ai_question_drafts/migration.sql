-- CH-157: câu hỏi trắc nghiệm AI sinh từ bài học, chờ giáo viên duyệt; câu được chấp nhận vào ngân hàng
-- kèm giải thích đáp án và liên kết bài học nguồn.
CREATE TYPE "AiDraftStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

ALTER TABLE "question_bank" ADD COLUMN "explanation" TEXT,
ADD COLUMN "source_lesson_id" BIGINT;

CREATE TABLE "ai_question_drafts" (
    "id" BIGSERIAL NOT NULL,
    "owner_id" BIGINT NOT NULL,
    "lesson_id" BIGINT NOT NULL,
    "ai_request_id" BIGINT,
    "question_type" "QuestionType" NOT NULL,
    "content" TEXT NOT NULL,
    "choices" JSONB NOT NULL,
    "explanation" TEXT NOT NULL,
    "status" "AiDraftStatus" NOT NULL DEFAULT 'PENDING',
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "question_id" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(6),

    CONSTRAINT "ai_question_drafts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_ai_question_drafts_owner_status" ON "ai_question_drafts"("owner_id", "status", "created_at");
CREATE INDEX "idx_ai_question_drafts_lesson" ON "ai_question_drafts"("lesson_id");

ALTER TABLE "question_bank" ADD CONSTRAINT "question_bank_source_lesson_id_fkey" FOREIGN KEY ("source_lesson_id") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ai_question_drafts" ADD CONSTRAINT "ai_question_drafts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_question_drafts" ADD CONSTRAINT "ai_question_drafts_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_question_drafts" ADD CONSTRAINT "ai_question_drafts_ai_request_id_fkey" FOREIGN KEY ("ai_request_id") REFERENCES "ai_request_logs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ai_question_drafts" ADD CONSTRAINT "ai_question_drafts_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "question_bank"("id") ON DELETE SET NULL ON UPDATE CASCADE;
