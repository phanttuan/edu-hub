"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type Editor, type NodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import { Color, TextStyle } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import Youtube from "@tiptap/extension-youtube";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Highlighter,
  ImagePlus,
  Indent,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Outdent,
  Palette,
  Paperclip,
  Quote,
  Redo2,
  RemoveFormatting,
  SquareCode,
  Strikethrough,
  Subscript as SubIcon,
  Superscript as SupIcon,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
  Unlink,
  X,
  MonitorPlay as YoutubeIcon,
} from "lucide-react";
import { formatFileSize } from "@/lib/format-number";
import { translate, useI18n } from "@/lib/i18n";
import { isAbortError } from "@/lib/api/http-client";
import { stagePendingImage } from "@/lib/editor/pending-images";
import { useScrollLock } from "@/lib/use-scroll-lock";
import { UploadProgress } from "@/components/ui/UploadProgress";
import ImageLightbox from "@/components/ui/ImageLightbox";
import type { UploadProgressInfo } from "@/lib/upload";

const ImagePreviewContext = createContext<((src: string, alt: string) => void) | null>(null);

/** Khung ảnh trong trình soạn thảo: căn giữa, tỉ lệ cân đối, có nút xem chi tiết và dấu X xóa ảnh */
function EditableImageView({ node, selected, deleteNode }: NodeViewProps) {
  const { t } = useI18n();
  const onPreview = useContext(ImagePreviewContext);
  const src = typeof node.attrs.src === "string" ? node.attrs.src : "";
  const alt = typeof node.attrs.alt === "string" ? node.attrs.alt : "";

  return (
    <NodeViewWrapper as="figure" className="rich-editor-image my-3 flex justify-center">
      <div className="group relative inline-block max-w-full">
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
        <img
          src={src}
          alt={alt}
          title={t("richEditor.previewImage")}
          draggable={false}
          onClick={(e) => {
            e.stopPropagation();
            if (onPreview && src) onPreview(src, alt);
          }}
          className={`!m-0 block w-auto max-w-full cursor-zoom-in rounded-xl border bg-slate-50/60 object-contain shadow-xs transition ${
            selected ? "border-brand ring-2 ring-brand ring-offset-2" : "border-slate-200/90 hover:border-brand/50"
          }`}
        />
        <div
          className={`absolute right-2 top-2 flex items-center gap-1.5 transition-opacity ${
            selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          {onPreview && src && (
            <button
              type="button"
              title={t("richEditor.previewImage")}
              aria-label={t("richEditor.previewImage")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                onPreview(src, alt);
              }}
              className="grid h-7 w-7 cursor-pointer place-items-center rounded-full bg-slate-900/75 text-white shadow-sm backdrop-blur-xs transition hover:bg-slate-900"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
          <button
            type="button"
            title={t("richEditor.deleteImage")}
            aria-label={t("richEditor.deleteImage")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              deleteNode();
            }}
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-full bg-red-600/90 text-white shadow-sm backdrop-blur-xs transition hover:bg-red-600"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      </div>
    </NodeViewWrapper>
  );
}

const EditableImage = Image.extend({
  addNodeView() {
    return ReactNodeViewRenderer(EditableImageView);
  },
});

export interface AttachmentUploadResult {
  url: string;
  fileName: string;
  fileSizeBytes?: number;
  mimeType?: string;
}

export interface RichTextEditorProps {
  /**
   * Tên truy cập của vùng soạn thảo (role=textbox) — thường trùng nhãn của ô. Bắt buộc: vùng contenteditable
   * không nối được với `<label htmlFor>` nên trình đọc màn hình chỉ biết tên ô qua thuộc tính này (NC-C8).
   */
  ariaLabel: string;
  onUploadStateChange?: (uploading: boolean) => void;
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  /**
   * Tải ảnh lên, trả URL công khai. Nhận thêm `onProgress` / `signal` (NC-A8: tải thẳng lên kho lưu trữ) để
   * trình soạn thảo hiện tiến độ và cho phép hủy — nơi gọi chỉ nhận `file` vẫn chạy như cũ.
   */
  onUploadImage?: (
    file: File,
    options?: { onProgress?: (info: UploadProgressInfo) => void; signal?: AbortSignal },
  ) => Promise<string>;
  onUploadAttachment?: (file: File) => Promise<AttachmentUploadResult>;
  minHeight?: number;
  compact?: boolean;
  /** Mặc định `true`: ảnh chèn vào chỉ xem trước bằng blob URL cục bộ và chỉ tải lên kho lưu trữ khi gửi biểu mẫu */
  deferImageUpload?: boolean;
}

const TEXT_COLORS = [
  "#000000", "#434343", "#666666", "#999999", "#dc2626", "#ea580c", "#ca8a04", "#16a34a",
  "#0891b2", "#2563eb", "#7c3aed", "#db2777", "#7f1d1d", "#14532d", "#1e3a8a", "#581c87",
];
const HIGHLIGHT_COLORS = ["#fef08a", "#bbf7d0", "#bfdbfe", "#fbcfe8", "#fed7aa", "#e9d5ff", "#e5e7eb"];

function ToolbarButton({
  onClick,
  active,
  disabled,
  title,
  children,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`grid h-8 min-w-8 place-items-center rounded-md px-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-35 ${
        active ? "bg-brand-soft text-brand-hover hover:bg-brand-soft hover:text-brand-hover" : ""
      }`}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span className="mx-1 h-6 w-px shrink-0 bg-slate-200" />;
}

function Popover({
  trigger,
  children,
  open,
  onOpenChange,
  align = "left",
}: {
  trigger: React.ReactNode;
  children: React.ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  align?: "left" | "right";
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOpenChange(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, onOpenChange]);

  return (
    <div ref={ref} className="relative">
      {trigger}
      {open && (
        <div
          className={`absolute top-full z-30 mt-1 rounded-xl border border-slate-200 bg-white p-3 shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

function ColorGrid({
  colors,
  onPick,
  onClear,
  clearLabel,
}: {
  colors: string[];
  onPick: (c: string) => void;
  onClear: () => void;
  clearLabel: string;
}) {
  return (
    <div className="w-[176px]">
      <div className="grid grid-cols-8 gap-1">
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(c)}
            className="h-5 w-5 rounded border border-slate-200 transition hover:scale-110"
            style={{ backgroundColor: c }}
          />
        ))}
      </div>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClear}
        className="mt-2 w-full rounded-md border border-slate-200 py-1 text-xs text-slate-600 hover:bg-slate-50"
      >
        {clearLabel}
      </button>
    </div>
  );
}

function TableSizePicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const { t } = useI18n();
  const [hover, setHover] = useState({ r: 0, c: 0 });
  return (
    <div className="w-[142px] shrink-0">
      {/* Chỉ xóa vùng tô khi rê chuột ra ngoài; từng ô là nút bấm được bằng bàn phím */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div className="grid grid-cols-8 gap-0.5" onMouseLeave={() => setHover({ r: 0, c: 0 })}>
        {Array.from({ length: 64 }, (_, i) => {
          const r = Math.floor(i / 8) + 1;
          const c = (i % 8) + 1;
          const on = r <= hover.r && c <= hover.c;
          return (
            <button
              key={i}
              type="button"
              aria-label={t("richEditor.insertTableCellAria", { rows: r, cols: c })}
              onMouseEnter={() => setHover({ r, c })}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(r, c)}
              className={`h-4 w-4 rounded-[3px] border ${on ? "border-brand bg-blue-200" : "border-slate-200 bg-white"}`}
            />
          );
        })}
      </div>
      <p className="mt-2 text-center text-xs text-slate-500">
        {hover.r ? `${hover.r} × ${hover.c}` : t("richEditor.pickTableSize")}
      </p>
    </div>
  );
}

function LinkForm({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const { t } = useI18n();
  const existing = editor.getAttributes("link") as { href?: string; target?: string };
  const [url, setUrl] = useState(existing.href ?? "");
  const [newTab, setNewTab] = useState(existing.target ? existing.target === "_blank" : true);

  const apply = () => {
    const href = url.trim();
    if (!href) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
    } else {
      const normalized = /^(https?:|mailto:|tel:)/i.test(href) ? href : `https://${href}`;
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href: normalized, target: newTab ? "_blank" : null })
        .run();
    }
    onDone();
  };

  return (
    <div className="w-72 space-y-2">
      <label className="block text-xs font-semibold text-slate-700">{t("richEditor.linkUrlLabel")}</label>
      <input
        // eslint-disable-next-line jsx-a11y/no-autofocus -- ô đầu tiên của hộp thoại / khung nổi vừa mở: đặt tiêu điểm sẵn là chủ ý
        autoFocus
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            apply();
          }
        }}
        placeholder="https://..."
        className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm outline-none focus:border-brand"
      />
      <label className="flex items-center gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={newTab} onChange={(e) => setNewTab(e.target.checked)} />
        {t("richEditor.openInNewTab")}
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="rounded-md px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100">
          {t("richEditor.cancel")}
        </button>
        <button type="button" onClick={apply} className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-hover">
          {t("richEditor.apply")}
        </button>
      </div>
    </div>
  );
}

function MediaUrlForm({
  label,
  placeholder,
  onSubmit,
  onDone,
}: {
  label: string;
  placeholder: string;
  onSubmit: (url: string) => boolean;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const submit = () => {
    if (onSubmit(url.trim())) onDone();
    else setError(t("richEditor.invalidUrl"));
  };
  return (
    <div className="w-72 space-y-2">
      <label className="block text-xs font-semibold text-slate-700">{label}</label>
      <input
        // eslint-disable-next-line jsx-a11y/no-autofocus -- ô đầu tiên của hộp thoại / khung nổi vừa mở: đặt tiêu điểm sẵn là chủ ý
        autoFocus
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setError("");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm outline-none focus:border-brand"
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex justify-end">
        <button type="button" onClick={submit} className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-hover">
          {t("richEditor.insert")}
        </button>
      </div>
    </div>
  );
}

function readToolbarState(e: Editor) {
  return {
    block: e.isActive("heading", { level: 1 })
      ? "h1"
      : e.isActive("heading", { level: 2 })
        ? "h2"
        : e.isActive("heading", { level: 3 })
          ? "h3"
          : e.isActive("heading", { level: 4 })
            ? "h4"
            : e.isActive("codeBlock")
              ? "code"
              : "p",
    bold: e.isActive("bold"),
    italic: e.isActive("italic"),
    underline: e.isActive("underline"),
    strike: e.isActive("strike"),
    sub: e.isActive("subscript"),
    sup: e.isActive("superscript"),
    code: e.isActive("code"),
    link: e.isActive("link"),
    bullet: e.isActive("bulletList"),
    ordered: e.isActive("orderedList"),
    task: e.isActive("taskList"),
    quote: e.isActive("blockquote"),
    table: e.isActive("table"),
    align: (["left", "center", "right", "justify"] as const).find((a) => e.isActive({ textAlign: a })) ?? "left",
    color: (e.getAttributes("textStyle").color as string | undefined) ?? "",
    canUndo: e.can().undo(),
    canRedo: e.can().redo(),
    canSink: e.can().sinkListItem("listItem") || e.can().sinkListItem("taskItem"),
    canLift: e.can().liftListItem("listItem") || e.can().liftListItem("taskItem"),
    words: e.storage.characterCount.words() as number,
    chars: e.storage.characterCount.characters() as number,
  };
}

export default function RichTextEditor({
  ariaLabel,
  onUploadStateChange,
  value,
  onChange,
  placeholder,
  onUploadImage,
  onUploadAttachment,
  minHeight = 320,
  compact = false,
  deferImageUpload = true,
}: RichTextEditorProps) {
  const { t } = useI18n();
  const effectivePlaceholder = placeholder ?? t("richEditor.placeholder");
  const [fullscreen, setFullscreen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [uploadError, setUploadError] = useState("");
  /** Ảnh đang tải lên (tiến độ + hủy, NC-A8) */
  const [imageProgress, setImageProgress] = useState<{ fileName: string; loaded: number; total: number } | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const imageAbortRef = useRef<AbortController | null>(null);
  const [popover, setPopover] = useState<null | "color" | "highlight" | "link" | "image" | "youtube" | "table">(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef(onUploadImage);
  const uploadAttachmentRef = useRef(onUploadAttachment);
  const uploadStateRef = useRef(onUploadStateChange);
  const activeUploads = useRef(0);
  useEffect(() => { uploadStateRef.current = onUploadStateChange; }, [onUploadStateChange]);
  const beginUpload = () => { if (activeUploads.current++ === 0) uploadStateRef.current?.(true); };
  const endUpload = () => { if (--activeUploads.current === 0) uploadStateRef.current?.(false); };
  const editorRef = useRef<Editor | null>(null);
  useEffect(() => {
    uploadRef.current = onUploadImage;
  }, [onUploadImage]);
  useEffect(() => {
    uploadAttachmentRef.current = onUploadAttachment;
  }, [onUploadAttachment]);

  const blockOptions = [
    { value: "p", label: t("richEditor.blockP") },
    { value: "h1", label: t("richEditor.blockH1") },
    { value: "h2", label: t("richEditor.blockH2") },
    { value: "h3", label: t("richEditor.blockH3") },
    { value: "h4", label: t("richEditor.blockH4") },
    { value: "code", label: t("richEditor.blockCode") },
  ];

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !uploadAttachmentRef.current || !editorRef.current) return;
    e.target.value = "";
    setUploadingAttachment(true);
    beginUpload();
    setUploadError("");
    try {
      const res = await uploadAttachmentRef.current(file);
      const sizeStr = res.fileSizeBytes ? ` (${formatFileSize(res.fileSizeBytes)})` : "";
      const linkHtml = `<p><a href="${res.url}" target="_blank" rel="noopener noreferrer" download="${res.fileName}" class="attachment-link">📎 ${res.fileName}${sizeStr}</a></p>`;
      editorRef.current.chain().focus().insertContent(linkHtml).run();
    } catch (err) {
      setUploadError((err as Error)?.message || translate("richEditor.errUploadAttachment"));
    } finally {
      setUploadingAttachment(false);
      endUpload();
    }
  };

  const insertImageFiles = async (editor: Editor, files: File[], pos?: number) => {
    const upload = uploadRef.current;
    if (!upload) return;
    if (deferImageUpload) {
      setUploadError("");
      try {
        for (const file of files) {
          const src = stagePendingImage(file);
          const chain = editor.chain().focus();
          if (pos !== undefined) chain.insertContentAt(pos, { type: "image", attrs: { src, alt: file.name } }).run();
          else chain.setImage({ src, alt: file.name }).run();
        }
      } catch (err) {
        setUploadError((err as Error)?.message || translate("richEditor.errUploadImage"));
      }
      return;
    }
    const controller = new AbortController();
    imageAbortRef.current = controller;
    setUploading(true);
    beginUpload();
    setUploadError("");
    try {
      for (const file of files) {
        setImageProgress({ fileName: file.name, loaded: 0, total: file.size });
        const src = await upload(file, {
          signal: controller.signal,
          onProgress: (p) => setImageProgress({ fileName: file.name, loaded: p.loaded, total: p.total }),
        });
        const chain = editor.chain().focus();
        if (pos !== undefined) chain.insertContentAt(pos, { type: "image", attrs: { src, alt: file.name } }).run();
        else chain.setImage({ src, alt: file.name }).run();
      }
    } catch (err) {
      setUploadError(
        isAbortError(err)
          ? translate("richEditor.imageUploadCancelled")
          : (err as Error)?.message || translate("richEditor.errUploadImage"),
      );
    } finally {
      if (imageAbortRef.current === controller) imageAbortRef.current = null;
      setImageProgress(null);
      setUploading(false);
      endUpload();
    }
  };

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
      }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      Subscript,
      Superscript,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TaskList,
      TaskItem.configure({ nested: true }),
      EditableImage.configure({ allowBase64: false }),
      TableKit.configure({ table: { resizable: true } }),
      Youtube.configure({ nocookie: true, modestBranding: true, ivLoadPolicy: 3, rel: 0, width: 640, height: 360 }),
      Placeholder.configure({ placeholder: effectivePlaceholder }),
      CharacterCount,
    ],
    content: value,
    editorProps: {
      attributes: { class: "rich-content focus:outline-none", "aria-label": ariaLabel, "aria-multiline": "true" },
      handlePaste: (view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length || !uploadRef.current || !editorRef.current) return false;
        event.preventDefault();
        void insertImageFiles(editorRef.current, files);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const files = Array.from(event.dataTransfer?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length || !uploadRef.current || !editorRef.current) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        void insertImageFiles(editorRef.current, files, pos);
        return true;
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // Nhãn đổi theo ngôn ngữ giao diện → cập nhật thuộc tính của vùng soạn thảo đã tạo
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setOptions({
      editorProps: {
        ...editor.options.editorProps,
        attributes: { class: "rich-content focus:outline-none", "aria-label": ariaLabel, "aria-multiline": "true" },
      },
    });
  }, [editor, ariaLabel]);

  useEffect(() => {
    if (!editor) return;
    const current = editor.isEmpty ? "" : editor.getHTML();
    if (value !== current) editor.commands.setContent(value || "", { emitUpdate: false });
  }, [editor, value]);

  const selectedState = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? readToolbarState(e) : null),
  });
  const state = selectedState ?? (editor ? readToolbarState(editor) : null);

  useScrollLock(fullscreen);
  useEffect(() => {
    if (!fullscreen || lightbox) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFullscreen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [fullscreen, lightbox]);

  if (!editor || !state) {
    return (
      <div className="grid place-items-center rounded-xl border border-slate-300 bg-white" style={{ minHeight }}>
        <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
      </div>
    );
  }

  const chain = () => editor.chain().focus();
  const setBlock = (v: string) => {
    if (v === "p") chain().setParagraph().run();
    else if (v === "code") chain().toggleCodeBlock().run();
    else chain().toggleHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 | 4 }).run();
  };
  const togglePopover = (p: NonNullable<typeof popover>) => setPopover((cur) => (cur === p ? null : p));
  const closePopover = () => setPopover(null);

  return (
    <div
      className={`flex flex-col overflow-hidden border border-slate-300 bg-white focus-within:border-brand focus-within:ring-4 focus-within:ring-brand-soft ${
        fullscreen ? "rich-editor-fullscreen fixed inset-0 z-[100] rounded-none" : compact ? "rich-editor-compact rounded-xl" : "rounded-xl"
      }`}
    >
      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50/95 px-2 py-1.5 backdrop-blur">
        <ToolbarButton title={t("richEditor.undo")} disabled={!state.canUndo} onClick={() => chain().undo().run()}>
          <Undo2 className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton title={t("richEditor.redo")} disabled={!state.canRedo} onClick={() => chain().redo().run()}>
          <Redo2 className="h-4 w-4" />
        </ToolbarButton>
        <Divider />

        <select
          value={state.block}
          onChange={(e) => setBlock(e.target.value)}
          aria-label={t("richEditor.blockAria")}
          className="h-8 rounded-md border border-slate-200 bg-white px-2 text-[13px] text-slate-700 outline-none hover:border-slate-300"
        >
          {blockOptions.filter((o) => !compact || o.value === "p" || o.value === "h3" || o.value === "h4").map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Divider />

        <ToolbarButton title={t("richEditor.bold")} active={state.bold} onClick={() => chain().toggleBold().run()}>
          <Bold className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton title={t("richEditor.italic")} active={state.italic} onClick={() => chain().toggleItalic().run()}>
          <Italic className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton title={t("richEditor.underline")} active={state.underline} onClick={() => chain().toggleUnderline().run()}>
          <UnderlineIcon className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton title={t("richEditor.strike")} active={state.strike} onClick={() => chain().toggleStrike().run()}>
          <Strikethrough className="h-4 w-4" />
        </ToolbarButton>
        {!compact && (
          <>
            <ToolbarButton title={t("richEditor.subscript")} active={state.sub} onClick={() => chain().toggleSubscript().run()}>
              <SubIcon className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton title={t("richEditor.superscript")} active={state.sup} onClick={() => chain().toggleSuperscript().run()}>
              <SupIcon className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton title={t("richEditor.inlineCode")} active={state.code} onClick={() => chain().toggleCode().run()}>
              <Code className="h-4 w-4" />
            </ToolbarButton>
          </>
        )}

        <Popover
          open={popover === "color"}
          onOpenChange={(o) => setPopover(o ? "color" : null)}
          trigger={
            <ToolbarButton title={t("richEditor.textColor")} onClick={() => togglePopover("color")}>
              <span className="flex flex-col items-center">
                <Palette className="h-4 w-4" />
                <span className="mt-0.5 h-0.5 w-4 rounded" style={{ backgroundColor: state.color || "#0f172a" }} />
              </span>
            </ToolbarButton>
          }
        >
          <ColorGrid
            colors={TEXT_COLORS}
            clearLabel={t("richEditor.defaultColor")}
            onPick={(c) => {
              chain().setColor(c).run();
              closePopover();
            }}
            onClear={() => {
              chain().unsetColor().run();
              closePopover();
            }}
          />
        </Popover>
        <Popover
          open={popover === "highlight"}
          onOpenChange={(o) => setPopover(o ? "highlight" : null)}
          trigger={
            <ToolbarButton title={t("richEditor.highlight")} onClick={() => togglePopover("highlight")}>
              <Highlighter className="h-4 w-4" />
            </ToolbarButton>
          }
        >
          <ColorGrid
            colors={HIGHLIGHT_COLORS}
            clearLabel={t("richEditor.clearHighlight")}
            onPick={(c) => {
              chain().toggleHighlight({ color: c }).run();
              closePopover();
            }}
            onClear={() => {
              chain().unsetHighlight().run();
              closePopover();
            }}
          />
        </Popover>
        <Divider />

        <ToolbarButton title={t("richEditor.alignLeft")} active={state.align === "left"} onClick={() => chain().setTextAlign("left").run()}>
          <AlignLeft className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton title={t("richEditor.alignCenter")} active={state.align === "center"} onClick={() => chain().setTextAlign("center").run()}>
          <AlignCenter className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton title={t("richEditor.alignRight")} active={state.align === "right"} onClick={() => chain().setTextAlign("right").run()}>
          <AlignRight className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton title={t("richEditor.alignJustify")} active={state.align === "justify"} onClick={() => chain().setTextAlign("justify").run()}>
          <AlignJustify className="h-4 w-4" />
        </ToolbarButton>
        <Divider />

        <ToolbarButton title={t("richEditor.bulletList")} active={state.bullet} onClick={() => chain().toggleBulletList().run()}>
          <List className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton title={t("richEditor.orderedList")} active={state.ordered} onClick={() => chain().toggleOrderedList().run()}>
          <ListOrdered className="h-4 w-4" />
        </ToolbarButton>
        {!compact && (
          <ToolbarButton title={t("richEditor.taskList")} active={state.task} onClick={() => chain().toggleTaskList().run()}>
            <ListChecks className="h-4 w-4" />
          </ToolbarButton>
        )}
        <ToolbarButton
          title={t("richEditor.outdent")}
          disabled={!state.canLift}
          onClick={() => {
            if (!chain().liftListItem("listItem").run()) chain().liftListItem("taskItem").run();
          }}
        >
          <Outdent className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          title={t("richEditor.indent")}
          disabled={!state.canSink}
          onClick={() => {
            if (!chain().sinkListItem("listItem").run()) chain().sinkListItem("taskItem").run();
          }}
        >
          <Indent className="h-4 w-4" />
        </ToolbarButton>
        <Divider />

        <ToolbarButton title={t("richEditor.blockquote")} active={state.quote} onClick={() => chain().toggleBlockquote().run()}>
          <Quote className="h-4 w-4" />
        </ToolbarButton>
        {!compact && (
          <>
            <ToolbarButton title={t("richEditor.codeBlock")} active={state.block === "code"} onClick={() => chain().toggleCodeBlock().run()}>
              <SquareCode className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton title={t("richEditor.horizontalRule")} onClick={() => chain().setHorizontalRule().run()}>
              <Minus className="h-4 w-4" />
            </ToolbarButton>
          </>
        )}

        <Popover
          open={popover === "link"}
          onOpenChange={(o) => setPopover(o ? "link" : null)}
          align={compact ? "right" : "left"}
          trigger={
            <ToolbarButton title={t("richEditor.insertLink")} active={state.link} onClick={() => togglePopover("link")}>
              <LinkIcon className="h-4 w-4" />
            </ToolbarButton>
          }
        >
          <LinkForm editor={editor} onDone={closePopover} />
        </Popover>
        {state.link && (
          <ToolbarButton title={t("richEditor.unlink")} onClick={() => chain().extendMarkRange("link").unsetLink().run()}>
            <Unlink className="h-4 w-4" />
          </ToolbarButton>
        )}

        {(!compact || Boolean(onUploadImage)) && (
          <Popover
            open={popover === "image"}
            onOpenChange={(o) => setPopover(o ? "image" : null)}
            align={compact ? "right" : "left"}
            trigger={
              <ToolbarButton title={t("richEditor.insertImage")} onClick={() => togglePopover("image")}>
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
              </ToolbarButton>
            }
          >
            <div className="space-y-3">
              {onUploadImage && (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-72 items-center justify-center gap-2 rounded-lg border border-dashed border-brand/40 bg-brand-soft/60 py-3 text-sm font-semibold text-brand-hover hover:bg-brand-soft"
                  >
                    <ImagePlus className="h-4 w-4" /> {t("richEditor.uploadFromComputer")}
                  </button>
                  <p className="text-center text-[11px] text-slate-500">{t("richEditor.imageFormatHint")}</p>
                </>
              )}
              <MediaUrlForm
                label={t("richEditor.orImageUrl")}
                placeholder={t("richEditor.imageUrlPlaceholder")}
                onDone={closePopover}
                onSubmit={(url) => {
                  if (!/^https?:\/\//i.test(url)) return false;
                  chain().setImage({ src: url }).run();
                  return true;
                }}
              />
            </div>
          </Popover>
        )}

        {!compact && (
          <>
            {onUploadAttachment && (
              <>
                <input
                  ref={attachmentInputRef}
                  type="file"
                  hidden
                  onChange={handleAttachmentUpload}
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.7z,.txt,.csv"
                />
                <ToolbarButton
                  title={t("richEditor.attachFile")}
                  disabled={uploadingAttachment}
                  onClick={() => attachmentInputRef.current?.click()}
                >
                  {uploadingAttachment ? (
                    <Loader2 className="h-4 w-4 animate-spin text-brand" />
                  ) : (
                    <Paperclip className="h-4 w-4" />
                  )}
                </ToolbarButton>
              </>
            )}

            <Popover
              open={popover === "youtube"}
              onOpenChange={(o) => setPopover(o ? "youtube" : null)}
              trigger={
                <ToolbarButton title={t("richEditor.embedYoutube")} onClick={() => togglePopover("youtube")}>
                  <YoutubeIcon className="h-4 w-4" />
                </ToolbarButton>
              }
            >
              <MediaUrlForm
                label={t("richEditor.youtubeUrlLabel")}
                placeholder="https://www.youtube.com/watch?v=..."
                onDone={closePopover}
                onSubmit={(url) => chain().setYoutubeVideo({ src: url }).run()}
              />
            </Popover>
            <Popover
              open={popover === "table"}
              onOpenChange={(o) => setPopover(o ? "table" : null)}
              trigger={
                <ToolbarButton title={t("richEditor.insertTable")} active={state.table} onClick={() => togglePopover("table")}>
                  <TableIcon className="h-4 w-4" />
                </ToolbarButton>
              }
            >
              <TableSizePicker
                onPick={(rows, cols) => {
                  chain().insertTable({ rows, cols, withHeaderRow: true }).run();
                  closePopover();
                }}
              />
            </Popover>
          </>
        )}
        <Divider />

        <ToolbarButton title={t("richEditor.clearFormatting")} onClick={() => chain().unsetAllMarks().clearNodes().run()}>
          <RemoveFormatting className="h-4 w-4" />
        </ToolbarButton>
        {(!compact || Boolean(onUploadImage)) && (
          <ToolbarButton title={fullscreen ? t("richEditor.exitFullscreen") : t("richEditor.fullscreen")} onClick={() => setFullscreen((f) => !f)}>
            {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </ToolbarButton>
        )}
      </div>

      {state.table && (
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-brand-soft/60 px-2 py-1 text-[12px]">
          <span className="mr-1 font-semibold text-brand-hover">{t("richEditor.tableLabel")}</span>
          {[
            [t("richEditor.addRowBefore"), () => chain().addRowBefore().run()],
            [t("richEditor.addRowAfter"), () => chain().addRowAfter().run()],
            [t("richEditor.deleteRow"), () => chain().deleteRow().run()],
            [t("richEditor.addColBefore"), () => chain().addColumnBefore().run()],
            [t("richEditor.addColAfter"), () => chain().addColumnAfter().run()],
            [t("richEditor.deleteCol"), () => chain().deleteColumn().run()],
            [t("richEditor.mergeOrSplit"), () => chain().mergeOrSplit().run()],
            [t("richEditor.toggleHeaderRow"), () => chain().toggleHeaderRow().run()],
          ].map(([label, fn]) => (
            <button
              key={label as string}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={fn as () => void}
              className="rounded-md bg-white px-2 py-1 text-slate-700 shadow-2xs ring-1 ring-slate-200 hover:bg-slate-50"
            >
              {label as string}
            </button>
          ))}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => chain().deleteTable().run()}
            className="rounded-md bg-white px-2 py-1 text-red-600 shadow-2xs ring-1 ring-red-200 hover:bg-red-50"
          >
            {t("richEditor.deleteTable")}
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          closePopover();
          if (files.length) void insertImageFiles(editor, files);
        }}
      />

      {/* Bấm vào khoảng trống quanh nội dung để đặt con trỏ — vùng soạn thảo bên trong tự nhận tiêu điểm bằng bàn phím */}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div
        className={`flex-1 cursor-text overflow-y-auto px-5 py-4 ${fullscreen ? "mx-auto w-full max-w-4xl" : ""}`}
        style={fullscreen ? undefined : { minHeight }}
        onClick={() => editor.commands.focus()}
      >
        <ImagePreviewContext.Provider value={(src, alt) => setLightbox({ src, alt })}>
          <EditorContent editor={editor} />
        </ImagePreviewContext.Provider>
      </div>

      <ImageLightbox
        src={lightbox?.src ?? null}
        alt={lightbox?.alt}
        closeLabel={t("richEditor.closeImagePreview")}
        onClose={() => setLightbox(null)}
      />

      {imageProgress && (
        <UploadProgress
          className="mx-3 mb-2"
          fileName={imageProgress.fileName}
          loaded={imageProgress.loaded}
          total={imageProgress.total}
          onCancel={() => imageAbortRef.current?.abort()}
        />
      )}

      <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-3 py-1 text-[11.5px] text-slate-500">
        <span className="text-red-600">{uploadError}</span>
        <span>
          {t("richEditor.wordCharCount", { words: state.words, chars: state.chars })}
        </span>
      </div>
    </div>
  );
}
