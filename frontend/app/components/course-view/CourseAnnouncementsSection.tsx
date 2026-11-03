"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Megaphone, Pencil, Plus, Trash2 } from "lucide-react";
import Modal from "@/app/teacher/components/Modal";
import RichContent from "@/components/content/RichContent";
import RichTextEditor from "@/components/editor/RichTextEditor";
import KebabMenu from "@/components/ui/KebabMenu";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import {
  cancelCourseAnnouncement,
  createCourseAnnouncement,
  fetchCourseAnnouncements,
  updateCourseAnnouncement,
} from "@/lib/api/announcement-api";
import { formatDateTime } from "@/lib/assignment-utils";
import type { AnnouncementDto } from "@/lib/types/announcement";
import { uploadContentImage } from "@/lib/api/learning-content-api";

const PAGE_SIZE = 3;

export default function CourseAnnouncementsSection({
  courseId,
  currentUserId,
  canManage,
  searchQuery,
}: {
  courseId: string;
  currentUserId?: string;
  canManage: boolean;
  searchQuery: string;
}) {
  const confirm = useConfirm();
  const [announcements, setAnnouncements] = useState<AnnouncementDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [modal, setModal] = useState<{ announcement?: AnnouncementDto } | null>(
    null,
  );
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [imageUploads, setImageUploads] = useState(0);
  const [expanded, setExpanded] = useState({ query: "", count: PAGE_SIZE });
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
    let active = true;
    fetchCourseAnnouncements(courseId)
      .then((items) => {
        if (active) {
          setAnnouncements(items);
          setLoadError("");
        }
      })
      .catch((err) => {
        if (active)
          setLoadError(
            err instanceof Error ? err.message : "Không thể tải thông báo.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId, reload]);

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
        ? await updateCourseAnnouncement(
            courseId,
            modal.announcement.id,
            payload,
          )
        : await createCourseAnnouncement(courseId, payload);
      setAnnouncements((items) =>
        modal?.announcement
          ? items.map((item) => (item.id === saved.id ? saved : item))
          : [saved, ...items],
      );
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
        message: `Thông báo “${announcement.title}” sẽ không còn hiển thị cho sinh viên.`,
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
      setAnnouncements((items) =>
        items.filter((item) => item.id !== announcement.id),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể hủy thông báo.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const query = searchQuery.trim().toLocaleLowerCase("vi");
  const visible = announcements.filter(
    (item) =>
      !query ||
      `${item.title} ${new DOMParser().parseFromString(item.content, "text/html").body.textContent ?? ""}`
        .toLocaleLowerCase("vi")
        .includes(query),
  );
  const visibleCount = expanded.query === query ? expanded.count : PAGE_SIZE;

  return (
    <section
      aria-label="Thông báo chung"
      className="mb-5 rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
        <h2 className="flex items-center gap-2 font-bold text-slate-900">
          <Megaphone className="h-5 w-5 text-[#0f6cbf]" />
          Thông báo chung
        </h2>
        {canManage && (
          <button
            type="button"
            disabled={busy}
            onClick={() => openEditor()}
            className="flex items-center gap-1.5 rounded-lg bg-[#0f6cbf] px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Đăng thông báo
          </button>
        )}
      </div>
      {loadError ? (
        <div role="alert" className="p-4 text-sm text-red-600">
          {loadError}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => {
              setLoading(true);
              setReload((value) => value + 1);
            }}
          >
            Thử lại
          </button>
        </div>
      ) : loading ? (
        <p role="status" className="p-4 text-sm text-slate-500">
          Đang tải thông báo...
        </p>
      ) : !visible.length ? (
        <p className="p-4 text-sm text-slate-500">
          {query
            ? "Không tìm thấy thông báo phù hợp."
            : "Chưa có thông báo chung."}
        </p>
      ) : (
        <div className="divide-y divide-slate-100">
          {visible.slice(0, visibleCount).map((item) => (
            <article key={item.id} className="p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <h3 className="break-words font-semibold text-slate-900">
                  {item.title}
                </h3>
                {canManage && currentUserId === item.authorId && !busy && (
                  <KebabMenu
                    label={`Thao tác với ${item.title}`}
                    items={[
                      {
                        label: "Chỉnh sửa",
                        icon: Pencil,
                        onClick: () => openEditor(item),
                      },
                      {
                        label: "Hủy thông báo",
                        icon: Trash2,
                        tone: "danger",
                        onClick: () => void cancel(item),
                      },
                    ]}
                  />
                )}
              </div>
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                {item.author.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.author.avatarUrl}
                    alt=""
                    className="h-7 w-7 rounded-full object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="grid h-7 w-7 place-items-center rounded-full bg-blue-100 font-semibold text-blue-700"
                  >
                    {item.author.fullName.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <span>
                  {item.author.fullName} ·{" "}
                  <time dateTime={item.createdAt}>
                    {formatDateTime(item.createdAt)}
                  </time>
                  {new Date(item.updatedAt) > new Date(item.createdAt) && (
                    <span>
                      {" "}
                      (đã chỉnh sửa · {formatDateTime(item.updatedAt)})
                    </span>
                  )}
                </span>
              </div>
              <RichContent
                html={item.content}
                className="mt-3 overflow-x-auto text-sm"
              />
            </article>
          ))}
          {visible.length > visibleCount && (
            <div className="p-3 text-center">
              <button
                type="button"
                onClick={() => setExpanded({ query, count: visibleCount + PAGE_SIZE })}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-[#0f6cbf] hover:bg-blue-50"
              >
                Xem thêm ({visible.length - visibleCount} thông báo)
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
            title={
              modal.announcement ? "Chỉnh sửa thông báo" : "Đăng thông báo"
            }
            widthClass="max-w-3xl"
          >
            <form
              onSubmit={save}
              className="max-h-[75vh] space-y-4 overflow-y-auto text-slate-900"
            >
              <fieldset disabled={busy} className="space-y-4">
                <div>
                  <label
                    htmlFor="announcement-title"
                    className="mb-1.5 block text-sm font-semibold text-slate-800"
                  >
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
                  <p
                    id="announcement-content-label"
                    className="mb-1.5 text-sm font-semibold text-slate-800"
                  >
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
                  className="rounded-lg bg-[#0f6cbf] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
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
