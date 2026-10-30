-- CreateEnum
CREATE TYPE "CalendarEventScope" AS ENUM ('PERSONAL', 'COURSE');

-- CreateEnum
CREATE TYPE "CalendarItemType" AS ENUM ('EVENT', 'TASK');

-- AlterTable: make course_id nullable and add new columns with safe defaults
ALTER TABLE "calendar_events"
  ALTER COLUMN "course_id" DROP NOT NULL,
  ADD COLUMN "tag_course_id" BIGINT,
  ADD COLUMN "scope" "CalendarEventScope" NOT NULL DEFAULT 'COURSE',
  ADD COLUMN "item_type" "CalendarItemType" NOT NULL DEFAULT 'EVENT',
  ADD COLUMN "description" TEXT,
  ADD COLUMN "location" VARCHAR(500),
  ADD COLUMN "is_completed" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "calendar_events"
  ADD CONSTRAINT "calendar_events_tag_course_id_fkey"
  FOREIGN KEY ("tag_course_id") REFERENCES "courses"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "idx_calendar_events_course_start" ON "calendar_events"("course_id", "start_at");

-- CreateIndex
CREATE INDEX "idx_calendar_events_creator_scope_start" ON "calendar_events"("created_by", "scope", "start_at");
