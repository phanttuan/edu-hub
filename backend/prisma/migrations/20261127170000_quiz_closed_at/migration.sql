ALTER TABLE "quizzes" ADD COLUMN "closed_at" TIMESTAMPTZ(6);
UPDATE "quizzes" SET "closed_at" = "updated_at" WHERE "status" = 'CLOSED';
