"use client";

import React, { useState, useEffect, useRef, Suspense, useMemo } from "react";
import Link from "next/link";
import FieldError from "../components/common/FieldError";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  User,
  GraduationCap,
  BookOpenCheck,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  Clock,
  ArrowLeft,
} from "lucide-react";
import Navbar from "../components/common/Navbar";
import { toast } from "../components/common/Toast";
import { saveAuthSession } from "@/lib/auth";
import { GoogleAuthButton } from "../components/common/GoogleAuthButton";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";
import styles from "./register.module.css";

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
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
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

  const [otpDigits, setOtpDigits] = useState(["", "", "", "", "", ""]);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(60);
  const [expirySeconds, setExpirySeconds] = useState(300);
  const [isResending, setIsResending] = useState(false);
  const [successModalOpen, setSuccessModalOpen] = useState(false);

  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (step === "otp") {
      timer = setInterval(() => {
        setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
        setExpirySeconds((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [step]);

  useEffect(() => {
    if (step === "otp") {
      setTimeout(() => {
        otpInputRefs.current[0]?.focus();
      }, 200);
    }
  }, [step]);

  const passwordStrength = useMemo(() => {
    if (!password) return { score: 0, label: "", color: "bg-slate-200" };
    let score = 0;
    if (password.length >= 8) score += 1;
    if (/[A-Z]/.test(password)) score += 1;
    if (/[0-9]/.test(password)) score += 1;
    if (/[^A-Za-z0-9]/.test(password)) score += 1;

    switch (score) {
      case 1:
        return { score: 1, label: t("profile.strengthWeak"), color: "bg-rose-500" };
      case 2:
        return { score: 2, label: t("profile.strengthFair"), color: "bg-amber-500" };
      case 3:
        return { score: 3, label: t("profile.strengthGood"), color: "bg-blue-500" };
      case 4:
        return { score: 4, label: t("profile.strengthStrong"), color: "bg-emerald-500" };
      default:
        return { score: 1, label: t("profile.strengthWeak"), color: "bg-rose-500" };
    }
  }, [password, t]);

  const handleFieldChange = (field: keyof typeof fieldErrors) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    setErrorMessage(null);
    setSuggestLogin(false);
  };

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remSecs = secs % 60;
    return `${mins.toString().padStart(2, "0")}:${remSecs.toString().padStart(2, "0")}`;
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
      setResendCooldown(result.data?.cooldownSeconds || 60);
      setExpirySeconds(result.data?.expiresInSeconds || 300);
      setOtpError(null);
      toast.info(t("register.otpSentTitle"), t("register.otpSentMsg", { email }));
    } catch {
      const networkError = t("errors.networkUnreachable");
      setErrorMessage(networkError);
      toast.error(t("login.connectionErrorTitle"), networkError);
      setIsLoading(false);
    }
  };

  const handleOtpDigitChange = (index: number, val: string) => {
    setOtpError(null);

    if (val.length > 1) {
      const pasted = val.replace(/\D/g, "").slice(0, 6);
      if (pasted) {
        const newDigits = [...otpDigits];
        for (let i = 0; i < 6; i++) {
          newDigits[i] = pasted[i] || "";
        }
        setOtpDigits(newDigits);
        const nextIndex = Math.min(pasted.length, 5);
        otpInputRefs.current[nextIndex]?.focus();
        return;
      }
    }

    const singleDigit = val.replace(/\D/g, "").slice(-1);
    const newDigits = [...otpDigits];
    newDigits[index] = singleDigit;
    setOtpDigits(newDigits);

    if (singleDigit && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === "Backspace" && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const triggerVerifyOtp = async (codeToVerify?: string) => {
    const code = codeToVerify || otpDigits.join("");
    if (code.length !== 6) {
      setOtpError(t("register.otpIncomplete"));
      return;
    }

    if (expirySeconds === 0) {
      setOtpError(t("register.otpExpired"));
      return;
    }

    setIsVerifyingOtp(true);
    setOtpError(null);

    try {
      const response = await fetch(`${API_BASE_URL}/auth/verify-otp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: code,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        const msg = result.message || t("register.otpInvalid");
        setOtpError(msg);
        toast.error(t("register.otpFailedTitle"), msg);
        setIsVerifyingOtp(false);
        return;
      }

      saveAuthSession(result.data?.tokens, result.data?.user);

      setIsVerifyingOtp(false);
      setSuccessModalOpen(true);
      toast.registerSuccess(fullName);
    } catch {
      const networkError = t("register.otpNetworkError");
      setOtpError(networkError);
      toast.error(t("login.connectionErrorTitle"), networkError);
      setIsVerifyingOtp(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isResending) return;

    setIsResending(true);
    setOtpError(null);

    try {
      const response = await fetch(`${API_BASE_URL}/auth/resend-otp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        const msg = result.message || t("register.resendFailed");
        setOtpError(msg);
        toast.error(t("register.resendErrorTitle"), msg);
        setIsResending(false);
        return;
      }

      setResendCooldown(result.data?.cooldownSeconds || 60);
      toast.success(t("register.resendSuccessTitle"), t("register.resendSuccessMsg"));
      setIsResending(false);
    } catch {
      const err = t("register.resendNetworkError");
      setOtpError(err);
      toast.error(t("register.resendErrorTitle"), err);
      setIsResending(false);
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
                      className="shrink-0 px-3.5 py-1.5 bg-brand hover:bg-blue-700 text-white font-semibold text-xs rounded-xl transition-all shadow-sm shadow-blue-600/20 active:scale-95 whitespace-nowrap"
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
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <label
                        htmlFor="fullname"
                        className="shrink-0 text-xs font-semibold text-slate-700 uppercase tracking-wide"
                      >
                        {t("register.fullNameLabel")}
                      </label>
                      <FieldError message={fieldErrors.fullName} />
                    </div>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <User className="w-4 h-4" />
                      </div>
                      <input
                        id="fullname"
                        type="text"
                        value={fullName}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          handleFieldChange("fullName");
                        }}
                        placeholder={t("register.fullNamePlaceholder")}
                        autoComplete="name"
                        className={`w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl focus:outline-none transition-all placeholder:text-slate-400 text-slate-800 ${
                          fieldErrors.fullName
                            ? "bg-rose-50/30 border border-rose-300 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                            : "bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 focus:ring-2 focus:ring-blue-600 focus:border-transparent"
                        }`}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <label
                        htmlFor="email"
                        className="shrink-0 text-xs font-semibold text-slate-700 uppercase tracking-wide"
                      >
                        {t("register.emailLabel")}
                      </label>
                      <FieldError message={fieldErrors.email} />
                    </div>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Mail className="w-4 h-4" />
                      </div>
                      <input
                        id="email"
                        type="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          handleFieldChange("email");
                        }}
                        placeholder={t("register.emailPlaceholder")}
                        autoComplete="email"
                        className={`w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl focus:outline-none transition-all placeholder:text-slate-400 text-slate-800 ${
                          fieldErrors.email
                            ? "bg-rose-50/30 border border-rose-300 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                            : "bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 focus:ring-2 focus:ring-blue-600 focus:border-transparent"
                        }`}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <label
                        htmlFor="password"
                        className="shrink-0 text-xs font-semibold text-slate-700 uppercase tracking-wide"
                      >
                        {t("register.passwordLabel")}
                      </label>
                      {fieldErrors.password ? (
                        <FieldError message={fieldErrors.password} />
                      ) : password ? (
                        <span
                          className="flex items-center gap-1.5"
                          title={t("register.strengthTooltip", { label: passwordStrength.label })}
                        >
                          <span className="grid h-1.5 w-16 grid-cols-4 gap-0.5">
                            {[1, 2, 3, 4].map((stepIdx) => (
                              <span
                                key={stepIdx}
                                className={`h-full rounded-full transition-colors ${stepIdx <= passwordStrength.score ? passwordStrength.color : "bg-slate-200"}`}
                              />
                            ))}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500">{passwordStrength.label}</span>
                        </span>
                      ) : null}
                    </div>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          handleFieldChange("password");
                        }}
                        placeholder={t("register.passwordPlaceholder")}
                        autoComplete="new-password"
                        className={`w-full pl-10 pr-10 py-2.5 text-sm rounded-xl focus:outline-none transition-all placeholder:text-slate-400 text-slate-800 ${
                          fieldErrors.password
                            ? "bg-rose-50/30 border border-rose-300 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                            : "bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 focus:ring-2 focus:ring-blue-600 focus:border-transparent"
                        }`}
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                        aria-label={showPassword ? t("common.hidePassword") : t("common.showPassword")}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <label
                        htmlFor="confirm-password"
                        className="shrink-0 text-xs font-semibold text-slate-700 uppercase tracking-wide"
                      >
                        {t("register.confirmPasswordLabel")}
                      </label>
                      <FieldError message={fieldErrors.confirmPassword} />
                    </div>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        id="confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          handleFieldChange("confirmPassword");
                        }}
                        placeholder={t("register.confirmPasswordPlaceholder")}
                        autoComplete="new-password"
                        className={`w-full pl-10 pr-10 py-2.5 text-sm rounded-xl focus:outline-none transition-all placeholder:text-slate-400 text-slate-800 ${
                          fieldErrors.confirmPassword
                            ? "bg-rose-50/30 border border-rose-300 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                            : "bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 focus:ring-2 focus:ring-blue-600 focus:border-transparent"
                        }`}
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                        aria-label={showConfirmPassword ? t("common.hidePassword") : t("common.showPassword")}
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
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
                      className={`w-4 h-4 shrink-0 rounded text-blue-600 focus:ring-blue-500 transition-colors cursor-pointer ${
                        fieldErrors.acceptTerms ? "border-rose-500" : "border-slate-300"
                      }`}
                    />
                    <span
                      className={`text-xs sm:text-[13px] leading-normal ${
                        fieldErrors.acceptTerms ? "text-rose-700" : "text-slate-600"
                      }`}
                    >
                      {fieldErrors.acceptTerms ? t("register.termsErrorPrefix") : t("register.termsNormalPrefix")}
                      <Link href="/terms" target="_blank" rel="noopener" className="font-medium text-blue-600 hover:underline">
                        {t("legal.common.termsLabel")}
                      </Link>
                      {t("register.termsAnd")}
                      <Link href="/privacy" target="_blank" rel="noopener" className="font-medium text-blue-600 hover:underline">
                        {t("legal.common.privacyLabel")}
                      </Link>
                      .
                    </span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-2.5 px-4 rounded-xl bg-brand hover:bg-blue-700 text-white font-semibold text-sm sm:text-base shadow-md shadow-blue-600/25 transition-all duration-200 flex items-center justify-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed mt-2.5 active:scale-[0.99]"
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
                <span className="px-3.5 text-xs font-semibold text-slate-400 uppercase tracking-wider">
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
                  className="font-semibold text-blue-600 hover:text-blue-700 hover:underline"
                >
                  {t("register.loginLink")}
                </Link>
              </div>
            </>
          )}

          {step === "otp" && (
            <div className="max-w-[480px] mx-auto space-y-4 animate-fadeIn py-1">
              <button
                type="button"
                onClick={() => setStep("form")}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t("register.back")}</span>
              </button>

              <div className="text-center space-y-1.5">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                  {t("register.verifyHeading")}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 max-w-sm mx-auto leading-relaxed">
                  {t("register.verifyDescPrefix")}
                  <strong className="text-slate-900 break-all">{email}</strong>
                </p>
              </div>

              {otpError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm flex items-start gap-2 animate-fadeIn">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                  <div className="leading-relaxed">{otpError}</div>
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex items-center justify-center gap-2 sm:gap-3">
                  {otpDigits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        otpInputRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={digit}
                      onChange={(e) => handleOtpDigitChange(index, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(index, e)}
                      className={`w-11 h-13 sm:w-12 sm:h-14 text-center text-xl sm:text-2xl font-extrabold rounded-xl border transition-all focus:outline-none ${
                        otpError
                          ? "border-rose-300 bg-rose-50/20 text-rose-900 focus:ring-2 focus:ring-rose-400"
                          : digit
                            ? "border-blue-600 bg-blue-50/30 text-blue-900 ring-2 ring-blue-500/20"
                            : "border-slate-200 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:border-transparent text-slate-900"
                      }`}
                    />
                  ))}
                </div>

                <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    {t("register.otpValidFor")}{" "}
                    <strong className={expirySeconds < 60 ? "text-rose-600" : "text-blue-600"}>
                      {formatTime(expirySeconds)}
                    </strong>
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => triggerVerifyOtp()}
                disabled={isVerifyingOtp || otpDigits.join("").length !== 6 || expirySeconds === 0}
                className="w-full py-2.5 sm:py-3 px-4 rounded-xl bg-brand hover:bg-blue-700 text-white font-semibold text-sm sm:text-base shadow-md shadow-blue-600/25 transition-all duration-200 flex items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99]"
              >
                {isVerifyingOtp ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin mr-2" />
                    <span>{t("register.verifying")}</span>
                  </>
                ) : (
                  <span>{t("register.verifyBtn")}</span>
                )}
              </button>

              <div className="pt-1 text-center text-xs text-slate-600 flex items-center justify-center gap-1">
                <span>{t("register.noCodeYet")}</span>
                {resendCooldown > 0 ? (
                  <span className="text-slate-400 font-medium">
                    {t("register.resendIn", { seconds: resendCooldown })}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handleResendOtp}
                    disabled={isResending}
                    className="font-semibold text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${isResending ? "animate-spin" : ""}`} />
                    <span>{isResending ? t("register.sending") : t("register.resendBtn")}</span>
                  </button>
                )}
              </div>

              <p className="text-center text-[11px] text-slate-400 leading-relaxed pt-1">
                {t("register.spamHint")}
              </p>
            </div>
          )}
        </div>
      </main>

      {successModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
          <button
            type="button"
            aria-label={t("common.close")}
            tabIndex={-1}
            onClick={continueAfterRegister}
            className="absolute inset-0 cursor-default"
          />
          <div className="relative w-full max-w-[560px] bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-10 h-10" />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-bold text-slate-900">
                {t("register.successHeading")}
              </h3>
              <div className="text-xs sm:text-sm text-slate-500 leading-relaxed px-2 sm:px-4">
                <p className="break-words">
                  {t("register.successAccountPrefix")}
                  <strong className="text-slate-900 font-semibold break-all">{email}</strong>
                </p>
                <p className="mt-1">
                  {t("register.successRolePrefix")}
                  <span className="font-semibold text-blue-600">
                    {role === "TEACHER" ? t("roles.TEACHER") : t("roles.STUDENT")}
                  </span>
                  {t("register.successRoleSuffix")}
                </p>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={continueAfterRegister}
                className="w-full py-3 px-4 text-sm font-semibold rounded-xl bg-brand text-white hover:bg-blue-700 shadow-md shadow-blue-600/25 flex items-center justify-center gap-2 cursor-pointer transition-all hover:shadow-lg hover:shadow-blue-600/30"
              >
                <span>{t("register.continueExplore")}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-900">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <RegisterFormContent />
    </Suspense>
  );
}
