"use client";

import Link from "next/link";
import { GraduationCap, Lock, PenLine } from "lucide-react";
import LegalDocument, { ContactLine, type LegalHighlight, type LegalSection } from "../components/legal/LegalDocument";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";

export default function TermsContent() {
  const { t } = useI18n();
  usePageTitle(t("legal.terms.title"));

  const privacyLink = (
    <Link href="/privacy" className="font-semibold text-blue-600 hover:underline">
      {t("legal.common.privacyLabel")}
    </Link>
  );

  const highlights: LegalHighlight[] = [
    { icon: Lock, title: t("legal.terms.h1Title"), text: t("legal.terms.h1Text") },
    { icon: PenLine, title: t("legal.terms.h2Title"), text: t("legal.terms.h2Text") },
    { icon: GraduationCap, title: t("legal.terms.h3Title"), text: t("legal.terms.h3Text") },
  ];

  const sections: LegalSection[] = [
    {
      id: "chap-nhan",
      title: t("legal.terms.s1Title"),
      body: (
        <>
          <p>{t("legal.terms.s1P1")}</p>
          <p>{t("legal.terms.s1P2")}</p>
        </>
      ),
    },
    {
      id: "dinh-nghia",
      title: t("legal.terms.s2Title"),
      body: (
        <ul>
          <li>
            <strong>{t("legal.terms.s2L1Label")}</strong>: {t("legal.terms.s2L1Text")}
          </li>
          <li>
            <strong>{t("legal.terms.s2L2Label")}</strong>: {t("legal.terms.s2L2Text")}
          </li>
          <li>
            <strong>{t("legal.terms.s2L3Label")}</strong>: {t("legal.terms.s2L3Text")}
          </li>
          <li>
            <strong>{t("legal.terms.s2L4Label")}</strong>: {t("legal.terms.s2L4Text")}
          </li>
        </ul>
      ),
    },
    {
      id: "tai-khoan",
      title: t("legal.terms.s3Title"),
      body: (
        <>
          <ul>
            <li>{t("legal.terms.s3L1")}</li>
            <li>{t("legal.terms.s3L2")}</li>
            <li>{t("legal.terms.s3L3")}</li>
            <li>{t("legal.terms.s3L4")}</li>
          </ul>
          <p>
            <strong>{t("legal.terms.s3AgeLabel")}</strong> {t("legal.terms.s3AgeText")}
          </p>
        </>
      ),
    },
    {
      id: "vai-tro",
      title: t("legal.terms.s4Title"),
      body: (
        <ul>
          <li>
            <strong>{t("legal.terms.s4L1Label")}</strong> {t("legal.terms.s4L1Text")}
          </li>
          <li>
            <strong>{t("legal.terms.s4L2Label")}</strong> {t("legal.terms.s4L2Text")}
          </li>
          <li>
            <strong>{t("legal.terms.s4L3Label")}</strong> {t("legal.terms.s4L3Text")}
          </li>
        </ul>
      ),
    },
    {
      id: "quy-tac",
      title: t("legal.terms.s5Title"),
      body: (
        <>
          <p>{t("legal.terms.s5Intro")}</p>
          <ul>
            <li>{t("legal.terms.s5L1")}</li>
            <li>{t("legal.terms.s5L2")}</li>
            <li>{t("legal.terms.s5L3")}</li>
            <li>{t("legal.terms.s5L4")}</li>
            <li>{t("legal.terms.s5L5")}</li>
            <li>{t("legal.terms.s5L6")}</li>
            <li>{t("legal.terms.s5L7")}</li>
          </ul>
        </>
      ),
    },
    {
      id: "noi-dung",
      title: t("legal.terms.s6Title"),
      body: (
        <>
          <p>{t("legal.terms.s6P1")}</p>
          <p>{t("legal.terms.s6P2")}</p>
          <p>{t("legal.terms.s6P3")}</p>
          <p>{t("legal.terms.s6P4")}</p>
        </>
      ),
    },
    {
      id: "danh-gia",
      title: t("legal.terms.s7Title"),
      body: (
        <ul>
          <li>{t("legal.terms.s7L1")}</li>
          <li>{t("legal.terms.s7L2")}</li>
          <li>{t("legal.terms.s7L3")}</li>
        </ul>
      ),
    },
    {
      id: "cham-dut",
      title: t("legal.terms.s8Title"),
      body: (
        <>
          <p>
            {t("legal.terms.s8P1Prefix")}
            {privacyLink}.
          </p>
          <p>{t("legal.terms.s8P2")}</p>
          <p>
            {t("legal.terms.s8P3Prefix")}
            {privacyLink}.
          </p>
        </>
      ),
    },
    {
      id: "trach-nhiem",
      title: t("legal.terms.s9Title"),
      body: (
        <>
          <p>{t("legal.terms.s9P1")}</p>
          <p>{t("legal.terms.s9P2")}</p>
          <p>{t("legal.terms.s9P3")}</p>
        </>
      ),
    },
    {
      id: "du-lieu",
      title: t("legal.terms.s10Title"),
      body: (
        <p>
          {t("legal.terms.s10Prefix")}
          {privacyLink}
          {t("legal.terms.s10Suffix")}
        </p>
      ),
    },
    {
      id: "thay-doi",
      title: t("legal.terms.s11Title"),
      body: <p>{t("legal.terms.s11P1")}</p>,
    },
    {
      id: "luat-ap-dung",
      title: t("legal.terms.s12Title"),
      body: <p>{t("legal.terms.s12P1")}</p>,
    },
    {
      id: "lien-he",
      title: t("legal.terms.s13Title"),
      body: (
        <p>
          {t("legal.terms.s13Prefix")}
          <ContactLine />.
        </p>
      ),
    },
  ];

  return (
    <LegalDocument
      current="/terms"
      title={t("legal.terms.title")}
      intro={<p>{t("legal.terms.intro")}</p>}
      highlights={highlights}
      sections={sections}
    />
  );
}
