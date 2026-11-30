import {
  CheckSquare,
  ClipboardList,
  File,
  FileText,
  Folder,
  Link as LinkIcon,
  MessagesSquare,
  Type,
  type LucideIcon,
} from "lucide-react";
import type { LessonDisplayMode, LessonTypeKey } from "@/lib/types/learning-content";
import { translate, type TranslationKey } from "./i18n";

export interface ChooserItem {
  key: string;
  type: LessonTypeKey | null;
  category: "activity" | "resource";
  label: string;
  summary: string;
  icon: LucideIcon;
  iconClass: string;
}

function makeChooserItem(
  base: Omit<ChooserItem, "label" | "summary">,
  labelKey: TranslationKey,
  summaryKey: TranslationKey,
): ChooserItem {
  return {
    ...base,
    get label() {
      return translate(labelKey);
    },
    get summary() {
      return translate(summaryKey);
    },
  };
}

function makeDisplayOption(value: LessonDisplayMode, labelKey: TranslationKey): { value: LessonDisplayMode; label: string } {
  return {
    value,
    get label() {
      return translate(labelKey);
    },
  };
}

export const CHOOSER_ITEMS: ChooserItem[] = [
  makeChooserItem({ key: "assign", type: null, category: "activity", icon: ClipboardList, iconClass: "bg-pink-50 text-pink-600" }, "lessonTypes.assignLabel", "lessonTypes.assignSummary"),
  makeChooserItem({ key: "quiz", type: null, category: "activity", icon: CheckSquare, iconClass: "bg-pink-50 text-pink-600" }, "lessonTypes.quizLabel", "lessonTypes.quizSummary"),
  makeChooserItem({ key: "forum", type: null, category: "activity", icon: MessagesSquare, iconClass: "bg-violet-50 text-violet-600" }, "lessonTypes.forumLabel", "lessonTypes.forumSummary"),
  makeChooserItem({ key: "page", type: "PAGE", category: "resource", icon: FileText, iconClass: "bg-sky-50 text-sky-600" }, "lessonTypes.pageLabel", "lessonTypes.pageSummary"),
  makeChooserItem({ key: "resource", type: "FILE", category: "resource", icon: File, iconClass: "bg-sky-50 text-sky-600" }, "lessonTypes.fileLabel", "lessonTypes.fileSummary"),
  makeChooserItem({ key: "folder", type: "FOLDER", category: "resource", icon: Folder, iconClass: "bg-sky-50 text-sky-600" }, "lessonTypes.folderLabel", "lessonTypes.folderSummary"),
  makeChooserItem({ key: "url", type: "URL", category: "resource", icon: LinkIcon, iconClass: "bg-sky-50 text-sky-600" }, "lessonTypes.urlLabel", "lessonTypes.urlSummary"),
  makeChooserItem({ key: "label", type: "LABEL", category: "resource", icon: Type, iconClass: "bg-sky-50 text-sky-600" }, "lessonTypes.labelLabel", "lessonTypes.labelSummary"),
];

export const LESSON_TYPE_META: Record<LessonTypeKey, ChooserItem> = Object.fromEntries(
  CHOOSER_ITEMS.filter((i) => i.type).map((i) => [i.type, i]),
) as Record<LessonTypeKey, ChooserItem>;

export const DISPLAY_OPTIONS: Record<"FILE" | "URL", { value: LessonDisplayMode; label: string }[]> = {
  FILE: [
    makeDisplayOption("AUTO", "lessonTypes.displayAuto"),
    makeDisplayOption("EMBED", "lessonTypes.displayEmbed"),
    makeDisplayOption("DOWNLOAD", "lessonTypes.displayDownload"),
    makeDisplayOption("OPEN", "lessonTypes.displayOpen"),
    makeDisplayOption("NEW_WINDOW", "lessonTypes.displayNewWindow"),
  ],
  URL: [
    makeDisplayOption("AUTO", "lessonTypes.displayAuto"),
    makeDisplayOption("EMBED", "lessonTypes.displayEmbed"),
    makeDisplayOption("OPEN", "lessonTypes.displayOpen"),
    makeDisplayOption("NEW_WINDOW", "lessonTypes.displayNewWindow"),
  ],
};

export function formatFileSize(bytes: number | string | undefined): string {
  const n = Number(bytes);
  if (!n || Number.isNaN(n)) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function fileTypeLabel(fileName: string, mimeType?: string): string {
  const ext = fileName.includes(".") ? fileName.split(".").pop()!.toUpperCase() : "";
  if (ext) return ext;
  return mimeType?.split("/").pop()?.toUpperCase() ?? "";
}
