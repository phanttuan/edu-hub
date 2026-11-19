-- CH-160: lời khuyên AI gần nhất cho các câu hỏi bất thường của một đề kiểm tra
CREATE TABLE "quiz_item_advices" (
    "id" BIGSERIAL NOT NULL,
    "quiz_id" BIGINT NOT NULL,
    "ai_request_id" BIGINT,
    "stats_hash" CHAR(64) NOT NULL,
    "advice" JSONB NOT NULL,
    "created_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_item_advices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "quiz_item_advices_quiz_id_key" ON "quiz_item_advices"("quiz_id");

ALTER TABLE "quiz_item_advices" ADD CONSTRAINT "quiz_item_advices_quiz_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quiz_item_advices" ADD CONSTRAINT "quiz_item_advices_ai_request_id_fkey" FOREIGN KEY ("ai_request_id") REFERENCES "ai_request_logs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "quiz_item_advices" ADD CONSTRAINT "quiz_item_advices_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
