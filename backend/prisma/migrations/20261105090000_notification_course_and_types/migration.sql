-- CH-146: thông báo khi xuất bản bài học và khi tạo sự kiện lịch của khóa học
ALTER TYPE "NotificationType" ADD VALUE 'LESSON_NEW';
ALTER TYPE "NotificationType" ADD VALUE 'EVENT_NEW';

-- Khóa học nguồn của thông báo: lọc / nhóm theo khóa học; xóa khóa học thì xóa thông báo kèm theo
ALTER TABLE "notifications" ADD COLUMN "course_id" BIGINT;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Danh sách mới nhất theo người nhận và đếm số chưa đọc
CREATE INDEX "idx_notifications_recipient_latest" ON "notifications"("recipient_id", "id" DESC);
CREATE INDEX "idx_notifications_recipient_unread" ON "notifications"("recipient_id", "read_at");
