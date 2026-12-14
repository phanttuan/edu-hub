import type { LucideIcon } from "lucide-react";
import type { Locale } from "@/lib/i18n/locale";

/** Văn bản song ngữ của trang hướng dẫn (nội dung dài, không đưa vào vi.json / en.json để khỏi nằm trong JS tải xuống) */
export interface Localized {
  vi: string;
  en: string;
}

/** Hướng dẫn chỉ dành cho giáo viên và học viên — quản trị viên không cần hướng dẫn sử dụng */
export type GuideRole = "teacher" | "student";

export type GuideClusterId =
  | "getting-started"
  | "course-building"
  | "assessment"
  | "class-management"
  | "learning";

export interface GuideCluster {
  id: GuideClusterId;
  icon: LucideIcon;
  title: Localized;
  description: Localized;
}

/**
 * Một chú thích đánh số trên ảnh: `region` là khóa vùng do script chụp ảnh đo (scripts/guide-shots/*),
 * số thứ tự hiển thị = vị trí trong mảng callouts (bắt đầu từ 1).
 */
export interface GuideCallout {
  region: string;
  text: Localized;
  /** Ép vị trí số thứ tự quanh khung khi vị trí tự chọn đè lên chữ của ảnh (mặc định: tự chọn chỗ trống) */
  badge?: "left" | "top" | "right" | "bottom";
}

export interface GuideShot {
  /** Mã ảnh: tệp public/guide/<locale>/<id>.webp, vùng chú thích trong shots.json */
  id: string;
  alt: Localized;
  callouts: GuideCallout[];
}

export interface GuideStep {
  title: Localized;
  /** Mỗi phần tử là một đoạn; hỗ trợ **chữ đậm** cho tên nút, mục menu trên giao diện */
  body: Localized[];
  shot?: GuideShot;
  tip?: Localized;
  warning?: Localized;
}

export interface GuideFaq {
  q: Localized;
  a: Localized;
}

export interface GuideFeature {
  /** Đường dẫn: /guide/<slug> */
  slug: string;
  cluster: GuideClusterId;
  roles: GuideRole[];
  icon: LucideIcon;
  title: Localized;
  /** Một câu mô tả ngắn — hiện trên thẻ ở trang tổng hợp và thẻ meta description */
  summary: Localized;
  /** Vị trí trên giao diện, vd. "Giáo viên → Khóa học → Tạo khóa học mới" */
  location: Localized;
  /** Điều kiện cần có trước khi làm theo hướng dẫn */
  prerequisites?: Localized[];
  steps: GuideStep[];
  /** Kết quả người dùng thấy sau khi hoàn tất */
  outcome?: Localized;
  faqs?: GuideFaq[];
  related?: string[];
}

/** Vùng chú thích đã đo: [x, y, rộng, cao] theo % kích thước ảnh */
export type ShotRegion = [number, number, number, number];

export interface ShotMeta {
  width: number;
  height: number;
  regions: Record<string, ShotRegion>;
}

export type ShotManifest = Partial<Record<Locale, Record<string, ShotMeta>>>;
