"use client";

import AdminShell from "./components/AdminShell";
import { ErrorCard } from "@/app/components/common/AreaFallbacks";
import { useI18n } from "@/lib/i18n";

export default function AdminAreaError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();
  return (
    <AdminShell activeId="">
      <ErrorCard error={error} reset={reset} backHref="/admin" backLabel={t("common.backToOverview")} />
    </AdminShell>
  );
}
