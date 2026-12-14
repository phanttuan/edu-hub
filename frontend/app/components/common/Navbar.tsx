"use client";

import React, { useEffect, useState, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  Menu,
  X,
  ChevronDown,
  LogOut,
  LayoutDashboard,
  User as UserIcon,
} from "lucide-react";
import { logoutUser } from "@/lib/auth";
import { LanguageSwitch, useI18n, useLocalizedHref } from "@/lib/i18n";
import { handleLogoClick } from "@/lib/smooth-scroll";

interface CurrentUser {
  id?: string | number;
  email?: string;
  fullName?: string;
  role?: string;
  avatarUrl?: string;
}

export default function Navbar({ forceSolid = false }: { forceSolid?: boolean } = {}) {
  const { t } = useI18n();
  const lh = useLocalizedHref();
  const pathname = usePathname();
  const isAuthRoute =
    pathname === "/login" || pathname === "/register" || pathname === "/logout";

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const shouldShowUser = !isAuthRoute && !!currentUser;

  const navLinks = [
    { label: t("nav.overview"), href: lh("/#overview") },
    { label: t("nav.workflow"), href: lh("/#how-it-works") },
    { label: t("nav.features"), href: lh("/#features") },
    { label: t("nav.roles"), href: lh("/#roles") },
    { label: t("nav.guide"), href: lh("/guide") },
  ];

  useEffect(() => {
    let cancelled = false;
    const apply = (u: CurrentUser | null) => {
      if (!cancelled) setCurrentUser(u);
    };

    queueMicrotask(() => {
      if (isAuthRoute) {
        apply(null);
        return;
      }

      try {
        const raw = localStorage.getItem("user");
        if (raw) {
          apply(JSON.parse(raw));
        } else {
          apply(null);
        }
      } catch {
        apply(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isAuthRoute]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    let ticking = false;
    const update = () => {
      ticking = false;
      setScrolled(window.scrollY > 16);
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const solid = forceSolid || scrolled || mobileMenuOpen;

  let roleLabel = t("roles.STUDENT");
  let dashboardHref = "/student";
  let profileHref: string | null = "/student/profile";

  if (currentUser?.role === "ADMIN") {
    roleLabel = t("roles.ADMIN");
    dashboardHref = "/admin";
    profileHref = null;
  } else if (currentUser?.role === "TEACHER") {
    roleLabel = t("roles.TEACHER");
    dashboardHref = "/teacher";
    profileHref = "/teacher/profile";
  }

  return (
    <header className="fixed top-0 z-50 w-full border-0">
      <div
        aria-hidden="true"
        className={`absolute inset-0 bg-white shadow-[0_8px_30px_rgba(2,6,23,0.08)] transition-opacity duration-500 ease-out will-change-[opacity] ${
          solid ? "opacity-100" : "opacity-0"
        }`}
      />

      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="relative flex items-center justify-between h-16">
          <Link
            href={lh("/")}
            onClick={(e) => handleLogoClick(e, pathname)}
            className="flex items-center shrink-0 z-10"
            aria-label={t("common.backHome")}
          >
            <Image
              src="/images/logo.webp"
              alt="EduHub"
              width={150}
              height={40}
              priority
              className={`h-8 w-auto object-contain transition-all duration-500 ${
                solid ? "" : "brightness-0 invert"
              }`}
            />
          </Link>

          <nav className="hidden lg:flex items-center gap-8 absolute left-1/2 -translate-x-1/2">
            {navLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`text-sm font-medium transition-colors duration-500 whitespace-nowrap ${
                  solid ? "text-slate-600 hover:text-brand" : "text-white/85 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="hidden lg:flex items-center gap-2.5 z-10">
            <LanguageSwitch solid={solid} />

            {shouldShowUser ? (
              <div ref={profileRef} className="relative">
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((prev) => !prev)}
                  className={`flex items-center gap-2 py-1 pl-1 pr-2.5 rounded-full border transition-all cursor-pointer shadow-xs ${
                    solid
                      ? "border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-800"
                      : "border-white/20 bg-white/10 hover:bg-white/20 text-white"
                  }`}
                >
                  {currentUser?.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={currentUser.avatarUrl}
                      alt={currentUser.fullName || "Avatar"}
                      className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-200"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-brand text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
                      {currentUser?.fullName ? currentUser.fullName.charAt(0).toUpperCase() : "U"}
                    </div>
                  )}
                  <span className="text-xs sm:text-sm font-semibold max-w-[120px] sm:max-w-[160px] truncate">
                    {currentUser?.fullName || t("roles.accountFallback")}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      profileMenuOpen ? "rotate-180" : ""
                    } ${solid ? "text-slate-400" : "text-white/70"}`}
                  />
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 top-[calc(100%+8px)] w-64 origin-top-right bg-white rounded-2xl border border-slate-200/90 shadow-xl shadow-slate-900/10 py-2 z-50 animate-[confirmPop_180ms_cubic-bezier(0.16,1,0.3,1)] text-left">
                    <div className="px-4 py-2.5 border-b border-slate-100 flex items-center gap-3">
                      {currentUser?.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={currentUser.avatarUrl}
                          alt={currentUser.fullName || "Avatar"}
                          className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-brand text-white font-bold text-sm flex items-center justify-center shrink-0">
                          {currentUser?.fullName ? currentUser.fullName.charAt(0).toUpperCase() : "U"}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {currentUser?.fullName || t("roles.userFallback")}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {currentUser?.email || ""}
                        </div>
                        <div className="mt-1">
                          <span className="inline-block px-2 py-0.5 rounded-full bg-brand-soft text-brand-hover text-[10px] font-bold border border-brand/40/80">
                            {roleLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="py-1">
                      <Link
                        href={dashboardHref}
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-2.5 px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-brand transition-colors"
                      >
                        <LayoutDashboard className="w-4 h-4 text-slate-400" />
                        <span>{t("nav.overview")}</span>
                      </Link>
                      {profileHref && (
                        <Link
                          href={profileHref}
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex items-center gap-2.5 px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-brand transition-colors"
                        >
                          <UserIcon className="w-4 h-4 text-slate-400" />
                          <span>{t("nav.profile")}</span>
                        </Link>
                      )}
                    </div>

                    <div className="pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={async () => {
                          await logoutUser();
                          setCurrentUser(null);
                          setProfileMenuOpen(false);
                          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                          window.location.href = "/login";
                        }}
                        className="w-full flex items-center gap-2.5 px-4 py-2 text-xs sm:text-sm font-medium text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer text-left"
                      >
                        <LogOut className="w-4 h-4 text-rose-500" />
                        <span>{t("nav.logout")}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                {pathname !== "/login" && (
                  <Link
                    href={lh("/login")}
                    className={`px-5 py-2 text-sm font-semibold rounded-full transition-colors duration-500 ${
                      solid
                        ? "text-slate-700 bg-white hover:bg-slate-50 border border-slate-200"
                        : "text-slate-900 bg-white hover:bg-slate-100"
                    }`}
                  >
                    {t("nav.login")}
                  </Link>
                )}

                {pathname !== "/register" && (
                  <Link
                    href={lh("/register")}
                    className="px-5 py-2 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-full transition-colors duration-500 shadow-md shadow-brand/30"
                  >
                    {t("nav.register")}
                  </Link>
                )}
              </>
            )}
          </div>

          <div className="flex lg:hidden items-center gap-2 z-10">
            <LanguageSwitch solid={solid} />
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={t("common.openMenu")}
              className={`p-2 rounded-lg transition-colors duration-500 ${
                solid ? "text-slate-600 hover:bg-slate-100" : "text-white hover:bg-white/15"
              }`}
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="relative lg:hidden bg-white px-4 pt-2 pb-6 space-y-3 shadow-[0_16px_40px_rgba(2,6,23,0.12)]">
          <nav className="flex flex-col space-y-1">
            {navLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2.5 text-[15px] font-medium text-slate-700 hover:bg-brand-soft hover:text-brand rounded-lg"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="pt-4 border-t border-slate-100 flex flex-col gap-2">
            {shouldShowUser ? (
              <>
                <div className="flex items-center gap-3 px-3 py-2 bg-slate-50 rounded-xl mb-1">
                  {currentUser?.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={currentUser.avatarUrl}
                      alt={currentUser.fullName || "Avatar"}
                      className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-200"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-brand text-white font-bold text-xs flex items-center justify-center shrink-0">
                      {currentUser?.fullName ? currentUser.fullName.charAt(0).toUpperCase() : "U"}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 text-left">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {currentUser?.fullName || t("roles.userFallback")}
                    </div>
                    <div className="text-xs text-slate-500">{roleLabel}</div>
                  </div>
                </div>

                <Link
                  href={dashboardHref}
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-full text-center py-2.5 text-sm font-semibold text-slate-700 border border-slate-200 rounded-full"
                >
                  {t("nav.overview")}
                </Link>

                {profileHref && (
                  <Link
                    href={profileHref}
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-full text-center py-2.5 text-sm font-semibold text-slate-700 border border-slate-200 rounded-full"
                  >
                    {t("nav.profile")}
                  </Link>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    await logoutUser();
                    setCurrentUser(null);
                    setMobileMenuOpen(false);
                    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                    window.location.href = "/login";
                  }}
                  className="w-full text-center py-2.5 text-sm font-semibold text-rose-600 border border-rose-200 hover:bg-rose-50 rounded-full cursor-pointer"
                >
                  {t("nav.logout")}
                </button>
              </>
            ) : (
              <>
                {pathname !== "/login" && (
                  <Link
                    href={lh("/login")}
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-full text-center py-2.5 text-sm font-semibold text-slate-700 border border-slate-200 rounded-full"
                  >
                    {t("nav.login")}
                  </Link>
                )}
                {pathname !== "/register" && (
                  <Link
                    href={lh("/register")}
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-full text-center py-2.5 text-sm font-semibold text-white bg-brand rounded-full shadow-sm shadow-brand/30"
                  >
                    {t("nav.register")}
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
