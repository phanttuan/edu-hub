"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ModuleDto, ResourceDto } from "@/lib/types/learning-content";
import AccessDenied from "@/app/components/common/AccessDenied";
import { TabPanel, Tabs, type TabItem } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import CourseShell, { coursePathOf, useCurrentUser } from "./CourseShell";
import { useCourseAssignments, useCourseContent, useCourseQuizzes } from "./course-data";
import CourseSkeleton from "./CourseSkeleton";
import CourseContentTab from "./course-detail/CourseContentTab";
import CourseHeader, { EditModeSwitch } from "./course-detail/CourseHeader";
import ModuleTitleDialog from "./course-detail/ModuleTitleDialog";
import { buildModuleItems, filterModules } from "./course-detail/module-items";
import { captureScrollAnchor, restoreScrollAnchor, type ScrollAnchor } from "./course-detail/scroll-anchor";
import { useContentActions } from "./course-detail/useContentActions";
import { useCourseReorder } from "./course-detail/useCourseReorder";

/**
 * Tab phụ và khung xem tài liệu tải khi cần (NC-C10): trang khóa học mở ở tab "Nội dung", không cần tải trước
 * sổ điểm, phân tích học tập, thành viên, thùng rác hay bộ xem tệp (docx / xlsx) → gói JS tải lần đầu nhỏ hơn nhiều.
 */
const tabFallback = () => <div className="h-40 animate-pulse rounded-xl border border-slate-200/90 bg-white" aria-hidden />;
const CourseGradebookTab = dynamic(() => import("./CourseGradebookTab"), { loading: tabFallback });
const LearningAnalysisTab = dynamic(() => import("./LearningAnalysisTab"), { loading: tabFallback });
const StudentGradesView = dynamic(() => import("./StudentGradesView"), { loading: tabFallback });
const MembersTab = dynamic(() => import("./course-detail/MembersTab"), { loading: tabFallback });
const TrashTab = dynamic(() => import("./course-detail/TrashTab"), { loading: tabFallback });
const DocumentPreview = dynamic(() => import("@/components/resource/DocumentPreview"), { ssr: false });

const COURSE_TABS = ["course", "members", "grades", "competency", "learning-analysis", "trash"] as const;
type CourseTab = (typeof COURSE_TABS)[number];
const isCourseTab = (value: string | null): value is CourseTab => !!value && (COURSE_TABS as readonly string[]).includes(value);

interface CourseDetailViewProps {
  courseId: string;
  role: "TEACHER" | "STUDENT";
  backHref: string;
}

/**
 * Trang chi tiết khóa học (giáo viên + học viên). NC-C3: phần lớn giao diện / logic nằm trong `./course-detail/*`;
 * file này chỉ ghép dữ liệu (TanStack Query — NC-C4), trạng thái tab / tìm kiếm / thu gọn và các hộp thoại.
 */
export default function CourseDetailView({ courseId, role, backHref }: CourseDetailViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { t } = useI18n();
  const tabsId = useId();
  const { course, setCourse, loading, error: loadError, forbidden, reload: reloadCourse } = useCourseContent(courseId);
  const { assignments, setAssignments, refresh: refreshAssignments, error: assignmentsError } = useCourseAssignments(courseId);
  const { quizzes, setQuizzes, refresh: refreshQuizzes, error: quizzesError } = useCourseQuizzes(courseId);
  const coursePath = coursePathOf(role, courseId);

  const tabParam = searchParams.get("tab");
  const activeTab: CourseTab = isCourseTab(tabParam) ? tabParam : "course";
  const setActiveTab = useCallback(
    (tab: CourseTab) => {
      const params = new URLSearchParams(window.location.search);
      if (tab === "course") params.delete("tab");
      else params.set("tab", tab);
      const qs = params.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [router, pathname],
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [activeNavId, setActiveNavId] = useState("");
  const [openedAt] = useState(() => Date.now());
  const [collapsedModules, setCollapsedModules] = useState<Record<string, boolean>>({});
  const [previewResource, setPreviewResource] = useState<ResourceDto | null>(null);
  const [moduleDialog, setModuleDialog] = useState<{ open: boolean; editing: ModuleDto | null }>({ open: false, editing: null });

  const currentUser = useCurrentUser(role);
  const isAdminViewer = currentUser?.roleCode === "ADMIN";
  const [editModeSetting, setEditMode] = useState(role === "TEACHER");
  const isArchived = course?.status === "ARCHIVED";
  const isReadOnly = isArchived || isAdminViewer;
  const editMode = editModeSetting && !isReadOnly;
  // Bật / tắt chỉnh sửa làm mỗi chủ đề cao / thấp đi (nút "Thêm nội dung", mục tiêu học tập) → giữ nguyên nội dung đang xem
  const editScrollAnchor = useRef<ScrollAnchor | null>(null);
  const toggleEditMode = useCallback(() => {
    editScrollAnchor.current = captureScrollAnchor();
    setEditMode((prev) => !prev);
  }, []);
  useLayoutEffect(() => {
    restoreScrollAnchor(editScrollAnchor.current);
    editScrollAnchor.current = null;
  }, [editMode]);
  const isCourseOwner =
    role === "TEACHER" && !!course?.owner?.id && !!currentUser?.id && String(currentUser.id) === String(course.owner.id);

  const reloadAll = useCallback(
    () => Promise.all([reloadCourse(), refreshAssignments(), refreshQuizzes()]),
    [reloadCourse, refreshAssignments, refreshQuizzes],
  );

  const moduleItems = useCallback((m: ModuleDto) => buildModuleItems(m, assignments, quizzes), [assignments, quizzes]);

  const actions = useContentActions({
    courseId,
    course,
    setCourse,
    backHref,
    reloadCourse,
    reloadAll,
    refreshAssignments,
    refreshQuizzes,
  });
  const reorder = useCourseReorder({
    courseId,
    course,
    setCourse,
    setAssignments,
    setQuizzes,
    moduleItems,
    reloadAll,
    reloadCourse,
    refreshAssignments,
    refreshQuizzes,
  });

  const isExpanded = (modId: string) => !collapsedModules[modId];
  const toggleModule = (modId: string) => setCollapsedModules((prev) => ({ ...prev, [modId]: !prev[modId] }));
  const allExpanded = course?.modules?.every((m) => isExpanded(m.id)) ?? false;
  const toggleAllModules = () => {
    if (!course?.modules) return;
    setCollapsedModules(Object.fromEntries(course.modules.map((m) => [m.id, allExpanded])));
  };

  const scrollToModule = useCallback((modId: string) => {
    setActiveNavId(modId);
    setCollapsedModules((prev) => ({ ...prev, [modId]: false }));
    document.getElementById(`module-section-${modId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // Báo cáo học tập → mở đúng chủ đề ở tab nội dung
  const pendingContentModule = useRef<string | null>(null);
  const openModuleFromReport = (moduleId: string, href: string) => {
    pendingContentModule.current = moduleId;
    setSearchQuery("");
    router.replace(href, { scroll: false });
  };
  useEffect(() => {
    if (activeTab !== "course" || !pendingContentModule.current) return;
    const frame = window.requestAnimationFrame(() => {
      const moduleId = pendingContentModule.current;
      if (!moduleId) return;
      pendingContentModule.current = null;
      scrollToModule(moduleId);
      document.getElementById(`module-section-${moduleId}`)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab, scrollToModule]);

  // Mở trang từ liên kết `#module-section-…` / `?q=` (thông báo, mục lục)
  const scrolledFromHash = useRef(false);
  useEffect(() => {
    if (!course || scrolledFromHash.current) return;
    scrolledFromHash.current = true;
    const match = window.location.hash.match(/^#module-section-(\d+)$/);
    if (match) window.setTimeout(() => scrollToModule(match[1]), 100);
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) window.setTimeout(() => setSearchQuery(q), 0);
  }, [course, scrollToModule]);

  if (loading && !course) {
    return (
      <CourseShell course={null} role={role} backHref={backHref}>
        <CourseSkeleton />
      </CourseShell>
    );
  }

  if (!course && forbidden) {
    return (
      <CourseShell course={null} role={role} backHref={backHref}>
        <div className="mx-auto max-w-3xl p-6">
          <AccessDenied variant="inline" message={loadError || undefined} backHref={backHref} backLabel={t("courseDetail.backToCourseList")} />
        </div>
      </CourseShell>
    );
  }

  if (!course) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-app p-6 text-center">
        <p className="font-semibold text-slate-800">{loadError || t("courseDetail.courseNotFound")}</p>
        <Link href={backHref} className="text-sm font-semibold text-brand hover:underline">
          {t("courseDetail.backToListLink")}
        </Link>
      </div>
    );
  }

  const totalLessons = course.modules.reduce((acc, m) => acc + (m.lessons?.length || 0), 0);
  const trackableLessons = course.modules.flatMap((m) => m.lessons.filter((l) => l.type !== "LABEL"));
  const lessonDoneNow = trackableLessons.filter((l) => l.isCompleted).length;
  const trackable = course.totalItems ?? trackableLessons.length;
  const completed = Math.min(trackable, (course.completedItems ?? 0) - (course.completedLessons ?? 0) + lessonDoneNow);
  const percent = trackable > 0 ? Math.round((completed / trackable) * 100) : 0;
  const filteredModules = filterModules(course.modules, searchQuery, assignments, quizzes);
  const canAddTopic = role === "TEACHER" && !isReadOnly && course.status !== "CLOSED";
  const openCreateModule = () => setModuleDialog({ open: true, editing: null });

  const tabs: TabItem<CourseTab>[] = [
    { key: "course", label: t("courseDetail.tabContent") },
    { key: "members", label: t("courseDetail.tabMembers") },
    { key: "grades", label: role === "TEACHER" ? t("courseDetail.tabGradebook") : t("courseDetail.tabGrades") },
    ...(isCourseOwner ? [{ key: "learning-analysis" as const, label: t("courseDetail.tabLearningAnalysis") }] : []),
    { key: "competency", label: t("courseDetail.tabCompetency") },
    // NC-A5: thùng rác chỉ dành cho chủ khóa học
    ...(isCourseOwner ? [{ key: "trash" as const, label: t("courseDetail.tabTrash") }] : []),
  ];
  // Tab chỉ chủ khóa mới có (vd. ?tab=trash do người khác mở) → về tab nội dung
  const shownTab: CourseTab = tabs.some((tab) => tab.key === activeTab) ? activeTab : "course";

  return (
    <CourseShell
      course={course}
      role={role}
      backHref={backHref}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder={t("courseDetail.searchInCoursePlaceholder")}
      activeModuleId={activeNavId || course.modules[0]?.id}
      onModuleClick={scrollToModule}
      onAddTopic={canAddTopic ? openCreateModule : undefined}
      actionRight={
        <div className="flex items-center gap-2">
          {role === "TEACHER" && !isReadOnly && <EditModeSwitch on={editMode} onToggle={toggleEditMode} />}
          {role === "STUDENT" && (
            <div className="hidden items-center gap-2 rounded-xl border border-brand/25 bg-brand-soft px-3 py-1.5 text-xs font-semibold text-brand sm:flex">
              <span>{t("courseDetail.progressTopLabel")}</span>
              <span className="font-bold">{percent}%</span>
            </div>
          )}
        </div>
      }
    >
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHeader
          course={course}
          role={role}
          isCourseOwner={isCourseOwner}
          isAdminViewer={isAdminViewer}
          stats={{ totalLessons, completed, trackable, percent }}
          actions={actions}
        />
        <div className="mt-3 rounded-xl border border-slate-200/90 bg-white px-2 shadow-xs sm:px-4">
          <Tabs
            label={t("courseDetail.tabsAria")}
            idBase={tabsId}
            items={tabs}
            value={shownTab}
            onChange={setActiveTab}
            className="border-b-0 [scrollbar-width:none]"
          />
        </div>
      </div>

      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        <TabPanel idBase={tabsId} tabKey="course" active={shownTab === "course"}>
          <CourseContentTab
            ctx={{
              courseId,
              coursePath,
              role,
              editMode,
              isArchived,
              openedAt,
              actions,
              onPreview: setPreviewResource,
            }}
            course={course}
            modules={filteredModules}
            moduleItems={moduleItems}
            searchQuery={searchQuery}
            currentUserId={currentUser?.id == null ? undefined : String(currentUser.id)}
            canManageAnnouncements={isCourseOwner && !isArchived}
            isReadOnly={isReadOnly}
            isExpanded={isExpanded}
            onToggleModule={toggleModule}
            allExpanded={allExpanded}
            onToggleAll={toggleAllModules}
            onAddTopic={openCreateModule}
            onRenameTopic={(m) => setModuleDialog({ open: true, editing: m })}
            reorder={reorder}
            loadErrors={{ assignments: assignmentsError, quizzes: quizzesError }}
            onRetryLoad={() => {
              if (assignmentsError) void refreshAssignments();
              if (quizzesError) void refreshQuizzes();
            }}
            onObjectivesSaved={reloadCourse}
          />
        </TabPanel>
        <TabPanel idBase={tabsId} tabKey="members" active={shownTab === "members"}>
          <MembersTab courseId={courseId} isCourseOwner={isCourseOwner} isArchived={isArchived} courseCreatedAt={course.createdAt} />
        </TabPanel>
        <TabPanel idBase={tabsId} tabKey="learning-analysis" active={shownTab === "learning-analysis"}>
          <LearningAnalysisTab key={courseId} courseId={courseId} onOpenModule={openModuleFromReport} />
        </TabPanel>
        <TabPanel idBase={tabsId} tabKey="grades" active={shownTab === "grades"}>
          {role === "TEACHER" ? (
            <CourseGradebookTab courseId={courseId} coursePath={coursePath} isArchived={isArchived || isAdminViewer} />
          ) : (
            <StudentGradesView courseId={courseId} coursePath={coursePath} />
          )}
        </TabPanel>
        <TabPanel idBase={tabsId} tabKey="trash" active={shownTab === "trash"}>
          <TrashTab courseId={courseId} readOnly={isReadOnly} />
        </TabPanel>
        <TabPanel idBase={tabsId} tabKey="competency" active={shownTab === "competency"}>
          <div className="rounded-xl border border-slate-200/90 bg-white p-6 shadow-xs">
            <h3 className="text-base font-bold text-slate-900">{t("courseDetail.competencyHeading")}</h3>
            <p className="mt-1 text-xs text-slate-600">{t("courseDetail.competencyDesc")}</p>
          </div>
        </TabPanel>
      </main>

      {moduleDialog.open && (
        <ModuleTitleDialog
          key={moduleDialog.editing?.id ?? "new"}
          courseId={courseId}
          open
          editing={moduleDialog.editing}
          onClose={() => setModuleDialog({ open: false, editing: null })}
          onSaved={reloadCourse}
        />
      )}

      {previewResource && (
        <DocumentPreview
          isOpen
          resourceId={previewResource?.id ?? null}
          initialFileName={previewResource?.fileName}
          initialFileSize={previewResource?.fileSizeBytes}
          initialMimeType={previewResource?.mimeType}
          onClose={() => setPreviewResource(null)}
        />
      )}
    </CourseShell>
  );
}
