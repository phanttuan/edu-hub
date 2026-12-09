import React from 'react';
import type { Metadata } from 'next';
import { LanguageSwitch } from '@/lib/i18n';
import { dictionaryOf, getRequestLocale } from '@/lib/i18n/server';
import { NOINDEX } from '@/lib/seo';
import AccessDenied from '../components/common/AccessDenied';

export async function generateMetadata(): Promise<Metadata> {
  const dict = dictionaryOf(await getRequestLocale());
  return { title: dict.errors.forbiddenPageTitle, robots: NOINDEX };
}

/** Cùng khung với trang 404 (app/not-found.tsx): nền ứng dụng, thẻ ở giữa, nút đổi ngôn ngữ ở góc phải */
export default function ForbiddenPage() {
  return (
    <main className="relative grid min-h-screen place-items-center bg-app px-4 py-16">
      <div className="absolute right-4 top-4">
        <LanguageSwitch />
      </div>
      <AccessDenied />
    </main>
  );
}
