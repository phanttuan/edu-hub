"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlignLeft,
  Bold,
  Calendar,
  CheckCircle2,
  Clock,
  Eraser,
  Globe,
  GripHorizontal,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Lock,
  MapPin,
  Strikethrough,
  Tag,
  Underline,
  X,
} from "lucide-react";
import type {
  CalendarCourseRef,
  CalendarEventDto,
  CalendarEventScope,
  CalendarItemType,
  DurationMode,
} from "@/lib/types/calendar";
import { createCalendarEvent } from "@/lib/api/calendar-api";
import { pad, toKey } from "./calendar-helpers";

export interface PopoverAnchor {
  x: number;
  y: number;
  width?: number;
  height?: number;
}

interface QuickAddPopoverProps {
  isOpen: boolean;
  anchor: PopoverAnchor | null;
  onClose: () => void;
  role: "TEACHER" | "STUDENT";
  courses: CalendarCourseRef[];
  initialStart: Date;
  initialEnd: Date;
  onCreated: (event: CalendarEventDto) => void;
}

export default function QuickAddPopover({
  isOpen,
  anchor,
  onClose,
  role,
  courses,
  initialStart,
  initialEnd,
  onCreated,
}: QuickAddPopoverProps) {
  // Core fields
  const [itemType, setItemType] = useState<CalendarItemType>("EVENT");
  const [scope, setScope] = useState<CalendarEventScope>("COURSE");
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [descriptionHtml, setDescriptionHtml] = useState("");
  const [courseId, setCourseId] = useState("");
  const [tagCourseId, setTagCourseId] = useState("");

  // Moodle-style Date & Duration Fields
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [durationMode, setDurationMode] = useState<DurationMode>("UNTIL");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(60);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Drag state for moving popover
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ startX: number; startY: number; initX: number; initY: number } | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);

  // Initialize fields whenever popover opens
  useEffect(() => {
    if (!isOpen) return;
    setTitle("");
    setLocation("");
    setDescriptionHtml("");
    if (editorRef.current) {
      editorRef.current.innerHTML = "";
    }
    setError(null);
    setDragOffset({ x: 0, y: 0 });
    setItemType("EVENT");
    setScope(role === "TEACHER" ? "COURSE" : "PERSONAL");
    setCourseId(courses[0]?.id || "");
    setTagCourseId("");

    const sH = pad(initialStart.getHours());
    const sM = pad(initialStart.getMinutes());
    const eH = pad(initialEnd.getHours());
    const eM = pad(initialEnd.getMinutes());
    setStartDate(toKey(initialStart));
    setStartTime(`${sH}:${sM}`);
    setEndDate(toKey(initialEnd));
    setEndTime(`${eH}:${eM}`);

    const isNoDuration = initialStart.getTime() === initialEnd.getTime();
    setDurationMode(isNoDuration ? "WITHOUT_DURATION" : "UNTIL");
    setDurationMinutes(60);
  }, [isOpen, anchor, role, courses, initialStart, initialEnd]);

  // Lock scope to PERSONAL for Student or when in TASK tab
  useEffect(() => {
    if (role === "STUDENT" || itemType === "TASK") {
      setScope("PERSONAL");
    }
  }, [role, itemType]);

  // Escape key and click-outside handling
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    const timer = setTimeout(() => {
      window.addEventListener("mousedown", handleClickOutside);
    }, 80);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handleClickOutside);
      clearTimeout(timer);
    };
  }, [isOpen, onClose]);

  // Pointer drag listeners for popover header
  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    setIsDragging(true);
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initX: dragOffset.x,
      initY: dragOffset.y,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.startX;
    const dy = e.clientY - dragStartRef.current.startY;
    setDragOffset({
      x: dragStartRef.current.initX + dx,
      y: dragStartRef.current.initY + dy,
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    dragStartRef.current = null;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  // Active formats state for WYSIWYG toolbar
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
    strikeThrough: false,
    insertUnorderedList: false,
    insertOrderedList: false,
  });

  const checkActiveFormats = useCallback(() => {
    if (typeof document === "undefined") return;
    try {
      setActiveFormats({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        strikeThrough: document.queryCommandState("strikeThrough"),
        insertUnorderedList: document.queryCommandState("insertUnorderedList"),
        insertOrderedList: document.queryCommandState("insertOrderedList"),
      });
    } catch {
      // ignore
    }
  }, []);

  // WYSIWYG command execution with direct visual feedback
  const execCmd = (cmd: string, val: string | undefined = undefined) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    if (cmd === "createLink") {
      const url = prompt("Nhập đường dẫn liên kết (URL):", "https://");
      if (url) {
        document.execCommand(cmd, false, url);
      }
    } else {
      document.execCommand(cmd, false, val);
    }
    setDescriptionHtml(editorRef.current.innerHTML);
    setTimeout(checkActiveFormats, 10);
  };

  // Sync toolbar active states when cursor moves or selection changes
  useEffect(() => {
    if (!isOpen) return;
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || !editorRef.current) return;
      if (editorRef.current.contains(sel.anchorNode)) {
        checkActiveFormats();
      }
    };
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
    };
  }, [isOpen, checkActiveFormats]);

  if (!isOpen || !anchor) return null;

  // Viewport-aware positioning with SMART FLIP to keep card in view
  const viewportW = typeof window !== "undefined" ? window.innerWidth : 1200;
  const viewportH = typeof window !== "undefined" ? window.innerHeight : 800;
  const popoverWidth = Math.min(460, viewportW - 32);
  const estimatedCardHeight = Math.min(540, viewportH - 40);

  // If clicked column is past 45% of viewport width, place on the LEFT of the column
  const slotCenterX = anchor.x + (anchor.width || 0) / 2;
  let leftPos: number;
  if (slotCenterX > viewportW * 0.45) {
    leftPos = anchor.x - popoverWidth - 12;
  } else {
    leftPos = anchor.x + (anchor.width || 0) + 12;
  }

  // Center vertically on clicked slot
  const slotCenterY = anchor.y + (anchor.height || 40) / 2;
  let topPos = slotCenterY - estimatedCardHeight / 2;

  // Apply user pointer drag offset
  leftPos += dragOffset.x;
  topPos += dragOffset.y;

  // STRICT VIEWPORT CLAMP: Popover must stay completely on screen!
  leftPos = Math.max(16, Math.min(viewportW - popoverWidth - 16, leftPos));
  topPos = Math.max(16, Math.min(viewportH - estimatedCardHeight - 20, topPos));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Vui lòng nhập tiêu đề");
      return;
    }
    if (scope === "COURSE" && !courseId) {
      setError("Vui lòng chọn khóa học");
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const startIso = new Date(`${startDate}T${startTime}:00`).toISOString();
      let endIso: string | undefined = undefined;
      let withoutDuration = false;
      let computedDurationMinutes: number | undefined = undefined;

      if (durationMode === "WITHOUT_DURATION") {
        withoutDuration = true;
        endIso = startIso;
      } else if (durationMode === "UNTIL") {
        withoutDuration = false;
        endIso = new Date(`${endDate || startDate}T${endTime}:00`).toISOString();
        if (new Date(endIso).getTime() < new Date(startIso).getTime()) {
          setError("Thời gian kết thúc không được sớm hơn thời gian bắt đầu");
          setIsSubmitting(false);
          return;
        }
      } else if (durationMode === "DURATION_MINUTES") {
        withoutDuration = false;
        computedDurationMinutes = Math.max(1, durationMinutes);
        const s = new Date(startIso);
        endIso = new Date(s.getTime() + computedDurationMinutes * 60000).toISOString();
      }

      // Convert clean HTML or text for storage
      const rawHtml = editorRef.current?.innerHTML?.trim() || "";
      const cleanDesc = rawHtml === "<br>" || rawHtml === "<p><br></p>" ? null : (rawHtml || null);

      const created = await createCalendarEvent({
        title: title.trim(),
        itemType,
        scope,
        courseId: scope === "COURSE" ? courseId : null,
        tagCourseId: scope === "PERSONAL" && tagCourseId ? tagCourseId : null,
        startAt: startIso,
        endAt: withoutDuration ? undefined : endIso,
        withoutDuration,
        durationMinutes: computedDurationMinutes,
        location: itemType === "EVENT" && location.trim() ? location.trim() : null,
        description: cleanDesc,
      });

      onCreated(created);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Không thể tạo sự kiện. Vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      ref={popoverRef}
      style={{
        left: `${leftPos}px`,
        top: `${topPos}px`,
        width: `${popoverWidth}px`,
      }}
      className={`fixed z-50 rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10 flex flex-col text-slate-800 transition-none select-none max-w-[calc(100vw-32px)] max-h-[calc(100vh-40px)] box-border overflow-hidden ${
        isDragging ? "cursor-grabbing opacity-95" : ""
      }`}
    >
      {/* Draggable Header */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="flex items-center justify-between border-b border-slate-100 bg-slate-50/90 px-4 py-2.5 rounded-t-2xl cursor-grab active:cursor-grabbing select-none shrink-0"
      >
        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
          <GripHorizontal className="h-4 w-4 text-slate-400" />
          {itemType === "EVENT" ? "Tạo sự kiện lịch" : "Tạo việc cần làm (Task)"}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600 transition cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSave} className="flex flex-col flex-1 overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {error && (
            <div className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {/* Title Input */}
          <div>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                itemType === "EVENT"
                  ? "Thêm tiêu đề sự kiện *"
                  : "Việc cần hoàn thành *"
              }
              className="w-full border-b-2 border-slate-200 px-1 py-1 text-base font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-hidden transition"
            />
          </div>

          {/* Segmented Tabs: Event | Task */}
          <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setItemType("EVENT")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
                itemType === "EVENT"
                  ? "bg-white text-blue-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              Sự kiện (Event)
            </button>
            <button
              type="button"
              onClick={() => setItemType("TASK")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
                itemType === "TASK"
                  ? "bg-white text-emerald-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Việc cần làm (Task)
            </button>
          </div>

          {/* ================= MOODLE-STYLE DATE & START TIME ================= */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Ngày bắt đầu *
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (endDate < e.target.value) setEndDate(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:border-slate-300 focus:border-blue-500 focus:outline-hidden cursor-pointer"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Giờ bắt đầu *
              </label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:border-slate-300 focus:border-blue-500 focus:outline-hidden cursor-pointer"
              />
            </div>
          </div>

          {/* ================= MOODLE-STYLE DURATION ================= */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2 text-xs">
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
              Thời lượng (Duration)
            </label>

            <div className="space-y-2">
              {/* Without Duration */}
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-slate-900">
                <input
                  type="radio"
                  name="durationMode"
                  checked={durationMode === "WITHOUT_DURATION"}
                  onChange={() => setDurationMode("WITHOUT_DURATION")}
                  className="text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                />
                <span className="font-semibold">Không có thời lượng</span>
                <span className="text-[11px] text-slate-400">(mốc sự kiện)</span>
              </label>

              {/* Until */}
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-slate-900">
                <input
                  type="radio"
                  name="durationMode"
                  checked={durationMode === "UNTIL"}
                  onChange={() => setDurationMode("UNTIL")}
                  className="text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                />
                <span className="font-semibold">Đến thời điểm (Until)</span>
              </label>

              {durationMode === "UNTIL" && (
                <div className="ml-5 grid grid-cols-2 gap-2 pt-0.5">
                  <div>
                    <span className="block text-[10px] text-slate-500 mb-0.5 font-medium">
                      Ngày kết thúc
                    </span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden cursor-pointer"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-500 mb-0.5 font-medium">
                      Giờ kết thúc
                    </span>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden cursor-pointer"
                    />
                  </div>
                </div>
              )}

              {/* Duration in Minutes */}
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-slate-900">
                <input
                  type="radio"
                  name="durationMode"
                  checked={durationMode === "DURATION_MINUTES"}
                  onChange={() => setDurationMode("DURATION_MINUTES")}
                  className="text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                />
                <span className="font-semibold">Thời lượng tính theo phút</span>
              </label>

              {durationMode === "DURATION_MINUTES" && (
                <div className="ml-5 flex flex-wrap items-center gap-2 pt-0.5">
                  <input
                    type="number"
                    min={5}
                    max={1440}
                    step={5}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-20 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden"
                  />
                  <span className="text-slate-500 text-xs font-medium">phút</span>
                  <div className="flex gap-1">
                    {[30, 45, 60, 90, 120].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setDurationMinutes(mins)}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition cursor-pointer ${
                          durationMinutes === mins
                            ? "bg-blue-600 text-white shadow-2xs"
                            : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {mins}p
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Location Input — ONLY for EVENT! */}
          {itemType === "EVENT" && (
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Thêm địa điểm / link phòng học (tùy chọn)..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-hidden"
              />
            </div>
          )}

          {/* Description with WYSIWYG Live Preview Toolbar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="flex items-center gap-1.5 font-semibold text-[11px]">
                <AlignLeft className="h-3.5 w-3.5 text-slate-400" />
                Mô tả chi tiết / Ghi chú
              </span>
            </div>

            {/* Moodle / TinyMCE style Formatting Toolbar */}
            <div className="rounded-xl border border-slate-200 overflow-hidden bg-white focus-within:border-blue-500 focus-within:ring-1 focus-within:ring-blue-500">
              <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-100 bg-slate-50 px-2 py-1 text-slate-600 select-none">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd("bold");
                  }}
                  className={`rounded p-1 transition cursor-pointer ${
                    activeFormats.bold
                      ? "bg-blue-100 text-blue-700 ring-1 ring-blue-300 font-bold shadow-2xs"
                      : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                  title="In đậm (Bold)"
                >
                  <Bold className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd("italic");
                  }}
                  className={`rounded p-1 transition cursor-pointer ${
                    activeFormats.italic
                      ? "bg-blue-100 text-blue-700 ring-1 ring-blue-300 font-bold shadow-2xs"
                      : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                  title="In nghiêng (Italic)"
                >
                  <Italic className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd("underline");
                  }}
                  className={`rounded p-1 transition cursor-pointer ${
                    activeFormats.underline
                      ? "bg-blue-100 text-blue-700 ring-1 ring-blue-300 font-bold shadow-2xs"
                      : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                  title="Gạch chân (Underline)"
                >
                  <Underline className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd("strikeThrough");
                  }}
                  className={`rounded p-1 transition cursor-pointer ${
                    activeFormats.strikeThrough
                      ? "bg-blue-100 text-blue-700 ring-1 ring-blue-300 font-bold shadow-2xs"
                      : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                  title="Gạch ngang (Strikethrough)"
                >
                  <Strikethrough className="h-3.5 w-3.5" />
                </button>

                <div className="h-3.5 w-[1px] bg-slate-200 mx-1" />

                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd("insertUnorderedList");
                  }}
                  className={`rounded p-1 transition cursor-pointer ${
                    activeFormats.insertUnorderedList
                      ? "bg-blue-100 text-blue-700 ring-1 ring-blue-300 font-bold shadow-2xs"
                      : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                  title="Danh sách gạch đầu dòng"
                >
                  <List className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd("insertOrderedList");
                  }}
                  className={`rounded p-1 transition cursor-pointer ${
                    activeFormats.insertOrderedList
                      ? "bg-blue-100 text-blue-700 ring-1 ring-blue-300 font-bold shadow-2xs"
                      : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                  title="Danh sách đánh số"
                >
                  <ListOrdered className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd("createLink");
                  }}
                  className="rounded p-1 text-slate-600 hover:bg-slate-200 hover:text-slate-900 transition cursor-pointer"
                  title="Chèn liên kết"
                >
                  <LinkIcon className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd("removeFormat");
                  }}
                  className="rounded p-1 text-slate-600 hover:bg-slate-200 hover:text-slate-900 transition cursor-pointer"
                  title="Xóa định dạng"
                >
                  <Eraser className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* WYSIWYG ContentEditable Surface with Real Live Formatting */}
              <div className="relative">
                {(!descriptionHtml || descriptionHtml === "<br>") && (
                  <div className="pointer-events-none absolute inset-0 px-3 py-2 text-xs text-slate-400 select-none">
                    Nhập nội dung mô tả, ghi chú hoặc dán link...
                  </div>
                )}
                <div
                  ref={editorRef}
                  contentEditable
                  suppressContentEditableWarning
                  onKeyUp={checkActiveFormats}
                  onMouseUp={checkActiveFormats}
                  onFocus={checkActiveFormats}
                  onInput={() => {
                    const html = editorRef.current?.innerHTML || "";
                    setDescriptionHtml(html === "<br>" ? "" : html);
                    checkActiveFormats();
                  }}
                  className="min-h-[75px] max-h-[140px] overflow-y-auto px-3 py-2 text-xs text-slate-800 focus:outline-hidden leading-relaxed relative z-1"
                />
              </div>
            </div>
          </div>

          {/* Scope & Course selection */}
          {itemType === "EVENT" && role === "TEACHER" ? (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-600">Phạm vi:</span>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-700">
                    <input
                      type="radio"
                      name="scope"
                      value="COURSE"
                      checked={scope === "COURSE"}
                      onChange={() => setScope("COURSE")}
                      className="text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                    />
                    <Globe className="h-3.5 w-3.5 text-blue-600" />
                    <span>Khóa học</span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-700">
                    <input
                      type="radio"
                      name="scope"
                      value="PERSONAL"
                      checked={scope === "PERSONAL"}
                      onChange={() => setScope("PERSONAL")}
                      className="text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                    />
                    <Lock className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Cá nhân</span>
                  </label>
                </div>
              </div>

              {scope === "COURSE" ? (
                <select
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden cursor-pointer"
                >
                  <option value="">-- Chọn khóa học áp dụng --</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.courseCode ? `${c.courseCode} - ${c.name}` : c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={tagCourseId}
                  onChange={(e) => setTagCourseId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden cursor-pointer"
                >
                  <option value="">Gắn thẻ môn học liên quan (tùy chọn)</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.courseCode ? `${c.courseCode} - ${c.name}` : c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div className="space-y-1.5 rounded-xl border border-emerald-100 bg-emerald-50/50 p-2.5 text-xs">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
                <Lock className="h-3.5 w-3.5 text-emerald-600" />
                <span>Việc cần làm cá nhân — chỉ hiển thị trong lịch của bạn</span>
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <Tag className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <select
                  value={tagCourseId}
                  onChange={(e) => setTagCourseId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden cursor-pointer"
                >
                  <option value="">Gắn thẻ môn học liên quan (tùy chọn)</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.courseCode ? `${c.courseCode} - ${c.name}` : c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions - Pinned at bottom */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-100 bg-slate-50/80 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-xl bg-blue-600 px-5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 transition disabled:opacity-50 cursor-pointer"
          >
            {isSubmitting ? "Đang lưu..." : "Lưu vào lịch"}
          </button>
        </div>
      </form>
    </div>
  );
}
