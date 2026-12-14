import Image from "next/image";
import type { ReactNode } from "react";

/** Phần đầu tối màu của trang hướng dẫn — cùng phong cách trang Điều khoản / Chính sách (Navbar trong suốt nằm trên) */
export default function GuideHero({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return (
    <section className="relative overflow-hidden bg-[#060F22] text-white">
      <Image src="/images/legal-hero.webp" alt="" fill priority sizes="100vw" className="object-cover object-center" />
      <div aria-hidden className="absolute inset-0 bg-[#071634]/85" />
      <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#060F22]/75 via-transparent to-[#060F22]/85" />
      <div
        className={`relative mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 ${
          compact ? "pb-14 pt-[112px] lg:pt-[120px]" : "pb-24 pt-[124px] lg:pt-[136px]"
        }`}
      >
        {children}
      </div>
    </section>
  );
}
