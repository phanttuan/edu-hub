"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { usePathname, useRouter } from "next/navigation";
import { CheckCircle2, CheckSquare, ChevronDown, ClipboardList, Clock, EyeOff, ListTree, Plus, X, type LucideIcon } from "lucide-react";
import type { CourseContentDto, LessonDto, ModuleDto } from "@/lib/types/learning-content";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { QuizDto } from "@/lib/types/quiz";
import { fetchCourseContent } from "@/lib/api/learning-content-api";
import { fetchCourseAssignments } from "@/lib/api/assignment-api";
import { fetchCourseQuizzes } from "@/lib/api/quiz-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { LESSON_TYPE_META } from "@/lib/lesson-types";
import { usePageTitle } from "@/lib/use-page-title";
import TeacherTopbar from "@/app/teacher/components/TeacherTopbar";
import { APP_NAV, COURSE_LIST_HREF } from "@/app/components/common/app-nav";
import ReadOnlyBanner from "@/app/components/common/ReadOnlyBanner";
import { roleLabelOf, useShellProfile, type ShellProfile } from "@/app/components/common/use-shell-profile";
import { translate, useI18n } from "@/lib/i18n";

export type CourseRole = "TEACHER" | "STUDENT";

type IndexItem = {
  key: string;
  kind: "lesson" | "assignment" | "quiz";
  moduleId: string;
  title: string;
  href: string | null;
  icon: LucideIcon;
  iconClass: string;
  order: number;
  hidden: boolean;
  done: boolean;
  inProgress?: boolean;
};

function buildIndexItems(m: ModuleDto, assignments: AssignmentDto[], quizzes: QuizDto[], coursePath: string): IndexItem[] {
  const lessons: IndexItem[] = (m.lessons ?? []).map((l: LessonDto) => {
    const meta = LESSON_TYPE_META[l.type] ?? LESSON_TYPE_META.PAGE;
    return {
      key: `lesson-${l.id}`,
      kind: "lesson",
      moduleId: m.id,
      title: l.title,
      href: l.type === "LABEL" ? null : `${coursePath}/lessons/${l.id}`,
      icon: meta.icon,
      iconClass: "text-slate-500",
      order: l.orderIndex,
      hidden: l.status !== "PUBLISHED",
      done: Boolean(l.isCompleted),
    };
  });
  const asg: IndexItem[] = assignments
    .filter((a) => a.moduleId === m.id)
    .map((a) => ({
      key: `assignment-${a.id}`,
      kind: "assignment",
      moduleId: m.id,
      title: a.title,
      href: `${coursePath}/assignments/${a.id}`,
      icon: ClipboardList,
      iconClass: "text-pink-500",
      order: a.orderIndex,
      hidden: a.status === "DRAFT",
      done: Boolean(a.mySubmission),
    }));
  const qz: IndexItem[] = quizzes
    .filter((q) => q.moduleId === m.id)
    .map((q) => ({
      key: `quiz-${q.id}`,
      kind: "quiz",
      moduleId: m.id,
      title: q.title,
      href: `${coursePath}/quizzes/${q.id}`,
      icon: CheckSquare,
      iconClass: "text-violet-500",
      order: typeof q.orderIndex === "number" ? q.orderIndex : 1_000_000 + (Date.parse(q.createdAt) || 0),
      hidden: q.status === "DRAFT",
      done: Boolean(q.myAttempts && q.myAttempts.count > 0 && !q.myAttempts.inProgressAttemptId),
      inProgress: Boolean(q.myAttempts?.inProgressAttemptId),
    }));
  const rank = { lesson: 0, assignment: 1, quiz: 2 } as const;
  return [...lessons, ...asg, ...qz].sort((a, b) => a.order - b.order || rank[a.kind] - rank[b.kind]);
}

export function coursePathOf(role: CourseRole, courseId: string) {
  return role === "TEACHER" ? `/teacher/content/courses/${courseId}` : `/student/content/courses/${courseId}`;
}

export function useCourseContent(courseId: string) {
  const [course, setCourse] = useState<CourseContentDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);

  const reload = useCallback(async () => {
    try {
      const data = await fetchCourseContent(courseId);
      setCourse(data);
      setError("");
      setForbidden(false);
      return data;
    } catch (err) {
      setError((err as Error)?.message || translate("courseShell.loadCourseFailed"));
      setForbidden(isForbiddenError(err));
      return null;
    }
  }, [courseId]);

  useEffect(() => {
    let active = true;
    fetchCourseContent(courseId)
      .then((data) => active && setCourse(data))
      .catch((err) => {
        if (!active) return;
        setError((err as Error)?.message || translate("courseShell.loadCourseFailed"));
        setForbidden(isForbiddenError(err));
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [courseId]);

  return { course, setCourse, loading, error, forbidden, reload };
}

export function useCurrentUser(role: CourseRole): ShellProfile {
  const profile = useShellProfile();
  return (
    profile ?? {
      id: "",
      fullName: "",
      role: roleLabelOf(role),
      roleCode: role,
      avatarUrl: role === "TEACHER" ? "/images/teacher.webp" : "/images/student.webp",
    }
  );
}

function isModifiedClick(e: React.MouseEvent) {
  return e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
}

interface CourseShellProps {
  course: CourseContentDto | null;
  courseId?: string;
  role: CourseRole;
  backHref: string;
  searchQuery?: string;
  onSearchChange?: (v: string) => void;
  searchPlaceholder?: string;
  pageTitle?: string | null;
  actionRight?: React.ReactNode;
  activeModuleId?: string;
  activeLessonId?: string;
  onModuleClick?: (moduleId: string) => void;
  onAddTopic?: () => void;
  beforeNavigate?: () => Promise<boolean>;
  children: React.ReactNode;
}

export default function CourseShell({
  course,
  courseId,
  role,
  backHref,
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  pageTitle,
  actionRight,
  activeModuleId,
  activeLessonId,
  onModuleClick,
  onAddTopic,
  beforeNavigate,
  children,
}: CourseShellProps) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const profile = useShellProfile();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  useFocusTrap(drawerRef, drawerOpen, () => setDrawerOpen(false));
  const [collapsedModules, setCollapsedModules] = useState<Record<string, boolean>>({});
  const pathname = usePathname();

  usePageTitle([pageTitle, course?.name]);

  const [assignments, setAssignments] = useState<AssignmentDto[]>([]);
  const [quizzes, setQuizzes] = useState<QuizDto[]>([]);
  const courseIdForIndex = courseId ?? course?.id;
  useEffect(() => {
    if (!courseIdForIndex) return;
    let active = true;
    fetchCourseAssignments(courseIdForIndex)
      .then((data) => active && setAssignments(data))
      .catch(() => {});
    fetchCourseQuizzes(courseIdForIndex)
      .then((data) => active && setQuizzes(data))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [courseIdForIndex]);

  const coursePath = course ? coursePathOf(role, course.id) : courseIdForIndex ? coursePathOf(role, courseIdForIndex) : "";
  const area = role === "TEACHER" ? "teacher" : "student";
  const courseListHref = COURSE_LIST_HREF[area];

  const breadcrumbs = useMemo(() => {
    void locale;
    const list = [{ href: courseListHref, label: t("courseShell.coursesCrumb") }];
    if (course && coursePath && pathname !== coursePath) list.push({ href: coursePath, label: course.name });
    return list;
  }, [courseListHref, course, coursePath, pathname, locale, t]);

  const moduleHref = (moduleId: string) => `${coursePath}#module-section-${moduleId}`;

  const goToModule = async (moduleId: string) => {
    if (beforeNavigate && !(await beforeNavigate())) return;
    if (onModuleClick) onModuleClick(moduleId);
    else router.push(moduleHref(moduleId));
    if (window.innerWidth < 1024) setDrawerOpen(false);
  };

  const onItemLinkClick = async (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (isModifiedClick(e)) return;
    e.preventDefault();
    if (beforeNavigate && !(await beforeNavigate())) return;
    setDrawerOpen(false);
    router.push(href);
  };

  const onModuleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, moduleId: string) => {
    if (isModifiedClick(e)) return;
    e.preventDefault();
    void goToModule(moduleId);
  };

  const indexByModule = useMemo(() => {
    const map = new Map<string, IndexItem[]>();
    for (const m of course?.modules ?? []) map.set(m.id, buildIndexItems(m, assignments, quizzes, coursePath));
    return map;
  }, [course, assignments, quizzes, coursePath]);

  const isItemActive = (item: IndexItem) =>
    item.kind === "lesson" ? item.key === `lesson-${activeLessonId}` : Boolean(item.href && pathname?.startsWith(item.href));

  return (
    <div className="min-h-screen bg-[#f0f2f5] text-slate-800 antialiased font-sans">
      <TeacherTopbar
        profile={profile}
        audience={area}
        searchQuery={searchQuery ?? ""}
        onSearchChange={onSearchChange}
        placeholder={searchPlaceholder ?? t("courseShell.defaultSearchPlaceholder")}
        showLogo={true}
        logoHref={backHref}
        breadcrumbs={breadcrumbs}
        actionRight={actionRight}
        menuItems={[
          { label: t("courseShell.profileMenu"), href: `/${area}/profile` },
          { label: t("courseShell.logoutMenu"), href: "/login" },
        ]}
      />
      {profile?.roleCode === "ADMIN" && (
        <ReadOnlyBanner areaLabel={role === "TEACHER" ? t("courseShell.adminTeacherView") : t("courseShell.adminStudentView")} />
      )}

      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        aria-label={t("courseShell.openOutlineAria")}
        aria-expanded={drawerOpen}
        aria-controls="course-outline-drawer"
        title={t("courseShell.outlineTitle")}
        className="fixed left-3 top-20 z-30 flex h-10 w-10 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 shadow-md transition-all duration-200 hover:scale-105 hover:border-brand hover:text-brand active:scale-95"
      >
        <ListTree className="h-5 w-5" />
      </button>

      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs transition-opacity"
        />
      )}
      <aside
        ref={drawerRef}
        id="course-outline-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t("courseShell.outlineTitle")}
        inert={!drawerOpen}
        className={`fixed left-0 top-0 z-50 flex h-full w-[330px] max-w-[88vw] flex-col border-r border-slate-200 bg-white shadow-2xl transition-transform duration-300 ease-in-out ${
          drawerOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
          <div className="flex min-w-0 items-center gap-2 text-[15px] font-bold text-slate-800">
            <ListTree className="h-5 w-5 shrink-0 text-brand" />
            <span className="truncate">{course?.name || t("courseShell.outlineTitle")}</span>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label={t("courseShell.closeOutlineAria")}
            className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          <ul className="space-y-1.5">
            {course?.modules?.map((m) => {
              const isSelected = activeModuleId === m.id;
              const isCollapsed = collapsedModules[m.id] ?? false;
              const items = indexByModule.get(m.id) ?? [];
              const hasLessons = items.length > 0;
              return (
                <li key={m.id}>
                  <div
                    className={`flex w-full items-start gap-1 rounded-xl p-1.5 pr-2.5 text-[13px] font-semibold transition ${
                      isSelected ? "bg-brand text-white shadow-sm" : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setCollapsedModules((prev) => ({ ...prev, [m.id]: !isCollapsed }))}
                      aria-expanded={!isCollapsed}
                      aria-label={isCollapsed ? t("courseShell.expandTopicAria") : t("courseShell.collapseTopicAria")}
                      disabled={!hasLessons}
                      className={`grid h-6 w-6 shrink-0 place-items-center rounded-md transition ${
                        isSelected ? "text-white hover:bg-white/20" : "text-slate-500 hover:bg-slate-200"
                      } ${hasLessons ? "" : "opacity-40"}`}
                    >
                      <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isCollapsed ? "-rotate-90" : ""}`} />
                    </button>
                    {coursePath ? (
                      <Link
                        href={moduleHref(m.id)}
                        onClick={(e) => onModuleLinkClick(e, m.id)}
                        className="line-clamp-2 flex-1 py-0.5 text-left leading-snug"
                      >
                        {m.title}
                      </Link>
                    ) : (
                      <span className="line-clamp-2 flex-1 py-0.5 leading-snug">{m.title}</span>
                    )}
                  </div>

                  {hasLessons && !isCollapsed && (
                    <ul className="ml-5 mt-1 space-y-0.5 border-l-2 border-slate-200 pl-2">
                      {items.map((item) => {
                        const Icon = item.icon;
                        const isActive = isItemActive(item);
                        const className = `flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] transition ${
                          isActive ? "bg-brand-soft font-semibold text-brand" : "text-slate-600 hover:bg-brand-soft hover:text-brand"
                        } ${item.hidden ? "opacity-60" : ""}`;
                        const body = (
                          <>
                            <Icon className={`h-3.5 w-3.5 shrink-0 ${item.iconClass}`} aria-hidden />
                            <span className="flex-1 truncate">{item.title}</span>
                            {item.hidden && <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-label={t("courseShell.hiddenAria")} />}
                            {role === "STUDENT" && item.inProgress && (
                              <Clock className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label={t("courseShell.inProgressAria")} />
                            )}
                            {role === "STUDENT" && item.done && (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-label={t("courseShell.completedAria")} />
                            )}
                          </>
                        );
                        const kindTitle =
                          item.kind === "assignment"
                            ? t("courseShell.assignmentTitle")
                            : item.kind === "quiz"
                              ? t("courseShell.quizTitle")
                              : undefined;
                        return (
                          <li key={item.key}>
                            {item.href ? (
                              <Link
                                href={item.href}
                                onClick={(e) => onItemLinkClick(e, item.href!)}
                                title={kindTitle}
                                aria-current={isActive ? "page" : undefined}
                                className={className}
                              >
                                {body}
                              </Link>
                            ) : (
                              <button type="button" onClick={() => goToModule(item.moduleId)} className={className}>
                                {body}
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {role === "TEACHER" && onAddTopic && (
          <div className="border-t border-slate-200 p-3">
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                onAddTopic();
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand/40 bg-brand-soft/50 py-2.5 text-[13px] font-bold text-brand transition hover:bg-brand-soft"
            >
              <Plus className="h-4 w-4" /> {t("courseShell.addTopicBtn")}
            </button>
          </div>
        )}

        <nav aria-label={t("courseShell.mainNavHeading")} className="border-t border-slate-200 p-3">
          <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">{t("courseShell.mainNavHeading")}</p>
          <ul className="grid grid-cols-2 gap-1">
            {APP_NAV[area].map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    onClick={(e) => onItemLinkClick(e, item.href)}
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] font-medium text-slate-700 transition hover:bg-slate-100 hover:text-brand"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>

      <div className="page-enter">{children}</div>
    </div>
  );
}
