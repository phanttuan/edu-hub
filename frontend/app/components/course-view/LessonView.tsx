"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileText,
  FolderOpen,
  Globe,
  HardDrive,
  ListTree,
  Loader2,
  Maximize2,
  Pencil,
  Sparkles,
} from "lucide-react";
import type { LessonDto, ResourceDto } from "@/lib/types/learning-content";
import { fetchLessonDetail, toggleLessonProgress } from "@/lib/api/learning-content-api";
import { fetchResourcePreview, triggerResourceDownload } from "@/lib/api/resource-api";
import { DISPLAY_OPTIONS, LESSON_TYPE_META, fileTypeLabel } from "@/lib/lesson-types";
import { formatFileSize } from "@/lib/format-number";
import { formatDate } from "@/lib/format-date";
import { readingMinutes, withHeadingAnchors } from "@/lib/rich-html";
import DocumentPreview from "@/components/resource/DocumentPreview";
import RichContent from "@/components/content/RichContent";
import { toast } from "@/app/components/common/Toast";
import { readableLessonFile } from "@/lib/lesson-files";
import CourseShell, { coursePathOf, useCourseContent, type CourseRole } from "./CourseShell";
import AccessDenied from "@/app/components/common/AccessDenied";
import { isForbiddenError } from "@/lib/api/http-client";
import { fetchCourseAssignments } from "@/lib/api/assignment-api";
import { fetchCourseQuizzes } from "@/lib/api/quiz-api";
import CourseHero, { HeroButton, type HeroStat } from "./CourseHero";
import { translate, useI18n } from "@/lib/i18n";

interface LessonViewProps {
  courseId: string;
  lessonId: string;
  role: CourseRole;
  backHref: string;
}

const isEmbeddable = (mime: string) =>
  mime === "application/pdf" || mime.startsWith("image/") || mime.startsWith("video/") || mime.startsWith("audio/");

function Card({ title, icon: Icon, children, className = "" }: { title?: string; icon?: typeof FileText; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-slate-200/90 bg-white shadow-xs ${className}`}>
      {title && (
        <h2 className="flex items-center gap-2 border-b border-slate-100 px-5 py-3.5 text-[14px] font-bold text-slate-800">
          {Icon && <Icon className="h-4 w-4 text-brand" />}
          {title}
        </h2>
      )}
      {children}
    </section>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon: typeof FileText; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-5 py-2.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
      <span className="w-24 shrink-0 text-[13px] text-slate-500">{label}</span>
      <span className="min-w-0 flex-1 break-words text-[13.5px] font-medium text-slate-800">{value}</span>
    </div>
  );
}

function EmbeddedFile({ resource }: { resource: ResourceDto }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetchResourcePreview(resource.id)
      .then((res) => active && setUrl(res.url))
      .catch((err) => active && setError((err as Error)?.message || translate("lessonView.errLoadFile")));
    return () => {
      active = false;
    };
  }, [resource.id]);

  if (error) return <p className="m-5 rounded-xl bg-amber-50 p-4 text-[13.5px] text-amber-800">{error}</p>;
  if (!url)
    return (
      <div className="grid h-[70vh] place-items-center">
        <Loader2 className="h-7 w-7 animate-spin text-brand" />
      </div>
    );

  const mime = resource.mimeType;
  if (mime.startsWith("image/")) {
    // eslint-disable-next-line @next/next/no-img-element -- external signed URL
    return <img src={url} alt={resource.fileName} className="mx-auto max-h-[78vh] rounded-xl" />;
  }
  // Tệp giáo viên tải lên không kèm phụ đề → không có <track> để gắn (giáo viên có thể đính kèm bản ghi chữ riêng)
  // eslint-disable-next-line jsx-a11y/media-has-caption -- xem chú thích trên
  if (mime.startsWith("video/")) return <video src={url} controls className="w-full rounded-xl bg-black" />;
  // eslint-disable-next-line jsx-a11y/media-has-caption -- xem chú thích trên
  if (mime.startsWith("audio/")) return <audio src={url} controls className="m-5 w-[calc(100%-2.5rem)]" />;
  return <iframe src={url} title={resource.fileName} className="h-[78vh] w-full rounded-xl" />;
}

function DownloadButton({ resource, compact }: { resource: ResourceDto; compact?: boolean }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const dlLabel = t("lessonView.downloadFileTitle", { name: resource.fileName });
  return (
    <button
      onClick={async () => {
        setBusy(true);
        await triggerResourceDownload(resource.id, resource.fileName).catch((err) =>
          toast.error(t("lessonView.errDownloadFile"), (err as Error)?.message || t("lessonView.tryAgain")),
        );
        setBusy(false);
      }}
      title={dlLabel}
      aria-label={dlLabel}
      className={
        compact
          ? "grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          : "flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover"
      }
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      {!compact && t("lessonView.download")}
    </button>
  );
}

function embedSandbox(url: string): string {
  const base = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation";
  try {
    const sameOrigin = typeof window === "undefined" || new URL(url).origin === window.location.origin;
    return sameOrigin ? base : base + " allow-same-origin";
  } catch {
    return base;
  }
}

export default function LessonView({ courseId, lessonId, role, backHref }: LessonViewProps) {
  const router = useRouter();
  const { t } = useI18n();
  const coursePath = coursePathOf(role, courseId);
  const { course, reload } = useCourseContent(courseId);
  const [lesson, setLesson] = useState<LessonDto | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [preview, setPreview] = useState<ResourceDto | null>(null);
  const [savingProgress, setSavingProgress] = useState(false);
  const [activities, setActivities] = useState<{ id: string; moduleId: string; order: number; title: string; href: string }[]>([]);
  useEffect(() => {
    let active = true;
    Promise.all([
      fetchCourseAssignments(courseId).catch(() => []),
      fetchCourseQuizzes(courseId).catch(() => []),
    ]).then(([assignments, quizzes]) => {
      if (!active) return;
      setActivities([
        ...assignments.map((x) => ({
          id: `assignment-${x.id}`,
          moduleId: x.moduleId,
          order: x.orderIndex,
          title: x.title,
          href: `${coursePathOf(role, courseId)}/assignments/${x.id}`,
        })),
        ...quizzes.map((x) => ({
          id: `quiz-${x.id}`,
          moduleId: x.moduleId,
          order: x.orderIndex ?? 0,
          title: x.title,
          href: `${coursePathOf(role, courseId)}/quizzes/${x.id}`,
        })),
      ]);
    });
    return () => {
      active = false;
    };
  }, [courseId, role]);
  const [downloadingAll, setDownloadingAll] = useState(false);

  useEffect(() => {
    let active = true;
    fetchLessonDetail(lessonId)
      .then((l) => {
        if (!active) return;
        if (l.type === "LABEL") router.replace(`${coursePath}#module-section-${l.moduleId}`);
        else setLesson(l);
      })
      .catch((err) => {
        if (!active) return;
        setForbidden(isForbiddenError(err));
        setError((err as Error)?.message || translate("lessonView.errLoadContent"));
      });
    return () => {
      active = false;
    };
  }, [lessonId, coursePath, router]);

  const page = useMemo(() => (lesson?.type === "PAGE" ? withHeadingAnchors(lesson.content) : null), [lesson]);

  const topic = course?.modules.find((m) => m.id === lesson?.moduleId);
  const meta = lesson ? (LESSON_TYPE_META[lesson.type] ?? LESSON_TYPE_META.PAGE) : undefined;
  const settings = lesson?.settings ?? {};
  const files = lesson?.resources ?? [];

  const sequence =
    course?.modules.flatMap((m) =>
      [
        ...m.lessons
          .filter((l) => l.type !== "LABEL")
          .map((l) => ({ id: l.id, order: l.orderIndex, title: l.title, href: `${coursePath}/lessons/${l.id}` })),
        ...activities.filter((x) => x.moduleId === m.id),
      ].sort((x, y) => x.order - y.order),
    ) ?? [];
  const index = sequence.findIndex((l) => l.id === lessonId);
  const prev = index > 0 ? sequence[index - 1] : undefined;
  const next = index >= 0 && index < sequence.length - 1 ? sequence[index + 1] : undefined;
  const isCompleted = course?.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId)?.isCompleted ?? false;
  const hidden = lesson?.status !== "PUBLISHED";
  const isArchived = course?.status === "ARCHIVED";

  const toggleCompleted = async () => {
    setSavingProgress(true);
    try {
      await toggleLessonProgress(lessonId, !isCompleted);
      await reload();
    } catch (err) {
      toast.error(t("lessonView.errUpdateProgress"), (err as Error)?.message || t("lessonView.tryAgain"));
    } finally {
      setSavingProgress(false);
    }
  };

  const downloadAll = async () => {
    setDownloadingAll(true);
    let failed = 0;
    for (const r of files) {
      await triggerResourceDownload(r.id, r.fileName).catch(() => {
        failed += 1;
      });
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    setDownloadingAll(false);
    if (failed > 0) {
      toast.error(
        t("lessonView.errSomeFilesFailedTitle"),
        t("lessonView.errSomeFilesFailedMsg", { failed, total: files.length }),
      );
    }
  };

  const heroStats = (): HeroStat[] => {
    if (!lesson) return [];
    const stats: HeroStat[] = [];
    if (lesson.type === "PAGE") {
      stats.push({ dot: "sky", label: t("lessonView.readTimeStat", { mins: readingMinutes(lesson.content) }) });
      if (page?.headings.length) stats.push({ dot: "violet", label: t("lessonView.headingsStat", { count: page.headings.length }) });
    } else if (lesson.type === "FILE" && files[0]) {
      stats.push({ dot: "sky", label: fileTypeLabel(files[0].fileName, files[0].mimeType) || t("lessonView.fileFallback") });
      stats.push({ dot: "amber", label: formatFileSize(files[0].fileSizeBytes) });
    } else if (lesson.type === "FOLDER") {
      const total = files.reduce((acc, f) => acc + Number(f.fileSizeBytes || 0), 0);
      stats.push({ dot: "sky", label: t("lessonView.filesCount", { count: files.length }) });
      if (total) stats.push({ dot: "amber", label: formatFileSize(total) });
    } else if (lesson.type === "URL" && lesson.externalUrl) {
      try {
        stats.push({ dot: "sky", label: new URL(lesson.externalUrl).hostname });
      } catch {}
    }
    const updated = formatDate(lesson.updatedAt, "");
    if (updated) stats.push({ dot: "slate", label: t("lessonView.updatedStat", { date: updated }) });
    if (role === "STUDENT" && isCompleted) stats.push({ icon: Check, highlight: true, label: t("lessonView.completed") });
    if (isArchived) {
      stats.push({
        dot: "slate",
        label: role === "TEACHER" ? t("lessonView.archivedTeacherStat") : t("lessonView.archivedStudentStat"),
      });
    }
    return stats;
  };

  const heroActions =
    role === "TEACHER" ? (
      <>
        {!isArchived && (
          <HeroButton variant="solid" href={`/teacher/content/courses/${courseId}/lessons/${lessonId}/edit`}>
            <Pencil className="h-4 w-4" /> {t("lessonView.editBtn")}
          </HeroButton>
        )}
        {!isArchived && (lesson?.type === "PAGE" || ((lesson?.type === "FILE" || lesson?.type === "FOLDER") && readableLessonFile(lesson.resources))) && (
          <HeroButton href={`/teacher/question-bank?generate=${lessonId}&course=${courseId}`}>
            <Sparkles className="h-4 w-4" /> {t("lessonView.generateQuestionsBtn")}
          </HeroButton>
        )}
        <HeroButton href={`${coursePath}#module-section-${lesson?.moduleId ?? ""}`}>
          <ArrowLeft className="h-4 w-4" /> {t("lessonView.backToCourse")}
        </HeroButton>
      </>
    ) : isArchived ? (
      <HeroButton href={`${coursePath}#module-section-${lesson?.moduleId ?? ""}`}>
        <ArrowLeft className="h-4 w-4" /> {t("lessonView.backToCourse")}
      </HeroButton>
    ) : (
      <>
        <HeroButton variant={isCompleted ? "success" : "solid"} onClick={toggleCompleted} disabled={savingProgress}>
          {savingProgress ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isCompleted ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <Circle className="h-4 w-4" />
          )}
          {isCompleted ? t("lessonView.completed") : t("lessonView.markDone")}
        </HeroButton>
        <HeroButton href={`${coursePath}#module-section-${lesson?.moduleId ?? ""}`}>
          <ArrowLeft className="h-4 w-4" /> {t("lessonView.backToCourse")}
        </HeroButton>
      </>
    );

  const descriptionCard = lesson?.description ? (
    <Card title={t("lessonView.descHeading")} icon={FileText}>
      <RichContent html={lesson.description} className="px-5 py-4 !text-[14px] text-slate-600" />
    </Card>
  ) : null;

  const renderBody = () => {
    if (!lesson || !meta) return null;
    const display = settings.display ?? "AUTO";

    switch (lesson.type) {
      case "PAGE": {
        const showPageAside = role === "TEACHER" || (page && page.headings.length > 0);
        return (
          <div className={showPageAside ? "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]" : "space-y-5"}>
            <article className="rounded-2xl border border-slate-200/90 bg-white px-6 py-8 shadow-xs sm:px-8 lg:px-10 lg:py-10">
              {lesson.description && (
                <div className="mb-8 rounded-xl border-l-4 border-brand bg-brand-soft/60 px-5 py-4">
                  <RichContent html={lesson.description} className="!text-[14.5px] text-slate-700" />
                </div>
              )}
              <RichContent html={page?.html} className="!text-[16px] !leading-[1.8]" />
            </article>

            {showPageAside && (
              <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
                {page && page.headings.length > 0 && (
                  <Card title={t("lessonView.onThisPage")} icon={ListTree}>
                    <nav className="max-h-[50vh] overflow-y-auto py-2">
                      {page.headings.map((h) => (
                        <a
                          key={h.id}
                          href={`#${h.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            document.getElementById(h.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }}
                          className={`block border-l-2 border-transparent py-1.5 pr-4 text-[13px] text-slate-600 transition hover:border-brand hover:bg-brand-soft/50 hover:text-brand ${
                            h.level === 1 ? "pl-4 font-semibold" : h.level === 2 ? "pl-4" : "pl-8"
                          }`}
                        >
                          {h.text}
                        </a>
                      ))}
                    </nav>
                  </Card>
                )}
                {role === "TEACHER" && (
                  <Card title={t("lessonView.infoHeading")} icon={FileText}>
                    <div className="py-2">
                      <InfoRow icon={FileText} label={t("lessonView.infoType")} value={meta.label} />
                      <InfoRow
                        icon={Clock}
                        label={t("lessonView.infoReadTime")}
                        value={t("lessonView.readMinutesVal", { mins: readingMinutes(lesson.content) })}
                      />
                      <InfoRow icon={CalendarDays} label={t("lessonView.infoUpdated")} value={formatDate(lesson.updatedAt)} />
                    </div>
                  </Card>
                )}
              </aside>
            )}
          </div>
        );
      }

      case "FILE": {
        const file = files[0];
        if (!file) return <Card><p className="p-8 text-center text-slate-500">{t("lessonView.noFilesYet")}</p></Card>;
        const embed = (display === "AUTO" || display === "EMBED") && isEmbeddable(file.mimeType);
        const showSize = settings.showSize !== false;
        const showType = settings.showType !== false;
        const showFileAside = role === "TEACHER" || !!descriptionCard;
        return (
          <div className={showFileAside ? "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]" : "space-y-5"}>
            <Card className="overflow-hidden">
              {embed ? (
                <>
                  <div className="bg-slate-50 p-2">
                    <EmbeddedFile resource={file} />
                  </div>
                  {role === "STUDENT" && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5">
                      {showSize ? (
                        <p className="text-[12.5px] text-slate-500">
                          {t("lessonView.fileSizeLabel")}{" "}
                          <span className="font-semibold text-slate-700">
                            {formatFileSize(file.fileSizeBytes)}
                          </span>
                        </p>
                      ) : (
                        <span />
                      )}
                      <div className="w-44">
                        <DownloadButton resource={file} />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-col items-center px-6 py-16 text-center">
                  <div className="grid h-24 w-24 place-items-center rounded-3xl bg-sky-50 text-sky-600">
                    <FileIcon className="h-12 w-12" />
                  </div>
                  <p className="mt-5 max-w-lg break-words text-[18px] font-bold text-slate-900">{file.fileName}</p>
                  <p className="mt-1 text-[13.5px] text-slate-500">
                    {display === "DOWNLOAD"
                      ? t("lessonView.downloadRequiredHint")
                      : t("lessonView.previewOrDownloadHint")}
                  </p>
                  <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                    {display !== "DOWNLOAD" && (
                      <button
                        onClick={() => setPreview(file)}
                        className="flex items-center gap-2 rounded-xl border border-slate-300 px-5 py-2.5 text-[14px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="h-4 w-4" /> {t("lessonView.openViewerBtn")}
                      </button>
                    )}
                    <div className="w-44">
                      <DownloadButton resource={file} />
                    </div>
                  </div>
                  {role === "STUDENT" && showSize && (
                    <p className="mt-3 text-[12.5px] text-slate-500">
                      {t("lessonView.fileSizeLabel")}{" "}
                      <span className="font-semibold text-slate-700">
                        {formatFileSize(file.fileSizeBytes)}
                      </span>
                    </p>
                  )}
                </div>
              )}
            </Card>

            {showFileAside && (
              <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
                {role === "TEACHER" && (
                  <Card title={t("lessonView.fileInfoHeading")} icon={FileIcon}>
                    <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
                      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-600">
                        <FileText className="h-5 w-5" />
                      </div>
                      <p className="min-w-0 break-words text-[14px] font-semibold text-slate-900">{file.fileName}</p>
                    </div>
                    <div className="py-2">
                      {showType && <InfoRow icon={FileText} label={t("lessonView.infoFormat")} value={fileTypeLabel(file.fileName, file.mimeType)} />}
                      {showSize && <InfoRow icon={HardDrive} label={t("lessonView.infoSize")} value={formatFileSize(file.fileSizeBytes)} />}
                      <InfoRow icon={CalendarDays} label={t("lessonView.infoUploaded")} value={formatDate(file.createdAt)} />
                    </div>
                    <div className="space-y-2 border-t border-slate-100 p-4">
                      <button
                        onClick={() => setPreview(file)}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-[14px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Maximize2 className="h-4 w-4" /> {t("lessonView.fullscreenBtn")}
                      </button>
                      <DownloadButton resource={file} />
                    </div>
                  </Card>
                )}
                {descriptionCard}
              </aside>
            )}
          </div>
        );
      }

      case "FOLDER": {
        const total = files.reduce((acc, f) => acc + Number(f.fileSizeBytes || 0), 0);
        return (
          <div className="space-y-5">
            {descriptionCard}
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 place-items-center rounded-xl bg-sky-50 text-sky-600">
                    <FolderOpen className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[15px] font-bold text-slate-900">{t("lessonView.folderHeading")}</p>
                    <p className="text-[12.5px] text-slate-500">
                      {t("lessonView.filesCount", { count: files.length })}{total ? ` · ${formatFileSize(total)}` : ""}
                    </p>
                  </div>
                </div>
                {files.length > 1 && (
                  <button
                    onClick={downloadAll}
                    disabled={downloadingAll}
                    className="flex items-center gap-2 rounded-xl bg-brand px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                  >
                    {downloadingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    {t("lessonView.downloadAllBtn")}
                  </button>
                )}
              </div>
              {files.length === 0 ? (
                <p className="p-10 text-center text-slate-500">{t("lessonView.emptyFolder")}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left">
                    <thead className="bg-slate-50 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3">{t("lessonView.colFileName")}</th>
                        <th className="px-4 py-3 text-center">{t("lessonView.colFormat")}</th>
                        <th className="px-4 py-3 text-center">{t("lessonView.colSize")}</th>
                        <th className="px-4 py-3 text-center">{t("lessonView.colUploadDate")}</th>
                        <th className="px-5 py-3 text-center">{t("lessonView.colActions")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {files.map((r) => (
                        <tr key={r.id} className="transition hover:bg-slate-50/70">
                          <td className="px-5 py-3">
                            <button
                              onClick={() => setPreview(r)}
                              className="flex items-center gap-3 text-left text-[14px] font-semibold text-brand hover:underline"
                            >
                              <FileText className="h-5 w-5 shrink-0 text-sky-600" />
                              <span className="break-all">{r.fileName}</span>
                            </button>
                          </td>
                          <td className="px-4 py-3 text-center text-[13px] text-slate-600">{fileTypeLabel(r.fileName, r.mimeType)}</td>
                          <td className="px-4 py-3 text-center text-[13px] text-slate-600">{formatFileSize(r.fileSizeBytes)}</td>
                          <td className="px-4 py-3 text-center text-[13px] text-slate-600">{formatDate(r.createdAt, "")}</td>
                          <td className="px-5 py-3">
                            <div className="flex justify-center gap-1">
                              <button
                                onClick={() => setPreview(r)}
                                title={t("lessonView.viewTitle")}
                                className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                              >
                                <Eye className="h-4 w-4" />
                              </button>
                              <DownloadButton resource={r} compact />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        );
      }

      case "URL": {
        const url = lesson.externalUrl ?? "";
        let host = url;
        try {
          host = new URL(url).hostname;
        } catch {}
        const sameTab = display === "OPEN";
        const displayLabel = DISPLAY_OPTIONS.URL.find((o) => o.value === display)?.label ?? t("lessonView.autoFallback");
        return (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="space-y-5">
              <Card>
                <div className="flex flex-col items-center px-6 py-14 text-center">
                  <div className="grid h-24 w-24 place-items-center rounded-3xl bg-sky-50 text-sky-600">
                    <Globe className="h-12 w-12" />
                  </div>
                  <p className="mt-5 text-[20px] font-bold text-slate-900">{host}</p>
                  <p className="mt-1 max-w-2xl break-all font-mono text-[13px] text-slate-500">{url}</p>
                  <a
                    href={url}
                    target={sameTab ? undefined : "_blank"}
                    rel="noopener noreferrer"
                    className="mt-7 inline-flex items-center gap-2 rounded-xl bg-brand px-7 py-3 text-[15px] font-semibold text-white shadow-md shadow-brand/20 hover:bg-brand-hover"
                  >
                    {t("lessonView.openLinkBtn")} <ExternalLink className="h-4 w-4" />
                  </a>
                  <p className="mt-3 text-[12.5px] text-slate-600">
                    {sameTab ? t("lessonView.opensSameTab") : t("lessonView.opensNewTab")}
                  </p>
                </div>
              </Card>
              {display === "EMBED" && (
                <Card className="overflow-hidden">
                  <iframe
                    src={url}
                    title={lesson.title}
                    className="h-[75vh] w-full"
                    sandbox={embedSandbox(url)}
                    referrerPolicy="no-referrer"
                    allow="fullscreen"
                  />
                  <p className="border-t border-slate-100 px-5 py-2.5 text-center text-[12px] text-slate-600">
                    {t("lessonView.embedBlockedHint")}
                  </p>
                </Card>
              )}
            </div>
            <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
              <Card title={t("lessonView.linkInfoHeading")} icon={Globe}>
                <div className="py-2">
                  <InfoRow icon={Globe} label={t("lessonView.infoDomain")} value={host} />
                  <InfoRow icon={ExternalLink} label={t("lessonView.infoOpenMode")} value={displayLabel} />
                  <InfoRow icon={CalendarDays} label={t("lessonView.infoUpdated")} value={formatDate(lesson.updatedAt)} />
                </div>
              </Card>
              {descriptionCard}
            </aside>
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <CourseShell
      course={course}
      courseId={courseId}
      role={role}
      backHref={backHref}
      activeModuleId={lesson?.moduleId}
      activeLessonId={lessonId}
      pageTitle={lesson?.title}
    >
      {error && forbidden ? (
        <main className="mx-auto max-w-3xl px-4 py-6">
          <AccessDenied variant="inline" message={error} backHref={coursePath} backLabel={t("lessonView.backToCourse")} />
        </main>
      ) : error ? (
        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">{error}</div>
        </main>
      ) : !lesson || !meta ? (
        <main className="mx-auto grid max-w-[1440px] place-items-center px-4 py-24">
          <Loader2 className="h-7 w-7 animate-spin text-brand" />
        </main>
      ) : (
        <>
          <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
            <CourseHero
              eyebrow={{
                icon: meta.icon,
                primary: course?.name ?? t("lessonView.courseFallback"),
                primaryHref: coursePath,
                secondary: topic?.title,
                secondaryHref: topic ? `${coursePath}#module-section-${topic.id}` : undefined,
              }}
              title={lesson.title}
              stats={heroStats()}
              brandTag={meta.label}
              status={
                role === "TEACHER"
                  ? {
                      caption: t("lessonView.visibilityCaption"),
                      label: hidden ? t("lessonView.statusHidden") : t("lessonView.statusVisible"),
                      tone: hidden ? "slate" : "emerald",
                    }
                  : {
                      caption: t("lessonView.yourProgressCaption"),
                      label: isCompleted ? t("lessonView.completed") : t("lessonView.notCompleted"),
                      tone: isCompleted ? "emerald" : "amber",
                    }
              }
              actions={heroActions}
            />
          </div>

          <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
            {renderBody()}

            {(prev || next) && (
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {prev ? (
                  <Link
                    href={prev.href}
                    className="group rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-xs transition hover:border-brand"
                  >
                    <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-slate-600">
                      <ArrowLeft className="h-3.5 w-3.5" /> {t("lessonView.prevActivity")}
                    </p>
                    <p className="mt-1 truncate text-[15px] font-semibold text-slate-800 group-hover:text-brand">{prev.title}</p>
                  </Link>
                ) : (
                  <span />
                )}
                {next && (
                  <Link
                    href={next.href}
                    className="group rounded-2xl border border-slate-200 bg-white px-5 py-4 text-right shadow-xs transition hover:border-brand"
                  >
                    <p className="flex items-center justify-end gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-slate-600">
                      {t("lessonView.nextActivity")} <ArrowRight className="h-3.5 w-3.5" />
                    </p>
                    <p className="mt-1 truncate text-[15px] font-semibold text-slate-800 group-hover:text-brand">{next.title}</p>
                  </Link>
                )}
              </div>
            )}
          </main>
        </>
      )}

      <DocumentPreview
        isOpen={!!preview}
        resourceId={preview?.id ?? null}
        initialFileName={preview?.fileName}
        initialFileSize={preview?.fileSizeBytes}
        initialMimeType={preview?.mimeType}
        onClose={() => setPreview(null)}
      />
    </CourseShell>
  );
}
