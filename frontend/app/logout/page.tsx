"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { logoutUser } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

export default function LogoutPage() {
  const router = useRouter();
  const { t } = useI18n();

  useEffect(() => {
    let isMounted = true;

    async function performLogout() {
      try {
        await logoutUser();
      } finally {
        if (isMounted) {
          router.replace("/login");
        }
      }
    }

    performLogout();

    return () => {
      isMounted = false;
    };
  }, [router]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-900 text-white selection:bg-brand">
      <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mb-4" />
      <p className="text-sm font-medium text-slate-300">{t("logoutPage.signingOut")}</p>
    </div>
  );
}
