import CourseSkeleton from "@/app/components/course-view/CourseSkeleton";

/** CS-56: khung chờ khi mở một trang trong khóa học */
export default function TeacherCourseLoading() {
  return (
    <div className="min-h-screen bg-[#f0f2f5]">
      <div className="h-[68px] border-b border-slate-200/80 bg-white" />
      <CourseSkeleton />
    </div>
  );
}
