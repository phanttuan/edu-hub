"use client";

import { useRouter } from "next/navigation";
import { Award, Bell, Eye } from "lucide-react";
import KebabMenu from "@/components/ui/KebabMenu";
import { useI18n } from "@/lib/i18n";

export default function StudentCourseMenu({ courseId, courseName }: { courseId: string; courseName: string }) {
  const router = useRouter();
  const { t } = useI18n();
  const base = `/student/content/courses/${courseId}`;
  return (
    <KebabMenu
      label={t("courseCard.actionsFor", { name: courseName })}
      items={[
        { label: t("courseCard.studyNow"), icon: Eye, onClick: () => router.push(base) },
        { label: t("courseCard.viewGrades"), icon: Award, onClick: () => router.push(`${base}?tab=grades`) },
        { label: t("courseCard.courseNotifications"), icon: Bell, onClick: () => router.push(`/student/notifications?courseId=${courseId}`) },
      ]}
      triggerClassName="grid h-8 w-8 place-items-center rounded-lg bg-black/20 text-white backdrop-blur-md transition hover:bg-black/40"
    />
  );
}
