"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, X } from "lucide-react";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { useScrollLock } from "@/lib/use-scroll-lock";
import RichText from "./RichText";

export interface ShotCallout {
  /** Số thứ tự hiển thị trên ảnh và trong phần chú thích */
  n: number;
  /** [x, y, w, h] theo % kích thước ảnh; không có thì chỉ hiện ở phần chú thích */
  box?: [number, number, number, number];
  text: string;
  /** Vị trí số thứ tự do người viết chỉ định (mặc định tự chọn) */
  side?: "left" | "top" | "right" | "bottom";
}

interface Labels {
  zoomHint: string;
  zoomIn: string;
  closeZoom: string;
  callouts: string;
}

type BadgeSide = "left" | "edge" | "top" | "right" | "bottom" | "inside";

type Rect = [number, number, number, number];
const SIDES: BadgeSide[] = ["left", "edge", "top", "right", "bottom"];

const overlaps = (a: Rect, b: Rect) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/**
 * Chọn chỗ đặt số thứ tự cho từng khung sao cho KHÔNG che nội dung: số nằm ngoài khung, ưu tiên bên trái → nằm trên
 * viền trái (khung rộng gần hết ảnh, chỉ che phần lề) → phía trên → bên phải → phía dưới, bỏ qua vị trí bị tràn khỏi ảnh hoặc đè lên khung / số khác (vd. hai nút đứng sát nhau).
 * Không còn chỗ nào thì đặt ở góc trong. Tính theo % ảnh, kích thước số ước theo bề rộng hiển thị (~28px).
 */
function placeBadges(callouts: ShotCallout[], width: number, height: number): Map<number, BadgeSide> {
  const shownW = Math.min(width, 900);
  const shownH = (shownW * height) / width;
  const bw = (28 / shownW) * 100;
  const bh = (28 / shownH) * 100;
  const gx = (6 / shownW) * 100;
  const gy = (4 / shownH) * 100;
  const tx = (14 / shownW) * 100;
  const ty = (14 / shownH) * 100;
  const boxes = callouts.filter((c) => c.box).map((c) => ({ n: c.n, box: c.box as Rect, side: c.side }));
  const placed: Rect[] = [];
  const result = new Map<number, BadgeSide>();

  for (const { n, box, side: forced } of boxes) {
    const [x, y, w, h] = box;
    const rectOf: Record<BadgeSide, Rect> = {
      left: [x - gx - bw, y + h / 2 - bh / 2, bw, bh],
      edge: [x - bw / 2, y + h / 2 - bh / 2, bw, bh],
      right: [x + w + gx, y + h / 2 - bh / 2, bw, bh],
      top: [x, y - gy - bh, bw, bh],
      bottom: [x, y + h + gy, bw, bh],
      inside: [x, y, bw, bh],
    };
    // Cho phép lấn ra ngoài ảnh tối đa ~14px: ảnh luôn nằm trong khung xám có lề 12–20px nên số vẫn hiện đủ
    const fits = (r: Rect) => r[0] >= -tx && r[1] >= -ty && r[0] + r[2] <= 100 + tx && r[1] + r[3] <= 100 + ty;
    const free = (r: Rect) => !boxes.some((o) => o.n !== n && overlaps(r, o.box)) && !placed.some((p) => overlaps(r, p));
    const side = forced ?? SIDES.find((sd) => fits(rectOf[sd]) && free(rectOf[sd])) ?? SIDES.find((sd) => fits(rectOf[sd])) ?? "inside";
    result.set(n, side);
    placed.push(rectOf[side]);
  }
  return result;
}

const SIDE_CLASS: Record<BadgeSide, string> = {
  left: "right-full top-1/2 mr-1.5 -translate-y-1/2",
  edge: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2",
  right: "left-full top-1/2 ml-1.5 -translate-y-1/2",
  top: "bottom-full left-0 mb-1",
  bottom: "top-full left-0 mt-1",
  inside: "left-1 top-1",
};

/** Khung đánh dấu + số thứ tự đặt chồng lên ảnh, vị trí tính theo % nên co giãn đúng ở mọi bề rộng */
function Overlay({
  callouts,
  active,
  onHover,
  width,
  height,
  large = false,
}: {
  callouts: ShotCallout[];
  active: number | null;
  onHover: (n: number | null) => void;
  width: number;
  height: number;
  large?: boolean;
}) {
  const sides = placeBadges(callouts, width, height);
  return (
    <>
      {callouts.map(({ n, box }) => {
        if (!box) return null;
        const [x, y, w, h] = box;
        const on = active === n;
        const dim = active !== null && !on;
        return (
          <div
            key={n}
            aria-hidden
            onMouseEnter={() => onHover(n)}
            onMouseLeave={() => onHover(null)}
            className={`absolute rounded-md border-2 transition-all duration-200 ${
              on
                ? "border-orange-500 bg-orange-400/15 shadow-[0_0_0_4px_rgba(249,115,22,0.25)]"
                : dim
                  ? "border-orange-400/40"
                  : "border-orange-500"
            }`}
            style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}
          >
            <span
              className={`absolute grid place-items-center rounded-full bg-orange-500 font-bold text-white shadow-md ring-2 ring-white transition-transform ${SIDE_CLASS[sides.get(n) ?? "inside"]} ${
                large ? "h-6 w-6 text-[12px] sm:h-7 sm:w-7 sm:text-[13px]" : "h-5 w-5 text-[11px] sm:h-6 sm:w-6 sm:text-[12px]"
              } ${on ? "scale-110" : dim ? "opacity-60" : ""}`}
            >
              {n}
            </span>
          </div>
        );
      })}
    </>
  );
}

/**
 * Ảnh chụp màn hình có chú thích đánh số: khung cam trên ảnh tương ứng với danh sách chú thích bên dưới.
 * Rê chuột lên một chú thích (hoặc khung trên ảnh) để làm nổi vùng đó; bấm ảnh để xem phóng to.
 */
export default function AnnotatedShot({
  src,
  width,
  height,
  alt,
  callouts,
  labels,
  priority = false,
}: {
  src: string;
  width: number;
  height: number;
  alt: string;
  callouts: ShotCallout[];
  labels: Labels;
  priority?: boolean;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setZoomed(false);
    triggerRef.current?.focus();
  }, []);
  useFocusTrap(dialogRef, zoomed, close);
  useScrollLock(zoomed);

  useEffect(() => {
    if (zoomed) dialogRef.current?.querySelector<HTMLElement>("button")?.focus();
  }, [zoomed]);

  const legend = (dark = false) => (
    <ol className={`grid gap-x-6 gap-y-2.5 ${!dark && callouts.length > 3 ? "md:grid-cols-2" : ""}`}>
      {callouts.map(({ n, text }) => {
        const isActive = active === n;
        return (
          <li key={n}>
            <button
              type="button"
              onMouseEnter={() => setActive(n)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(n)}
              onBlur={() => setActive(null)}
              onClick={() => setActive((cur) => (cur === n ? null : n))}
              aria-pressed={isActive}
              className={`flex w-full cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 text-left text-[14.5px] leading-relaxed transition-colors focus-visible:outline-none focus-visible:ring-2 ${
                dark
                  ? isActive
                    ? "bg-white/10 text-white focus-visible:ring-white/40"
                    : "text-slate-200 hover:bg-white/5 focus-visible:ring-white/40"
                  : isActive
                    ? "bg-orange-50 text-slate-900 focus-visible:ring-orange-400"
                    : "text-slate-700 hover:bg-orange-50/50 focus-visible:ring-orange-400"
              }`}
            >
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-orange-500 text-[12px] font-bold text-white">
                {n}
              </span>
              <span className="min-w-0 text-justify">
                <RichText text={text} strongClassName={dark ? "font-semibold text-white" : "font-semibold text-slate-900"} />
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );

  return (
    <figure className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
      <div className="bg-[linear-gradient(135deg,#f1f5f9,#e2e8f0)] p-3 sm:p-5">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setZoomed(true)}
          aria-label={`${labels.zoomIn}: ${alt}`}
          className="group relative mx-auto block w-full cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/40"
          style={{ maxWidth: Math.min(width, 1100) }}
        >
          <div className="relative overflow-visible rounded-lg shadow-[0_6px_22px_rgba(15,23,42,0.18)] ring-1 ring-slate-900/10">
            <Image
              src={src}
              alt={alt}
              width={width}
              height={height}
              priority={priority}
              sizes="(min-width: 1280px) 900px, (min-width: 1024px) 70vw, 100vw"
              className="block h-auto w-full rounded-lg"
            />
            <Overlay callouts={callouts} active={active} onHover={setActive} width={width} height={height} />
          </div>
          <span className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1.5 rounded-full bg-slate-900/75 px-2.5 py-1 text-[12px] font-medium text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            <Maximize2 className="h-3.5 w-3.5" aria-hidden />
            {labels.zoomHint}
          </span>
        </button>
      </div>

      {callouts.length > 0 && (
        <figcaption className="border-t border-slate-100 px-3 py-3 sm:px-4">
          <p className="sr-only">{labels.callouts}</p>
          {legend()}
        </figcaption>
      )}

      {zoomed && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={alt}
          className="fixed inset-0 z-[80] flex flex-col bg-slate-950/90 backdrop-blur-sm"
        >
          {/* Bấm vào vùng trống quanh ảnh để đóng (bàn phím: Esc hoặc nút đóng) */}
          <button type="button" tabIndex={-1} aria-hidden onClick={close} className="absolute inset-0 cursor-zoom-out" />
          <div className="relative flex items-center justify-between gap-4 px-4 py-3 text-white sm:px-6">
            <p className="min-w-0 truncate text-[15px] font-semibold">{alt}</p>
            <button
              type="button"
              onClick={close}
              aria-label={labels.closeZoom}
              className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full bg-white/10 transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          {/* Ảnh luôn vừa trọn phần còn lại của màn hình (không phải cuộn): khung đo bằng container query, ảnh lấy
              cạnh nhỏ hơn giữa bề rộng và chiều cao khung theo đúng tỉ lệ ảnh */}
          <div className="pointer-events-none relative flex min-h-0 flex-1 flex-col gap-4 px-4 pb-5 sm:px-6 lg:flex-row lg:items-center">
            <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center self-stretch [container-type:size]">
              <div
                className="pointer-events-auto relative"
                style={{ width: `min(calc(100cqw - 48px), calc((100cqh - 48px) * ${width} / ${height}))` }}
              >
                <Image src={src} alt="" width={width} height={height} sizes="100vw" className="block h-auto w-full rounded-lg" />
                <Overlay callouts={callouts} active={active} onHover={setActive} width={width} height={height} large />
              </div>
            </div>
            {callouts.length > 0 && (
              <div className="pointer-events-auto max-h-[30vh] shrink-0 overflow-y-auto lg:max-h-full lg:w-[340px]">{legend(true)}</div>
            )}
          </div>
        </div>
      )}
    </figure>
  );
}
