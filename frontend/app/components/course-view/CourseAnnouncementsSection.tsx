"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { Loader2, Megaphone, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import RichContent from "@/components/content/RichContent";
import RichTextEditor from "@/components/editor/LazyRichTextEditor";
import KebabMenu from "@/components/ui/KebabMenu";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import {
  cancelCourseAnnouncement,
  createCourseAnnouncement,
  fetchCourseAnnouncement,
  fetchCourseAnnouncements,
  updateCourseAnnouncement,
} from "@/lib/api/announcement-api";
import { formatDateAndTime } from "@/lib/format-date";
import { queryKeys } from "@/lib/query/keys";
import type { AnnouncementDto, AnnouncementPage } from "@/lib/types/announcement";
import { uploadContentImage } from "@/lib/api/learning-content-api";
import { resolvePendingImages } from "@/lib/editor/pending-images";
import { translate, useI18n } from "@/lib/i18n";

const PAGE_SIZE = 3;
const SEARCH_DEBOUNCE_MS = 300;

export default function CourseAnnouncementsSection({
  courseId,
  canManage,
  searchQuery,
}: {
  courseId: string;
  currentUserId?: string;
  canManage: boolean;
  searchQuery: string;
}) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const searchParams = useSearchParams();
  const focusId = searchParams?.get("announcement") ?? null;

  const queryClient = useQueryClient();
  const [query, setQuery] = useState(searchQuery.trim());
  const [focused, setFocused] = useState<AnnouncementDto | null>(null);
  const [focusMissing, setFocusMissing] = useState("");
  const [modal, setModal] = useState<{ announcement?: AnnouncementDto } | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [imageUploads, setImageUploads] = useState(0);
  const pending = useRef(false);
  const uploading = useRef(0);

  async function uploadImage(file: File) {
    uploading.current += 1;
    setImageUploads(uploading.current);
    try {
      return await uploadContentImage(courseId, file);
    } finally {
      uploading.current -= 1;
      setImageUploads(uploading.current);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchQuery.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // NC-C4: bảng tin qua TanStack Query, "Xem thêm" bằng con trỏ `before` = `meta.nextCursor` (NC-A2)
  const listKey = queryKeys.notification.announcements(courseId, { q: query, limit: PAGE_SIZE });
  const list = useInfiniteQuery({
    queryKey: listKey,
    queryFn: ({ pageParam, signal }) =>
      fetchCourseAnnouncements(courseId, { before: pageParam, limit: PAGE_SIZE, q: query }, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.meta.nextCursor,
    placeholderData: (prev) => prev,
  });
  const announcements = useMemo(() => {
    const seen = new Set<string>();
    return (list.data?.pages.flatMap((p) => p.items) ?? []).filter((a) => !seen.has(a.id) && !!seen.add(a.id));
  }, [list.data]);
  const total = list.data?.pages[0]?.meta.total ?? 0;
  const loading = list.isFetching && !list.isFetchingNextPage;
  const loadingMore = list.isFetchingNextPage;
  const loadError =
    list.isError && !list.data
      ? list.error instanceof Error
        ? list.error.message
        : translate("announcements.loadFailed")
      : "";

  /** Sửa ngay các trang đã tải (bảng tin hiện tại), rồi tải lại toàn bộ bảng tin của khóa để tổng / thứ tự khớp máy chủ */
  const patchLists = (fn: (items: AnnouncementDto[], pageIndex: number) => AnnouncementDto[]) => {
    queryClient.setQueryData<InfiniteData<AnnouncementPage, string | null>>(listKey, (data) =>
      data ? { ...data, pages: data.pages.map((p, i) => ({ ...p, items: fn(p.items, i) })) } : data,
    );
    void queryClient.invalidateQueries({ queryKey: queryKeys.notification.announcements(courseId) });
  };

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => {
        if (!active) return null;
        setFocusMissing("");
        if (!focusId) {
          setFocused(null);
          return null;
        }
        return fetchCourseAnnouncement(courseId, focusId);
      })
      .then((item) => {
        if (active && item) setFocused(item);
      })
      .catch((err) => {
        if (!active) return;
        setFocused(null);
        setFocusMissing(err instanceof Error ? err.message : translate("announcements.notFound"));
      });
    return () => {
      active = false;
    };
  }, [courseId, focusId]);

  useEffect(() => {
    if (!focused) return;
    const frame = window.requestAnimationFrame(() =>
      document.getElementById(`announcement-${focused.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [focused]);

  const loadMore = async () => {
    if (!list.hasNextPage || loadingMore) return;
    const res = await list.fetchNextPage();
    if (res.isFetchNextPageError) {
      setError(res.error instanceof Error ? res.error.message : translate("announcements.loadMoreFailed"));
    }
  };

  function openEditor(announcement?: AnnouncementDto) {
    setTitle(announcement?.title ?? "");
    setContent(announcement?.content ?? "");
    setError("");
    setModal({ announcement });
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || pending.current || uploading.current) return;
    if (!title.trim()) {
      setError(t("announcements.errTitleRequired"));
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const resolvedContent = await resolvePendingImages(content, (file) => uploadContentImage(courseId, file));
      const payload = { title: title.trim(), content: resolvedContent };
      const saved = modal?.announcement
        ? await updateCourseAnnouncement(courseId, modal.announcement.id, payload)
        : await createCourseAnnouncement(courseId, payload);
      if (modal?.announcement) {
        patchLists((items) => items.map((item) => (item.id === saved.id ? saved : item)));
        setFocused((f) => (f?.id === saved.id ? saved : f));
      } else {
        patchLists((items, i) => (i === 0 ? [saved, ...items] : items));
      }
      setModal(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("announcements.saveFailed"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function cancel(announcement: AnnouncementDto) {
    if (pending.current || !canManage) return;
    if (
      !(await confirm({
        title: t("announcements.cancelTitle"),
        message: t("announcements.cancelMessage", { title: announcement.title }),
        confirmText: t("announcements.cancelConfirm"),
        tone: "danger",
      }))
    )
      return;
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await cancelCourseAnnouncement(courseId, announcement.id);
      patchLists((items) => items.filter((item) => item.id !== announcement.id));
      setFocused((f) => (f?.id === announcement.id ? null : f));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("announcements.cancelFailed"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const visible = focused ? [focused, ...announcements.filter((a) => a.id !== focused.id)] : announcements;
  const remaining = Math.max(0, total - announcements.length);

  const renderItem = (item: AnnouncementDto) => {
    const highlighted = focused?.id === item.id;
    return (
      <article
        key={item.id}
        id={`announcement-${item.id}`}
        className={`scroll-mt-24 p-4 sm:p-5 ${highlighted ? "bg-blue-50/60 ring-2 ring-inset ring-brand/40" : ""}`}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="break-words font-semibold text-slate-900">{item.title}</h3>
          {canManage && !busy && (
            <KebabMenu
              label={t("announcements.actionsFor", { title: item.title })}
              items={[
                { label: t("announcements.edit"), icon: Pencil, onClick: () => openEditor(item) },
                { label: t("announcements.cancelBtn"), icon: Trash2, tone: "danger", onClick: () => void cancel(item) },
              ]}
            />
          )}
        </div>
        <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
          {item.author.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.author.avatarUrl} alt="" className="h-7 w-7 rounded-full object-cover" />
          ) : (
            <span
              aria-hidden="true"
              className="grid h-7 w-7 place-items-center rounded-full bg-blue-100 font-semibold text-blue-700"
            >
              {item.author.fullName.slice(0, 2).toUpperCase()}
            </span>
          )}
          <span>
            {item.author.fullName} · <time dateTime={item.createdAt}>{formatDateAndTime(item.createdAt)}</time>
            {new Date(item.updatedAt) > new Date(item.createdAt) && (
              <span>{t("announcements.editedSuffix", { time: formatDateAndTime(item.updatedAt) })}</span>
            )}
          </span>
        </div>
        <RichContent html={item.content} className="mt-3 overflow-x-auto text-sm" />
      </article>
    );
  };

  return (
    <section aria-label={t("announcements.sectionHeading")} className="mb-5 rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
        <h2 className="flex items-center gap-2 font-bold text-slate-900">
          <Megaphone className="h-5 w-5 text-brand" />
          {t("announcements.sectionHeading")}
          {total > 0 && <span className="text-xs font-medium text-slate-600">({total})</span>}
        </h2>
        {canManage && (
          <button
            type="button"
            disabled={busy}
            onClick={() => openEditor()}
            className="flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {t("announcements.postBtn")}
          </button>
        )}
      </div>
      {focusMissing && (
        <p role="status" className="border-b border-slate-100 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          {focusMissing}
        </p>
      )}
      {loadError ? (
        <div role="alert" className="p-4 text-sm text-red-600">
          {loadError}{" "}
          <button type="button" className="underline" onClick={() => void list.refetch()}>
            {t("announcements.retry")}
          </button>
        </div>
      ) : loading && !visible.length ? (
        <p role="status" className="p-4 text-sm text-slate-500">
          {t("announcements.loading")}
        </p>
      ) : !visible.length ? (
        <p className="p-4 text-sm text-slate-500">{query ? t("announcements.emptySearch") : t("announcements.emptyInitial")}</p>
      ) : (
        <div className={`divide-y divide-slate-100 ${loading ? "opacity-60" : ""}`}>
          {visible.map(renderItem)}
          {list.hasNextPage && (
            <div className="p-3 text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-brand hover:bg-blue-50 disabled:opacity-60"
              >
                {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                {remaining > 0 ? t("announcements.loadMoreCount", { count: remaining }) : t("announcements.loadMore")}
              </button>
            </div>
          )}
        </div>
      )}
      {error && !modal && (
        <p role="alert" className="p-4 text-sm text-red-600">
          {error}
        </p>
      )}
      {modal && (
        <Dialog
          open
          size="lg"
          dismissible={!busy && imageUploads === 0}
          onClose={() => {
            if (!pending.current && !uploading.current) setModal(null);
          }}
          title={modal.announcement ? t("announcements.editModalTitle") : t("announcements.postModalTitle")}
          footer={
            <>
              <Button variant="secondary" disabled={busy || imageUploads > 0} onClick={() => setModal(null)}>
                {t("announcements.close")}
              </Button>
              <Button type="submit" form="announcement-form" loading={busy} disabled={busy || imageUploads > 0 || !canManage}>
                {imageUploads > 0
                  ? t("announcements.uploadingImages")
                  : busy
                    ? t("announcements.saving")
                    : modal.announcement
                      ? t("announcements.saveChanges")
                      : t("announcements.postBtn")}
              </Button>
            </>
          }
        >
          <form id="announcement-form" onSubmit={save} className="space-y-4 text-slate-900">
            <fieldset disabled={busy} className="space-y-4">
              <div>
                <label htmlFor="announcement-title" className="mb-1.5 block text-sm font-semibold text-slate-800">
                  {t("announcements.titleLabel")}
                </label>
                <input
                  id="announcement-title"
                  data-autofocus
                  required
                  maxLength={255}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className="w-full rounded-control border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div role="group" aria-labelledby="announcement-content-label">
                <p id="announcement-content-label" className="mb-1.5 text-sm font-semibold text-slate-800">
                  {t("announcements.contentLabel")}
                </p>
                <RichTextEditor ariaLabel={t("announcements.contentLabel")} value={content} onChange={setContent} onUploadImage={uploadImage} />
              </div>
            </fieldset>
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
          </form>
        </Dialog>
      )}
    </section>
  );
}
