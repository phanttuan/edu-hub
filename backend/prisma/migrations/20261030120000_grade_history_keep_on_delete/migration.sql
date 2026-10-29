-- Lịch sử điểm gắn trực tiếp với (đầu điểm, học viên) để không mất khi điểm bị xóa / bỏ chấm
ALTER TABLE "grade_histories"
  ADD COLUMN "grade_item_id" BIGINT,
  ADD COLUMN "student_id" BIGINT;

-- Điền dữ liệu cũ từ bảng grades
UPDATE "grade_histories" h
SET "grade_item_id" = g."grade_item_id", "student_id" = g."student_id"
FROM "grades" g
WHERE h."grade_id" = g."id";

-- Dòng lịch sử mồ côi (không còn điểm gốc) không xác định được chủ → xóa
DELETE FROM "grade_histories" WHERE "grade_item_id" IS NULL OR "student_id" IS NULL;

ALTER TABLE "grade_histories"
  ALTER COLUMN "grade_item_id" SET NOT NULL,
  ALTER COLUMN "student_id" SET NOT NULL,
  ALTER COLUMN "grade_id" DROP NOT NULL,
  ALTER COLUMN "new_score" DROP NOT NULL;

-- Xóa điểm không còn xóa theo lịch sử (CASCADE → SET NULL)
ALTER TABLE "grade_histories" DROP CONSTRAINT "grade_histories_grade_id_fkey";
ALTER TABLE "grade_histories"
  ADD CONSTRAINT "grade_histories_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "grade_histories_grade_item_id_fkey" FOREIGN KEY ("grade_item_id") REFERENCES "grade_items"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "grade_histories_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "idx_grade_histories_item_student_changed" ON "grade_histories"("grade_item_id", "student_id", "changed_at");
