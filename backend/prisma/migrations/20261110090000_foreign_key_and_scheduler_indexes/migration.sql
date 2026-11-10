-- Chỉ mục cho các khóa ngoại và truy vấn chạy thường xuyên.
-- PostgreSQL KHÔNG tự tạo chỉ mục cho khóa ngoại; trước đây các truy vấn dưới đây quét toàn bảng:
--   * scheduler tự nộp bài (mỗi phút): quiz_attempts theo status + deadline_at
--   * "khóa học của tôi", tiến độ, lịch, kiểm tra quyền: enrollments / lesson_progress theo student_id
--   * danh sách bài tập / đề / sổ điểm / thông báo lớp theo course_id, module_id
--   * nhật ký quản trị sắp theo occurred_at
-- IF NOT EXISTS để chạy lại an toàn trên DB đã tạo tay một phần chỉ mục.

CREATE INDEX IF NOT EXISTS "idx_courses_owner_id" ON "courses"("owner_id");
CREATE INDEX IF NOT EXISTS "idx_enrollments_student_id" ON "enrollments"("student_id");
CREATE INDEX IF NOT EXISTS "idx_lesson_progress_student_id" ON "lesson_progress"("student_id");
CREATE INDEX IF NOT EXISTS "idx_resources_lesson_id" ON "resources"("lesson_id");
CREATE INDEX IF NOT EXISTS "idx_assignments_course_id" ON "assignments"("course_id");
CREATE INDEX IF NOT EXISTS "idx_assignments_module_id" ON "assignments"("module_id");
CREATE INDEX IF NOT EXISTS "idx_grade_items_course_id" ON "grade_items"("course_id");
CREATE INDEX IF NOT EXISTS "idx_quizzes_course_id" ON "quizzes"("course_id");
CREATE INDEX IF NOT EXISTS "idx_quizzes_module_id" ON "quizzes"("module_id");
CREATE INDEX IF NOT EXISTS "idx_quiz_attempts_status_deadline" ON "quiz_attempts"("status", "deadline_at");
CREATE INDEX IF NOT EXISTS "idx_announcements_course_id" ON "announcements"("course_id");
CREATE INDEX IF NOT EXISTS "idx_audit_logs_occurred_at" ON "audit_logs"("occurred_at");
