-- Sự kiện khóa học có thể gắn một hoạt động liên quan (bài học / bài tập / đề kiểm tra)
ALTER TABLE "calendar_events"
  ADD COLUMN "linked_lesson_id" BIGINT,
  ADD COLUMN "linked_assignment_id" BIGINT,
  ADD COLUMN "linked_quiz_id" BIGINT;

ALTER TABLE "calendar_events"
  ADD CONSTRAINT "calendar_events_linked_lesson_id_fkey" FOREIGN KEY ("linked_lesson_id") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "calendar_events_linked_assignment_id_fkey" FOREIGN KEY ("linked_assignment_id") REFERENCES "assignments"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "calendar_events_linked_quiz_id_fkey" FOREIGN KEY ("linked_quiz_id") REFERENCES "quizzes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Mỗi sự kiện gắn tối đa một hoạt động
ALTER TABLE "calendar_events"
  ADD CONSTRAINT "chk_calendar_events_single_link" CHECK (
    (CASE WHEN "linked_lesson_id" IS NULL THEN 0 ELSE 1 END)
    + (CASE WHEN "linked_assignment_id" IS NULL THEN 0 ELSE 1 END)
    + (CASE WHEN "linked_quiz_id" IS NULL THEN 0 ELSE 1 END) <= 1
  );
