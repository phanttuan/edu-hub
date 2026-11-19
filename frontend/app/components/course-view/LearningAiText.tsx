import type { MouseEvent } from "react";

export type LearningModule = {
  title: string;
  href: string;
  open: (event: MouseEvent<HTMLAnchorElement>) => void;
};

const statistics = /\d+(?:[.,]\d+)?(?:[ \u00a0]*%|[ \u00a0]*\/[ \u00a0]*\d+)?/;
const moduleKey = (title: string) => title.trim().toLocaleLowerCase("vi");

export function openLearningSection(event: MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById(event.currentTarget.hash.slice(1));
  for (let parent = target?.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  target?.focus({ preventScroll: true });
}

export default function LearningAiText({ text, modules }: { text: string; modules: LearningModule[] }) {
  const byTitle = new Map<string, LearningModule | null>();
  for (const section of modules) {
    const title = moduleKey(section.title);
    if (title) byTitle.set(title, byTitle.has(title) ? null : section);
  }
  const titles = [...byTitle.keys()].sort((a, b) => b.length - a.length)
    .map((title) => title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const modulePattern = titles.length
    ? `(?<moduleTitle>(?<![\\p{L}\\p{N}_])(?:${titles.join("|")})(?![\\p{L}\\p{N}_]))|`
    : "";
  const tokens = new RegExp(`${modulePattern}(?<number>${statistics.source})`, "giu");
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(tokens)) {
    const [part] = match;
    const index = match.index;
    parts.push(text.slice(end, index));
    end = index + part.length;
    if (match.groups?.moduleTitle) {
      const section = byTitle.get(moduleKey(part));
      const explicit = /\bmodule\s+["“']?$/iu.test(text.slice(0, index));
      parts.push(section && (explicit || /\s/u.test(part)) ? (
        <a key={index} href={section.href} onClick={section.open}
          className="font-semibold text-blue-800 underline decoration-blue-300 underline-offset-2 hover:decoration-current">
          {part}
        </a>
      ) : part);
    } else {
      parts.push(<strong key={index} className="whitespace-nowrap rounded bg-indigo-50 px-1 font-semibold text-indigo-900 tabular-nums">
        {part}
      </strong>);
    }
  }
  return <>{parts}{text.slice(end)}</>;
}
