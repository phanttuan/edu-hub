"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ListOrdered, Search, SearchX, X } from "lucide-react";
import type { Locale } from "@/lib/i18n/locale";
import { localizedPath } from "@/lib/i18n/locale";
import { guideUi, roleLabel, ROLE_BADGE } from "@/lib/guide/ui";
import type { GuideRole } from "@/lib/guide/types";
import { normalizeSearch as normalize } from "@/lib/guide/search";

export interface ExplorerFeature {
  slug: string;
  title: string;
  summary: string;
  roles: GuideRole[];
  stepCount: number;
  icon: ReactNode;
  /** Chuỗi đã chuẩn hóa để tìm kiếm (tiêu đề, tóm tắt, vị trí, tiêu đề các bước) */
  haystack: string;
}

export interface ExplorerCluster {
  id: string;
  title: string;
  description: string;
  icon: ReactNode;
  features: ExplorerFeature[];
}

const ROLE_FILTERS: GuideRole[] = ["teacher", "student"];

function matchesRole(roles: GuideRole[], role: GuideRole | "all") {
  return role === "all" || roles.includes(role);
}

/** Danh mục hướng dẫn: ô tìm kiếm, lọc theo vai trò, các nhóm tính năng dạng thẻ */
export default function GuideExplorer({ locale, clusters }: { locale: Locale; clusters: ExplorerCluster[] }) {
  const ui = guideUi(locale);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<GuideRole | "all">("all");
  const deferredQuery = useDeferredValue(query);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const filtered = useMemo(() => {
    const words = normalize(deferredQuery).split(/\s+/).filter(Boolean);
    return clusters
      .map((c) => ({
        ...c,
        features: c.features.filter(
          (f) => matchesRole(f.roles, role) && words.every((w) => f.haystack.includes(w) || normalize(c.title).includes(w)),
        ),
      }))
      .filter((c) => c.features.length > 0);
  }, [clusters, deferredQuery, role]);

  const total = filtered.reduce((sum, c) => sum + c.features.length, 0);
  const filtering = deferredQuery.trim() !== "" || role !== "all";
  const reset = () => {
    setQuery("");
    setRole("all");
  };

  return (
    <>
      {/* Thanh tìm kiếm + lọc, nổi lên trên phần đầu trang */}
      <div className="relative z-10 -mt-10 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-[0_14px_36px_rgba(15,23,42,0.12)] sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <label className="relative block flex-1">
            <span className="sr-only">{ui.searchLabel}</span>
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ui.searchPlaceholder}
              className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 pl-12 pr-11 text-[15px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/15 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={ui.clearSearch}
                className="absolute right-3 top-1/2 grid h-7 w-7 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-slate-400 transition hover:bg-slate-200 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </label>

          <div role="group" aria-label={ui.roleFilter} className="flex flex-wrap items-center gap-2">
            {(["all", ...ROLE_FILTERS] as const).map((r) => {
              const on = role === r;
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setRole(r)}
                  className={`h-10 cursor-pointer rounded-full px-4 text-[14px] font-semibold transition ${
                    on
                      ? "bg-brand text-white shadow-sm shadow-brand/30"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                >
                  {r === "all" ? ui.allRoles : roleLabel(r, locale)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Lối tắt tới từng nhóm */}
        {filtered.length > 1 && (
          <nav aria-label={ui.jumpTo} className="mt-4 flex flex-wrap justify-center gap-2 border-t border-slate-100 pt-4">
            {filtered.map((c) => (
              <a
                key={c.id}
                href={`#${c.id}`}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-[13.5px] font-medium text-slate-600 transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand [&_svg]:h-4 [&_svg]:w-4"
              >
                {c.icon}
                {c.title}
                <span className="rounded-full bg-slate-100 px-1.5 text-[12px] font-semibold text-slate-500">{c.features.length}</span>
              </a>
            ))}
          </nav>
        )}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {filtering ? ui.resultCount(total) : ""}
      </p>

      {filtered.length === 0 ? (
        <div className="mt-12 flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-16 text-center">
          <SearchX className="h-12 w-12 text-slate-300" aria-hidden />
          <p className="mt-4 text-[18px] font-bold text-slate-900">{ui.emptyTitle}</p>
          <p className="mt-1 text-[15px] text-slate-600">{ui.emptyText}</p>
          <button
            type="button"
            onClick={reset}
            className="mt-6 cursor-pointer rounded-xl bg-brand px-5 py-2.5 text-[14.5px] font-semibold text-white transition hover:bg-brand-hover"
          >
            {ui.resetFilters}
          </button>
        </div>
      ) : (
        <div className="mt-10 space-y-14">
          {filtering && <p className="text-[14.5px] font-medium text-slate-600">{ui.resultCount(total)}</p>}
          {filtered.map((c) => (
            <section key={c.id} id={c.id} aria-labelledby={`${c.id}-title`} className="scroll-mt-24">
              <div className="flex items-start gap-4">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand text-white shadow-lg shadow-brand/25 [&_svg]:h-6 [&_svg]:w-6">
                  {c.icon}
                </span>
                <div className="min-w-0">
                  <h2 id={`${c.id}-title`} className="flex flex-wrap items-center gap-2.5 text-[22px] font-extrabold tracking-tight text-slate-900 sm:text-[24px]">
                    <span>{c.title}</span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[13px] font-bold text-slate-600 ring-1 ring-slate-200/80">
                      {c.features.length}
                    </span>
                  </h2>
                  <p className="mt-1 max-w-[760px] text-justify text-[15px] leading-relaxed text-slate-600">{c.description}</p>
                </div>
              </div>

              <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {c.features.map((f) => (
                  <li key={f.slug}>
                    <Link
                      href={localizedPath(`/guide/${f.slug}`, locale)}
                      className="group flex h-full flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_4px_14px_rgba(15,23,42,0.05)] transition duration-200 hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-[0_14px_30px_rgba(15,108,191,0.14)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30"
                    >
                      <div className="flex items-start gap-3.5">
                        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand ring-1 ring-brand/10 transition group-hover:bg-brand group-hover:text-white [&_svg]:h-[22px] [&_svg]:w-[22px]">
                          {f.icon}
                        </span>
                        <div className="min-w-0 flex-1">
                          <h3 className="text-[16.5px] font-bold leading-snug text-slate-900 transition group-hover:text-brand">{f.title}</h3>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {f.roles.map((r) => (
                              <span key={r} className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ring-1 ${ROLE_BADGE[r]}`}>
                                {roleLabel(r, locale)}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <p className="mt-3 flex-1 text-justify text-[14.5px] leading-relaxed text-slate-600">{f.summary}</p>
                      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5 text-[13.5px]">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
                          <ListOrdered className="h-4 w-4" aria-hidden />
                          {ui.steps(f.stepCount)}
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-brand">
                          {ui.viewGuide}
                          <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" aria-hidden />
                        </span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
