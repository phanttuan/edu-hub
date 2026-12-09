-- CH-146: tra cứu thông báo theo nguồn khi sửa / thu hồi (event_key, đích) và khi xóa khóa học (course_id)
CREATE INDEX "idx_notifications_event_key" ON "notifications"("event_key");
CREATE INDEX "idx_notifications_target" ON "notifications"("target_type", "target_id");
CREATE INDEX "idx_notifications_course" ON "notifications"("course_id");
