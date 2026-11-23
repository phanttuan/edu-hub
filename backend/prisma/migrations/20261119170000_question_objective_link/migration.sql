-- CH-166: liên kết câu hỏi trong ngân hàng với mục tiêu học tập mà câu hỏi đo lường
ALTER TABLE "question_bank" ADD COLUMN "objective_id" BIGINT;

CREATE INDEX "idx_question_bank_objective_id" ON "question_bank"("objective_id");

ALTER TABLE "question_bank" ADD CONSTRAINT "question_bank_objective_id_fkey" FOREIGN KEY ("objective_id") REFERENCES "learning_objectives"("id") ON DELETE SET NULL ON UPDATE CASCADE;
