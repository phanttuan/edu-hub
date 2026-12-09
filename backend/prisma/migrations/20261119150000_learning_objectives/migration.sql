-- CH-166: mục tiêu học tập của từng chủ đề (module), có mức nhận thức theo thang Bloom
CREATE TYPE "BloomLevel" AS ENUM ('REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE');

CREATE TABLE "learning_objectives" (
    "id" BIGSERIAL NOT NULL,
    "module_id" BIGINT NOT NULL,
    "content" VARCHAR(300) NOT NULL,
    "bloom_level" "BloomLevel" NOT NULL,
    "order_index" INTEGER NOT NULL,
    "ai_request_id" BIGINT,
    "created_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "learning_objectives_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_learning_objectives_module_order" ON "learning_objectives"("module_id", "order_index");

ALTER TABLE "learning_objectives" ADD CONSTRAINT "learning_objectives_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "learning_objectives" ADD CONSTRAINT "learning_objectives_ai_request_id_fkey" FOREIGN KEY ("ai_request_id") REFERENCES "ai_request_logs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "learning_objectives" ADD CONSTRAINT "learning_objectives_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
