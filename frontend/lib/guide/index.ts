import type { Locale } from "@/lib/i18n/locale";
import { GUIDE_CLUSTERS } from "./clusters";
import { GETTING_STARTED } from "./content/getting-started";
import { COURSE_BUILDING } from "./content/course-building";
import { ASSESSMENT } from "./content/assessment";
import { CLASS_MANAGEMENT } from "./content/class-management";
import { LEARNING } from "./content/learning";
import shotsGettingStarted from "./shots/getting-started.json";
import shotsCourseBuilding from "./shots/course-building.json";
import shotsAssessment from "./shots/assessment.json";
import shotsClassManagement from "./shots/class-management.json";
import shotsLearning from "./shots/learning.json";
import type { GuideCluster, GuideClusterId, GuideFeature, Localized, ShotManifest, ShotMeta } from "./types";

/**
 * Nội dung trang hướng dẫn sử dụng (/guide). Chỉ dùng ở Server Component: nội dung song ngữ khá dài,
 * render sẵn thành HTML theo ngôn ngữ của request thay vì gửi cả hai bản xuống trình duyệt.
 */
export const GUIDE_FEATURES: GuideFeature[] = [
  ...GETTING_STARTED,
  ...COURSE_BUILDING,
  ...ASSESSMENT,
  ...CLASS_MANAGEMENT,
  ...LEARNING,
];

export { GUIDE_CLUSTERS };

export function l(text: Localized, locale: Locale): string {
  return text[locale];
}

export function getFeature(slug: string): GuideFeature | undefined {
  return GUIDE_FEATURES.find((f) => f.slug === slug);
}

export function getCluster(id: GuideClusterId): GuideCluster {
  return GUIDE_CLUSTERS.find((c) => c.id === id)!;
}

export function featuresOf(cluster: GuideClusterId): GuideFeature[] {
  return GUIDE_FEATURES.filter((f) => f.cluster === cluster);
}

/** Tính năng liền trước / liền sau theo thứ tự trên trang tổng hợp */
export function neighboursOf(slug: string): { prev?: GuideFeature; next?: GuideFeature } {
  const ordered = GUIDE_CLUSTERS.flatMap((c) => featuresOf(c.id));
  const i = ordered.findIndex((f) => f.slug === slug);
  return { prev: i > 0 ? ordered[i - 1] : undefined, next: i >= 0 ? ordered[i + 1] : undefined };
}

/** Vùng chú thích do scripts/capture-guide.mjs đo, mỗi cụm tính năng một tệp */
const SHOTS: Record<Locale, Record<string, ShotMeta>> = (() => {
  const all = [
    shotsGettingStarted,
    shotsCourseBuilding,
    shotsAssessment,
    shotsClassManagement,
    shotsLearning,
  ] as unknown as ShotManifest[];
  return {
    vi: Object.assign({}, ...all.map((m) => m.vi ?? {})),
    en: Object.assign({}, ...all.map((m) => m.en ?? {})),
  };
})();

/** Kích thước và vùng chú thích của ảnh theo ngôn ngữ; thiếu bản tiếng Anh thì dùng bản tiếng Việt */
export function shotOf(id: string, locale: Locale): { src: string; meta: ShotMeta } | undefined {
  const own = SHOTS[locale][id];
  if (own) return { src: `/guide/${locale}/${id}.webp`, meta: own };
  const fallback = SHOTS.vi[id];
  return fallback ? { src: `/guide/vi/${id}.webp`, meta: fallback } : undefined;
}
