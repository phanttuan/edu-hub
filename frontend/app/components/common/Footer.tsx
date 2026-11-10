import React from "react";
import Link from "next/link";
import FooterLogo from "./FooterLogo";

export default function Footer() {
  return (
    <footer className="bg-[#0B1528] border-t border-blue-900/40 pt-16 pb-12 text-slate-300">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Main 4-column Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 pb-12 border-b border-slate-800">
          
          {/* Col 1: Brand & Slogan (2 cols) — logo phiên bản nền tối, bấm để lên đầu trang */}
          <div className="lg:col-span-2 space-y-4">
            <FooterLogo />

            <p className="text-sm text-slate-300 max-w-sm leading-relaxed">
              Nền tảng hỗ trợ giáo viên xây dựng, cung cấp bài giảng và tổ chức đào tạo trực tuyến toàn diện, gắn kết người dạy và người học.
            </p>

            <p className="text-xs text-sky-400 font-semibold tracking-wide">
              Kết nối tri thức, kiến tạo tương lai.
            </p>
          </div>

          {/* Col 2: Sản phẩm */}
          <div>
            <h4 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
              Sản phẩm
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link href="#overview" className="hover:text-white transition-colors">
                  Tổng quan
                </Link>
              </li>
              <li>
                <Link href="#how-it-works" className="hover:text-white transition-colors">
                  Quy trình
                </Link>
              </li>
              <li>
                <Link href="#features" className="hover:text-white transition-colors">
                  Tính năng
                </Link>
              </li>
              <li>
                <Link href="#roles" className="hover:text-white transition-colors">
                  Vai trò
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 3: Tài khoản */}
          <div>
            <h4 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
              Tài khoản
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link href="/login" className="hover:text-white transition-colors">
                  Đăng nhập
                </Link>
              </li>
              <li>
                <Link href="/register" className="hover:text-white transition-colors">
                  Đăng ký tài khoản
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 4: Pháp lý */}
          <div>
            <h4 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
              Pháp lý
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link href="/terms" className="hover:text-white transition-colors">
                  Điều khoản sử dụng
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="hover:text-white transition-colors">
                  Chính sách bảo vệ dữ liệu cá nhân
                </Link>
              </li>
              <li>
                <Link href="/privacy#quyen" className="hover:text-white transition-colors">
                  Quyền của người dùng
                </Link>
              </li>
              <li>
                <Link href="/privacy#lien-he" className="hover:text-white transition-colors">
                  Liên hệ hỗ trợ
                </Link>
              </li>
            </ul>
          </div>

        </div>

        {/* Bottom Bar: Copyright & Socials */}
        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <p>© 2026 EduHub. All rights reserved. Đồ án Tiểu Luận Chuyên Ngành (TLCN).</p>

        </div>

      </div>
    </footer>
  );
}
