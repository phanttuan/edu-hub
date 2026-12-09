import type { BloomLevel } from "@/lib/types/learning-content";
import { translate } from "./i18n";

export const BLOOM_LEVELS: BloomLevel[] = ["REMEMBER", "UNDERSTAND", "APPLY", "ANALYZE", "EVALUATE", "CREATE"];

function bloomEntry(level: BloomLevel, badge: string): { label: string; hint: string; badge: string } {
  return {
    badge,
    get label() {
      return translate(`bloom.${level}.label`);
    },
    get hint() {
      return translate(`bloom.${level}.hint`);
    },
  };
}

export const BLOOM_META: Record<BloomLevel, { label: string; hint: string; badge: string }> = {
  REMEMBER: bloomEntry("REMEMBER", "bg-slate-100 text-slate-700 ring-slate-200"),
  UNDERSTAND: bloomEntry("UNDERSTAND", "bg-sky-50 text-sky-700 ring-sky-200"),
  APPLY: bloomEntry("APPLY", "bg-emerald-50 text-emerald-700 ring-emerald-200"),
  ANALYZE: bloomEntry("ANALYZE", "bg-amber-50 text-amber-700 ring-amber-200"),
  EVALUATE: bloomEntry("EVALUATE", "bg-orange-50 text-orange-700 ring-orange-200"),
  CREATE: bloomEntry("CREATE", "bg-violet-50 text-violet-700 ring-violet-200"),
};

export const OBJECTIVE_MIN_LENGTH = 10;
export const OBJECTIVE_MAX_LENGTH = 300;
export const MAX_OBJECTIVES_PER_MODULE = 10;

export const objectiveKey = (value: string) =>
  value.normalize("NFC").trim().replace(/\s+/g, " ").replace(/[.;:,!]+$/u, "").toLocaleLowerCase("vi");
