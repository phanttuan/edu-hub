"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { handleLogoClick } from "@/lib/smooth-scroll";
import { useI18n, useLocalizedHref } from "@/lib/i18n";

/**
 * Logo trên footer nền tối: cùng file logo và cùng kích thước với header (h-8),
 * bản logo-dark chỉ đổi chữ "Edu" sang trắng để nổi trên nền tối, không cần khung bao.
 * Đang ở trang chủ thì bấm vào lướt mượt lên đầu trang (cùng hiệu ứng với các nút trên header);
 * ở trang khác thì về trang chủ.
 */
export default function FooterLogo() {
  const pathname = usePathname();
  const { t } = useI18n();
  const lh = useLocalizedHref();

  return (
    <Link
      href={lh("/")}
      onClick={(e) => handleLogoClick(e, pathname)}
      aria-label={t("common.scrollTopAria")}
      title={t("common.scrollTop")}
      className="inline-flex w-fit items-center rounded-md outline-none transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-4 focus-visible:ring-offset-[#0B1528]"
    >
      <Image src="/images/logo-dark.webp" alt="EduHub" width={150} height={50} className="h-8 w-auto object-contain" />
    </Link>
  );
}
