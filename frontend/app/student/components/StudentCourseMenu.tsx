"use client";

import { useRouter } from "next/navigation";
import { Award, Bell, Eye } from "lucide-react";
import KebabMenu from "@/components/ui/KebabMenu";

/**
 * Menu 3 chấm trên thẻ khóa học của sinh viên — dùng chung cho trang "Khóa học" và trang tổng quan:
 * vào học, xem điểm số, xem thông báo của khóa học.
 */
export default function StudentCourseMenu({ courseId, courseName }: { courseId: string; courseName: string }) {
  const router = useRouter();
  const base = `/student/content/courses/${courseId}`;
  return (
    <KebabMenu
      label={`Thao tác với ${courseName}`}
      items={[
        { label: "Vào học", icon: Eye, onClick: () => router.push(base) },
        { label: "Xem điểm số", icon: Award, onClick: () => router.push(`${base}?tab=grades`) },
        { label: "Thông báo của khóa học", icon: Bell, onClick: () => router.push(`/student/notifications?courseId=${courseId}`) },
      ]}
      triggerClassName="grid h-8 w-8 place-items-center rounded-lg bg-black/20 text-white backdrop-blur-md transition hover:bg-black/40"
    />
  );
}
