-- Hạn chót của từng lượt làm bài được chốt lúc bắt đầu (min(startedAt + durationMinutes, dueAt))
-- để giáo viên đổi thời lượng / hạn đóng sau đó không làm lượt đang làm bị tự nộp sớm.
-- NULL với lượt đã tạo trước đó → máy chủ tính động như cũ.
ALTER TABLE "quiz_attempts" ADD COLUMN "deadline_at" TIMESTAMPTZ(6);
