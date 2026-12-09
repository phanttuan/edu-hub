"use client";

import React, { useState, Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Mail,
  Lock,
  User,
  GraduationCap,
  BookOpenCheck,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import Navbar from "../components/common/Navbar";
import { toast } from "@/components/ui/Toast";
import { GoogleAuthButton } from "../components/common/GoogleAuthButton";
import TurnstileWidget, { isTurnstileEnabled } from "../components/common/TurnstileWidget";
import { useI18n, useLocalizedHref } from "@/lib/i18n";
import styles from "./register.module.css";
import PasswordStrength from "./_components/PasswordStrength";
import RegisterField from "./_components/RegisterField";
import RegisterOtpStep from "./_components/RegisterOtpStep";
import RegisterSuccessDialog from "./_components/RegisterSuccessDialog";

type RoleKey = "TEACHER" | "STUDENT";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";

function RegisterFormContent() {
  const { t } = useI18n();
  const lh = useLocalizedHref();
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialRoleParam = searchParams.get("role")?.toUpperCase();
  const hasPresetRole = initialRoleParam === "TEACHER" || initialRoleParam === "STUDENT";
  const [role, setRole] = useState<RoleKey>(
    initialRoleParam === "TEACHER" ? "TEACHER" : "STUDENT",
  );

  const signupRoles = {
    STUDENT: { label: t("roles.STUDENT"), icon: BookOpenCheck, description: t("register.studentDesc") },
    TEACHER: { label: t("roles.TEACHER"), icon: GraduationCap, description: t("register.teacherDesc") },
  } as const;

  const [step, setStep] = useState<"role" | "form" | "otp">(hasPresetRole ? "form" : "role");

  const handleSelectRole = (nextRole: RoleKey) => {
    setRole(nextRole);
    setErrorMessage(null);
    setSuggestLogin(false);
    setStep("form");
  };

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [suggestLogin, setSuggestLogin] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
    acceptTerms?: string;
  }>({});

  const [isLoading, setIsLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  // Thời gian chờ gửi lại / hạn mã do máy chủ trả về khi đăng ký — bước OTP tự đếm ngược từ đây
  const [otpTiming, setOtpTiming] = useState({ cooldown: 60, expiry: 300 });
  const [successModalOpen, setSuccessModalOpen] = useState(false);

  const handleFieldChange = (field: keyof typeof fieldErrors) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    setErrorMessage(null);
    setSuggestLogin(false);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuggestLogin(false);

    const errors: typeof fieldErrors = {};
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedName || trimmedName.length < 2) {
      errors.fullName = t("register.fullNameMin");
    }

    if (!trimmedEmail) {
      errors.email = t("register.emailRequired");
    } else {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(trimmedEmail)) {
        errors.email = t("register.emailInvalid");
      }
    }

    if (!password) {
      errors.password = t("register.passwordRequired");
    } else if (password.length < 8) {
      errors.password = t("register.passwordMin");
    } else if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(password)) {
      errors.password = t("register.passwordComplexity");
    }

    if (!confirmPassword) {
      errors.confirmPassword = t("register.confirmRequired");
    } else if (password !== confirmPassword) {
      errors.confirmPassword = t("register.confirmMismatch");
    }

    if (!acceptTerms) {
      errors.acceptTerms = t("register.termsRequiredError");
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    if (isTurnstileEnabled && !turnstileToken) {
      setErrorMessage(t("turnstile.required"));
      return;
    }

    setFieldErrors({});
    setIsLoading(true);

    try {
      const response = await fetch(`${API_BASE_URL}/auth/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fullName: trimmedName,
          email: trimmedEmail,
          password,
          role,
          ...(turnstileToken ? { turnstileToken } : {}),
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        if (result.errors && typeof result.errors === "object") {
          setFieldErrors(result.errors);
        }
        const msg = result.message || t("register.registerFailed");
        const isAlreadyRegistered =
          response.status === 409 ||
          msg.includes("đã được sử dụng") ||
          msg.includes("đã tồn tại") ||
          msg.includes("đã được đăng ký");

        setErrorMessage(msg);
        setSuggestLogin(isAlreadyRegistered || msg.includes("đăng nhập"));

        toast.error(
          isAlreadyRegistered ? t("register.accountExistsTitle") : t("register.registerFailedTitle"),
          msg,
        );
        setTurnstileResetKey((k) => k + 1);
        setIsLoading(false);
        return;
      }

      setIsLoading(false);
      setStep("otp");
      setOtpTiming({
        cooldown: result.data?.cooldownSeconds || 60,
        expiry: result.data?.expiresInSeconds || 300,
      });
      toast.info(t("register.otpSentTitle"), t("register.otpSentMsg", { email }));
    } catch {
      const networkError = t("errors.networkUnreachable");
      setErrorMessage(networkError);
      toast.error(t("login.connectionErrorTitle"), networkError);
      setTurnstileResetKey((k) => k + 1);
      setIsLoading(false);
    }
  };

  const continueAfterRegister = () => {
    toast.flash(
      "success",
      t("register.welcomeFlashTitle"),
      t("register.welcomeFlashMsg", { name: fullName }),
      {
        icon: "register",
        badge: role === "TEACHER" ? t("roles.TEACHER") : t("roles.STUDENT"),
      },
    );
    router.push(role === "TEACHER" ? "/teacher" : "/student");
  };

  return (
    <div className="relative min-h-dvh flex flex-col pt-16 selection:bg-brand selection:text-white">
      <Navbar forceSolid={true} />

      <div className="fixed inset-0 z-0">
        <Image
          src="/images/background_login.webp"
          alt={t("register.bgAlt")}
          fill
          priority
          quality={100}
          className="object-cover object-center"
        />
        <div className="absolute inset-0 bg-slate-900/35 backdrop-blur-[2px]" />
      </div>

      <main className={`relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-3 ${step === "form" ? styles.formMain : ""}`}>
        <div className={`w-full ${step === "role" ? "max-w-[640px] px-7 py-6 sm:px-11 sm:py-7" : "max-w-2xl px-7 py-5 sm:px-10 sm:py-6"} bg-white/95 backdrop-blur-xl rounded-3xl shadow-[0_20px_50px_rgba(15,23,42,0.2)] border border-white/80 transition-all duration-300 overflow-hidden ${step === "form" ? styles.formCard : ""}`}>
          {step === "role" && (
            <div>
              <div className="text-center">
                <div className="flex justify-center mb-2">
                  <Link href={lh("/")} className="inline-block transition-transform hover:scale-105 duration-200" title={t("register.homeLinkTitle")}>
                    <Image
                      src="/images/logo.webp"
                      alt={t("common.appName")}
                      width={140}
                      height={36}
                      priority
                      className="h-8 w-auto object-contain"
                    />
                  </Link>
                </div>
                <h1 className="text-2xl sm:text-[26px] font-bold text-slate-900 tracking-tight leading-snug">
                  {t("register.roleStepHeading")}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 mt-1 text-balance">
                  {t("register.roleStepSubtitle")}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6">
                {(["STUDENT", "TEACHER"] as const).map((value) => {
                  const { icon: Icon, label, description } = signupRoles[value];
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => handleSelectRole(value)}
                      className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition-all hover:border-brand hover:bg-brand-soft/35 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand cursor-pointer"
                    >
                      <div>
                        <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-700 transition-colors group-hover:bg-brand group-hover:text-white">
                          <Icon aria-hidden="true" className="h-5 w-5" />
                        </span>
                        <h2 className="mt-4 text-base font-bold text-slate-900">
                          {label}
                        </h2>
                        <p className="mt-1.5 text-xs sm:text-[13px] leading-relaxed text-slate-600">
                          {description}
                        </p>
                      </div>

                      <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between text-xs sm:text-[13px] font-semibold text-brand">
                        <span>{t("register.continueAsRole", { role: label })}</span>
                        <ArrowRight aria-hidden="true" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 text-center text-xs sm:text-sm text-slate-500">
                {t("register.haveAccount")}{" "}
                <Link
                  href={lh("/login")}
                  className="font-semibold text-brand hover:text-brand-hover hover:underline"
                >
                  {t("register.loginLink")}
                </Link>
              </div>
            </div>
          )}

          {step === "form" && (
            <>
              <div className={`flex items-center justify-between gap-3 mb-1.5 ${styles.roleBar}`}>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setSuggestLogin(false);
                    setStep("role");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 -ml-2 text-xs sm:text-[13px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                  <span>{t("register.changeRole")}</span>
                </button>

                {(() => {
                  const SelectedIcon = signupRoles[role].icon;
                  return (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/20 bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">
                      <SelectedIcon aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>
                        {t("register.selectedRolePrefix")} {signupRoles[role].label}
                      </span>
                    </span>
                  );
                })()}
              </div>

              <div className={`text-center mb-2.5 ${styles.formHeader}`}>
                <div className={`flex justify-center mb-1 ${styles.cardLogo}`}>
                  <Link href={lh("/")} className="inline-block transition-transform hover:scale-105 duration-200" title={t("register.homeLinkTitle")}>
                    <Image
                      src="/images/logo.webp"
                      alt={t("common.appName")}
                      width={140}
                      height={36}
                      priority
                      className="h-7 w-auto object-contain"
                    />
                  </Link>
                </div>
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight leading-snug">
                  {t("register.heading")}
                </h1>
                <p className={`text-xs sm:text-sm text-slate-500 mt-0.5 ${styles.intro}`}>
                  {signupRoles[role].description}
                </p>
              </div>

              {errorMessage && (
                <div className="mb-3 p-3 rounded-2xl border bg-rose-50 border-rose-200 text-rose-700 text-xs sm:text-sm flex items-center justify-between gap-3 animate-fadeIn">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <div className="leading-relaxed">{errorMessage}</div>
                  </div>
                  {(suggestLogin ||
                    errorMessage.includes("đăng nhập") ||
                    errorMessage.includes("sử dụng") ||
                    errorMessage.includes("tồn tại") ||
                    errorMessage.includes("đã được đăng ký")) && (
                    <Link
                      href={`/login${email ? `?email=${encodeURIComponent(email)}` : ""}`}
                      className="shrink-0 px-3.5 py-1.5 bg-brand hover:bg-brand-hover text-white font-semibold text-xs rounded-xl transition-all shadow-sm shadow-brand/20 active:scale-95 whitespace-nowrap"
                    >
                      {t("register.loginNow")}
                    </Link>
                  )}
                </div>
              )}

              <form onSubmit={handleRegisterSubmit} noValidate>
                <div className={`grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3 ${styles.fields}`}>
                  <RegisterField
                    id="fullname"
                    label={t("register.fullNameLabel")}
                    icon={User}
                    value={fullName}
                    onChange={(v) => {
                      setFullName(v);
                      handleFieldChange("fullName");
                    }}
                    error={fieldErrors.fullName}
                    placeholder={t("register.fullNamePlaceholder")}
                    autoComplete="name"
                  />
                  <RegisterField
                    id="email"
                    type="email"
                    label={t("register.emailLabel")}
                    icon={Mail}
                    value={email}
                    onChange={(v) => {
                      setEmail(v);
                      handleFieldChange("email");
                    }}
                    error={fieldErrors.email}
                    placeholder={t("register.emailPlaceholder")}
                    autoComplete="email"
                  />
                  <RegisterField
                    id="password"
                    type="password"
                    label={t("register.passwordLabel")}
                    icon={Lock}
                    value={password}
                    onChange={(v) => {
                      setPassword(v);
                      handleFieldChange("password");
                    }}
                    error={fieldErrors.password}
                    placeholder={t("register.passwordPlaceholder")}
                    autoComplete="new-password"
                    aside={<PasswordStrength password={password} />}
                  />
                  <RegisterField
                    id="confirm-password"
                    type="password"
                    label={t("register.confirmPasswordLabel")}
                    icon={Lock}
                    value={confirmPassword}
                    onChange={(v) => {
                      setConfirmPassword(v);
                      handleFieldChange("confirmPassword");
                    }}
                    error={fieldErrors.confirmPassword}
                    placeholder={t("register.confirmPasswordPlaceholder")}
                    autoComplete="new-password"
                  />
                </div>

                <div className={`pt-2 ${styles.terms}`}>
                  <label
                    className={`-mx-2.5 flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 cursor-pointer select-none ring-1 transition-colors ${
                      fieldErrors.acceptTerms ? "bg-rose-50 ring-rose-200" : "ring-transparent hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={acceptTerms}
                      onChange={(e) => {
                        setAcceptTerms(e.target.checked);
                        handleFieldChange("acceptTerms");
                      }}
                      aria-invalid={!!fieldErrors.acceptTerms}
                      className={`w-4 h-4 shrink-0 rounded text-brand focus:ring-brand transition-colors cursor-pointer ${
                        fieldErrors.acceptTerms ? "border-rose-500" : "border-slate-300"
                      }`}
                    />
                    <span
                      className={`text-xs sm:text-[13px] leading-normal ${
                        fieldErrors.acceptTerms ? "text-rose-700" : "text-slate-600"
                      }`}
                    >
                      {fieldErrors.acceptTerms ? t("register.termsErrorPrefix") : t("register.termsNormalPrefix")}
                      <Link href={lh("/terms")} target="_blank" rel="noopener" className="font-medium text-brand hover:underline">
                        {t("legal.common.termsLabel")}
                      </Link>
                      {t("register.termsAnd")}
                      <Link href={lh("/privacy")} target="_blank" rel="noopener" className="font-medium text-brand hover:underline">
                        {t("legal.common.privacyLabel")}
                      </Link>
                      .
                    </span>
                  </label>
                </div>

                <TurnstileWidget
                  action="register"
                  resetKey={turnstileResetKey}
                  onToken={(token) => {
                    setTurnstileToken(token);
                    if (token) setErrorMessage(null);
                  }}
                  className={`mt-2 ${styles.turnstile}`}
                />

                <button
                  type="submit"
                  disabled={isLoading || (isTurnstileEnabled && !turnstileToken)}
                  className={`w-full py-2.5 px-4 rounded-xl bg-brand hover:bg-brand-hover text-white font-semibold text-sm sm:text-[15px] shadow-md shadow-brand/25 transition-all duration-200 flex items-center justify-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed mt-2.5 active:scale-[0.99] ${styles.submitBtn}`}
                >
                  {isLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin mr-2" />
                      <span>{t("register.submitting")}</span>
                    </>
                  ) : (
                    <span>{t("register.submit")}</span>
                  )}
                </button>
              </form>

              <div className={`flex items-center my-2 ${styles.divider}`}>
                <div className="flex-1 border-t border-slate-200" />
                <span className="px-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  {t("register.or")}
                </span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              <div>
                <GoogleAuthButton
                  mode="register"
                  role={role}
                  onError={(msg) => setErrorMessage(msg)}
                  onSuccess={(userData) => {
                    setEmail(userData.email);
                    setFullName(userData.fullName);
                    setRole(userData.role as RoleKey);
                    setSuccessModalOpen(true);
                    toast.registerSuccess(userData.fullName);
                  }}
                />
              </div>

              <div className={`mt-2 pt-2 border-t border-slate-100 text-center text-xs sm:text-sm text-slate-500 ${styles.signIn}`}>
                {t("register.haveAccount")}{" "}
                <Link
                  href={lh("/login")}
                  className="font-semibold text-brand hover:text-brand-hover hover:underline"
                >
                  {t("register.loginLink")}
                </Link>
              </div>
            </>
          )}

          {step === "otp" && (
            <RegisterOtpStep
              email={email}
              fullName={fullName}
              initialCooldown={otpTiming.cooldown}
              initialExpiry={otpTiming.expiry}
              onBack={() => setStep("form")}
              onVerified={() => setSuccessModalOpen(true)}
            />
          )}
        </div>
      </main>

      <RegisterSuccessDialog open={successModalOpen} email={email} role={role} onContinue={continueAfterRegister} />
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-900">
          <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <RegisterFormContent />
    </Suspense>
  );
}
