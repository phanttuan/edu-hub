"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";

/** Mục lục của văn bản pháp lý: bám theo khi cuộn và tô sáng mục đang đọc */
export default function LegalToc({ sections }: { sections: { id: string; title: string }[] }) {
  const { t } = useI18n();
  const [activeId, setActiveId] = useState(sections[0]?.id ?? "");

  useEffect(() => {
    const elements = sections
      .map((s) => document.getElementById(s.id))
      .filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) return;
    // Mục đang đọc = mục cuối cùng có tiêu đề đã vượt qua vạch ngay dưới thanh điều hướng
    const update = () => {
      let current = elements[0].id;
      for (const el of elements) {
        if (el.getBoundingClientRect().top <= 140) current = el.id;
      }
      // Chạm đáy trang → mục cuối (mục ngắn cuối trang không bao giờ vượt được vạch)
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        current = elements[elements.length - 1].id;
      }
      setActiveId(current);
    };
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        update();
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [sections]);

  return (
    <nav aria-label={t("legal.common.tocLabel")} className="legal-toc lg:sticky lg:self-start">
      <div className="rounded-2xl border border-slate-200/70 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:flex lg:h-[var(--toc-height)] lg:flex-col">
        <p className="px-2.5 pt-0.5 text-[12px] font-bold uppercase tracking-wider text-slate-500">
          {t("legal.common.tocLabel")}
        </p>
        <ol className="mt-2 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
          {sections.map((s, i) => {
            const active = s.id === activeId;
            return (
              <li key={s.id} className="lg:flex lg:min-h-0 lg:flex-1">
                <a
                  href={`#${s.id}`}
                  aria-current={active ? "true" : undefined}
                  title={s.title}
                  className={`flex w-full items-center gap-1.5 rounded-lg border-l-[3px] px-2.5 py-[7px] text-[14px] leading-snug transition lg:py-0 lg:text-[14.5px] ${
                    active
                      ? "border-blue-600 bg-blue-50 font-semibold text-blue-700"
                      : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  <span className={`w-6 shrink-0 tabular-nums ${active ? "text-blue-600" : "text-slate-500"}`}>{i + 1}.</span>
                  <span className="line-clamp-2">{s.title}</span>
                </a>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
