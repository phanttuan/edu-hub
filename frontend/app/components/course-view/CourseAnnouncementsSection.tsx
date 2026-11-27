"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { Loader2, Megaphone, Pencil, Plus, Trash2 } from "lucide-react";
import Modal from "@/app/teacher/components/Modal";
import RichContent from "@/components/content/RichContent";
import RichTextEditor from "@/components/editor/RichTextEditor";
import KebabMenu from "@/components/ui/KebabMenu";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import {
  cancelCourseAnnouncement,
  createCourseAnnouncement,
  fetchCourseAnnouncement,
  fetchCourseAnnouncements,
  updateCourseAnnouncement,
} from "@/lib/api/announcement-api";
import { formatDateTime } from "@/lib/assignment-utils";
import type { AnnouncementDto } from "@/lib/types/announcement";
import { uploadContentImage } from "@/lib/api/learning-content-api";

/** Số bài mỗi lần tải (CS-37: phân trang phía máy chủ, không kéo cả bảng tin về rồi cắt ở giao diện) */
const PAGE_SIZE = 3;
const SEARCH_DEBOUNCE_MS = 300;

export default function CourseAnnouncementsSection({
  courseId,
  canManage,
  searchQuery,
}: {
  courseId: string;
  /** Giữ để tương thích: CS-36 — giáo viên phụ trách sửa / hủy được mọi bài, không phụ thuộc người đăng */
  currentUserId?: string;
  canManage: boolean;
  searchQuery: string;
}) {
  const confirm = useConfirm();
  const searchParams = useSearchParams();
  /** ?announcement=<id>: mở từ thông báo → hiện và làm nổi bật đúng bài đăng */
  const focusId = searchParams?.get("announcement") ?? null;

  const [announcements, setAnnouncements] = useState<AnnouncementDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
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

  // Tìm kiếm chạy ở máy chủ (phân trang nên giao diện không còn đủ dữ liệu để tự lọc)
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchQuery.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Trang đầu: tải lại khi đổi khóa học / từ khóa / bấm thử lại
  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => {
        if (active) setLoading(true);
        return fetchCourseAnnouncements(courseId, { limit: PAGE_SIZE, q: query });
      })
      .then((page) => {
        if (!active) return;
        setAnnouncements(page.items);
        setNextCursor(page.nextCursor);
        setTotal(page.total);
        setLoadError("");
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof Error ? err.message : "Không thể tải thông báo.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId, query, reload]);

  // Bài được liên kết từ thông báo: tải riêng (có thể nằm ở trang sau) rồi cuộn tới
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
        setFocusMissing(err instanceof Error ? err.message : "Thông báo không còn tồn tại.");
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

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchCourseAnnouncements(courseId, { before: nextCursor, limit: PAGE_SIZE, q: query });
      setAnnouncements((items) => [...items, ...page.items.filter((p) => !items.some((i) => i.id === p.id))]);
      setNextCursor(page.nextCursor);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải thêm thông báo.");
    } finally {
      setLoadingMore(false);
    }
  }, [courseId, nextCursor, loadingMore, query]);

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
      setError("Vui lòng nhập tiêu đề.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const payload = { title: title.trim(), content };
      const saved = modal?.announcement
        ? await updateCourseAnnouncement(courseId, modal.announcement.id, payload)
        : await createCourseAnnouncement(courseId, payload);
      if (modal?.announcement) {
        setAnnouncements((items) => items.map((item) => (item.id === saved.id ? saved : item)));
        setFocused((f) => (f?.id === saved.id ? saved : f));
      } else {
        setAnnouncements((items) => [saved, ...items]);
        setTotal((n) => n + 1);
      }
      setModal(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể lưu thông báo.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function cancel(announcement: AnnouncementDto) {
    if (pending.current || !canManage) return;
    if (
      !(await confirm({
        title: "Hủy thông báo?",
        message: `Thông báo “${announcement.title}” sẽ không còn hiển thị cho học viên.`,
        confirmText: "Hủy thông báo",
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
      setAnnouncements((items) => items.filter((item) => item.id !== announcement.id));
      setFocused((f) => (f?.id === announcement.id ? null : f));
      setTotal((n) => Math.max(0, n - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể hủy thông báo.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  // Bài được liên kết luôn đứng đầu (kể cả khi thuộc trang sau), không lặp lại trong danh sách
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
          {/* CS-36: giáo viên phụ trách khóa học sửa / hủy được mọi thông báo lớp */}
          {canManage && !busy && (
            <KebabMenu
              label={`Thao tác với ${item.title}`}
              items={[
                { label: "Chỉnh sửa", icon: Pencil, onClick: () => openEditor(item) },
                { label: "Hủy thông báo", icon: Trash2, tone: "danger", onClick: () => void cancel(item) },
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
            {item.author.fullName} · <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
            {new Date(item.updatedAt) > new Date(item.createdAt) && (
              <span> (đã chỉnh sửa · {formatDateTime(item.updatedAt)})</span>
            )}
          </span>
        </div>
        <RichContent html={item.content} className="mt-3 overflow-x-auto text-sm" />
      </article>
    );
  };

  return (
    <section aria-label="Thông báo chung" className="mb-5 rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
        <h2 className="flex items-center gap-2 font-bold text-slate-900">
          <Megaphone className="h-5 w-5 text-brand" />
          Thông báo chung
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
            Đăng thông báo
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
          <button type="button" className="underline" onClick={() => setReload((value) => value + 1)}>
            Thử lại
          </button>
        </div>
      ) : loading && !visible.length ? (
        <p role="status" className="p-4 text-sm text-slate-500">
          Đang tải thông báo...
        </p>
      ) : !visible.length ? (
        <p className="p-4 text-sm text-slate-500">{query ? "Không tìm thấy thông báo phù hợp." : "Chưa có thông báo chung."}</p>
      ) : (
        <div className={`divide-y divide-slate-100 ${loading ? "opacity-60" : ""}`}>
          {visible.map(renderItem)}
          {nextCursor && (
            <div className="p-3 text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-brand hover:bg-blue-50 disabled:opacity-60"
              >
                {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                Xem thêm{remaining > 0 ? ` (${remaining} thông báo)` : ""}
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
      {modal &&
        createPortal(
          <Modal
            open
            onClose={() => {
              if (!pending.current && !uploading.current) setModal(null);
            }}
            title={modal.announcement ? "Chỉnh sửa thông báo" : "Đăng thông báo"}
            widthClass="max-w-3xl"
          >
            <form onSubmit={save} className="max-h-[75vh] space-y-4 overflow-y-auto text-slate-900">
              <fieldset disabled={busy} className="space-y-4">
                <div>
                  <label htmlFor="announcement-title" className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Tiêu đề *
                  </label>
                  <input
                    id="announcement-title"
                    autoFocus
                    required
                    maxLength={255}
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div role="group" aria-labelledby="announcement-content-label">
                  <p id="announcement-content-label" className="mb-1.5 text-sm font-semibold text-slate-800">
                    Nội dung *
                  </p>
                  <RichTextEditor value={content} onChange={setContent} onUploadImage={uploadImage} />
                </div>
              </fieldset>
              {error && (
                <p role="alert" className="text-sm text-red-600">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busy || imageUploads > 0}
                  onClick={() => setModal(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={busy || imageUploads > 0 || !canManage}
                  className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {imageUploads > 0
                    ? "Đang tải ảnh..."
                    : busy
                      ? "Đang lưu..."
                      : modal.announcement
                        ? "Lưu thay đổi"
                        : "Đăng thông báo"}
                </button>
              </div>
            </form>
          </Modal>,
          document.body,
        )}
    </section>
  );
}
