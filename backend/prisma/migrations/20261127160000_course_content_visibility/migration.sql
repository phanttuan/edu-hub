ALTER TABLE "modules" ADD COLUMN "hidden_from_course" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "assignments" ADD COLUMN "hidden_from_course" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "quizzes" ADD COLUMN "hidden_from_course" BOOLEAN NOT NULL DEFAULT false;
