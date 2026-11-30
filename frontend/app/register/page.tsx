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
} from "lucide-react";
import Navbar from "../components/common/Navbar";
import { toast } from "@/components/ui/Toast";
import { GoogleAuthButton } from "../components/common/GoogleAuthButton";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";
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
  usePageTitle(t("register.pageTitle"));
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialRoleParam = searchParams.get("role")?.toUpperCase();
  const [role, setRole] = useState<RoleKey>(
    initialRoleParam === "TEACHER" ? "TEACHER" : "STUDENT",
  );

  const signupRoles = {
    STUDENT: { label: t("roles.STUDENT"), icon: BookOpenCheck, description: t("register.studentDesc") },
    TEACHER: { label: t("roles.TEACHER"), icon: GraduationCap, description: t("register.teacherDesc") },
  } as const;

  const [step, setStep] = useState<"form" | "otp">("form");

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

      <main className={`relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-2.5 sm:py-3 ${step === "form" ? styles.formMain : ""}`}>
        <div className={`w-full max-w-[700px] bg-white/95 backdrop-blur-xl rounded-3xl shadow-[0_20px_50px_rgba(15,23,42,0.2)] border border-white/80 px-8 py-6 sm:px-11 sm:py-6.5 transition-all duration-300 overflow-hidden ${step === "form" ? styles.formCard : ""}`}>
          {step === "form" && (
            <>
              <div className={`text-center mb-3 sm:mb-3.5 ${styles.formHeader}`}>
                <div className={`flex justify-center mb-1.5 ${styles.cardLogo}`}>
                  <Link href="/" className="inline-block transition-transform hover:scale-105 duration-200" title={t("register.homeLinkTitle")}>
                    <Image
                      src="/images/logo.webp"
                      alt={t("common.appName")}
                      width={140}
                      height={36}
                      priority
                      className="h-7.5 sm:h-8 w-auto object-contain"
                    />
                  </Link>
                </div>
                <h1 className="text-2xl sm:text-[25px] font-bold text-slate-900 tracking-tight leading-snug">
                  {t("register.heading")}
                </h1>
                <p className={`text-xs sm:text-sm text-slate-500 mt-0.5 ${styles.intro}`}>
                  {t("register.subtitle")}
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

              <div className={`mb-3.5 sm:mb-4 ${styles.rolePicker}`}>
                <fieldset className="min-w-0">
                  <legend className="sr-only">{t("register.roleLegend")}</legend>
                  <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-slate-100/90 rounded-2xl">
                    {(["STUDENT", "TEACHER"] as const).map((value) => {
                      const { icon: Icon, label } = signupRoles[value];
                      return (
                        <label key={value} className="relative min-w-0 cursor-pointer">
                          <input
                            type="radio"
                            name="signup-role"
                            value={value}
                            checked={role === value}
                            onChange={() => setRole(value)}
                            className="peer sr-only"
                          />
                          <span className="flex items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-white/60 hover:text-slate-900 peer-checked:bg-white peer-checked:text-brand peer-checked:shadow-sm peer-checked:ring-1 peer-checked:ring-brand/25 peer-checked:ring-inset peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand sm:text-sm">
                            <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                            {label}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                <p aria-live="polite" className={`mt-2 text-center text-xs text-slate-600 leading-relaxed ${styles.roleHint}`}>
                  {signupRoles[role].description}
                </p>
              </div>

              <form onSubmit={handleRegisterSubmit} noValidate>
                <div className={`grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 ${styles.fields}`}>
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

                <div className={`pt-2.5 ${styles.terms}`}>
                  <label
                    className={`-mx-2.5 flex items-center gap-2.5 rounded-xl px-2.5 py-2 cursor-pointer select-none ring-1 transition-colors ${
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
                      <Link href="/terms" target="_blank" rel="noopener" className="font-medium text-brand hover:underline">
                        {t("legal.common.termsLabel")}
                      </Link>
                      {t("register.termsAnd")}
                      <Link href="/privacy" target="_blank" rel="noopener" className="font-medium text-brand hover:underline">
                        {t("legal.common.privacyLabel")}
                      </Link>
                      .
                    </span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-2.5 px-4 rounded-xl bg-brand hover:bg-brand-hover text-white font-semibold text-sm sm:text-base shadow-md shadow-brand/25 transition-all duration-200 flex items-center justify-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed mt-2.5 active:scale-[0.99]"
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

              <div className={`flex items-center my-3 ${styles.divider}`}>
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

              <div className={`mt-2.5 pt-2.5 border-t border-slate-100 text-center text-xs sm:text-sm text-slate-500 ${styles.signIn}`}>
                {t("register.haveAccount")}{" "}
                <Link
                  href="/login"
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
