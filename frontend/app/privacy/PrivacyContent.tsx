"use client";

import { Cookie, ShieldCheck, UserCheck } from "lucide-react";
import LegalDocument, { ContactLine, type LegalHighlight, type LegalSection } from "../components/legal/LegalDocument";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";

export default function PrivacyContent() {
  const { t } = useI18n();
  usePageTitle(t("legal.privacy.title"));

  const highlights: LegalHighlight[] = [
    { icon: ShieldCheck, title: t("legal.privacy.h1Title"), text: t("legal.privacy.h1Text") },
    { icon: Cookie, title: t("legal.privacy.h2Title"), text: t("legal.privacy.h2Text") },
    { icon: UserCheck, title: t("legal.privacy.h3Title"), text: t("legal.privacy.h3Text") },
  ];

  const sections: LegalSection[] = [
    {
      id: "pham-vi",
      title: t("legal.privacy.s1Title"),
      body: (
        <>
          <p>{t("legal.privacy.s1P1")}</p>
          <p>{t("legal.privacy.s1P2")}</p>
        </>
      ),
    },
    {
      id: "du-lieu-thu-thap",
      title: t("legal.privacy.s2Title"),
      body: (
        <>
          <ul>
            <li>
              <strong>{t("legal.privacy.s2L1Label")}</strong>: {t("legal.privacy.s2L1Text")}
            </li>
            <li>
              <strong>{t("legal.privacy.s2L2Label")}</strong> {t("legal.privacy.s2L2Text")}
            </li>
            <li>
              <strong>{t("legal.privacy.s2L3Label")}</strong>: {t("legal.privacy.s2L3Text")}
            </li>
            <li>
              <strong>{t("legal.privacy.s2L4Label")}</strong>: {t("legal.privacy.s2L4Text")}
            </li>
            <li>
              <strong>{t("legal.privacy.s2L5Label")}</strong>: {t("legal.privacy.s2L5Text")}
            </li>
          </ul>
          <p>{t("legal.privacy.s2Note")}</p>
        </>
      ),
    },
    {
      id: "muc-dich",
      title: t("legal.privacy.s3Title"),
      body: (
        <ul>
          <li>{t("legal.privacy.s3L1")}</li>
          <li>{t("legal.privacy.s3L2")}</li>
          <li>{t("legal.privacy.s3L3")}</li>
          <li>{t("legal.privacy.s3L4")}</li>
          <li>{t("legal.privacy.s3L5")}</li>
        </ul>
      ),
    },
    {
      id: "co-so",
      title: t("legal.privacy.s4Title"),
      body: (
        <>
          <p>{t("legal.privacy.s4Intro")}</p>
          <ul>
            <li>
              <strong>{t("legal.privacy.s4L1Label")}</strong> {t("legal.privacy.s4L1Text")}
            </li>
            <li>
              <strong>{t("legal.privacy.s4L2Label")}</strong> {t("legal.privacy.s4L2Text")}
            </li>
            <li>
              <strong>{t("legal.privacy.s4L3Label")}</strong> {t("legal.privacy.s4L3Text")}
            </li>
          </ul>
          <p>{t("legal.privacy.s4Note")}</p>
        </>
      ),
    },
    {
      id: "chia-se",
      title: t("legal.privacy.s5Title"),
      body: (
        <>
          <ul>
            <li>
              <strong>{t("legal.privacy.s5L1Label")}</strong>: {t("legal.privacy.s5L1Text")}
            </li>
            <li>
              <strong>{t("legal.privacy.s5L2Label")}</strong>: {t("legal.privacy.s5L2Text")}
            </li>
            <li>
              <strong>{t("legal.privacy.s5L3Label")}</strong>: {t("legal.privacy.s5L3Text")}
            </li>
            <li>
              <strong>{t("legal.privacy.s5L4Label")}</strong> {t("legal.privacy.s5L4Text")}
            </li>
          </ul>
          <p>{t("legal.privacy.s5Note")}</p>
        </>
      ),
    },
    {
      id: "chuyen-nuoc-ngoai",
      title: t("legal.privacy.s6Title"),
      body: <p>{t("legal.privacy.s6P1")}</p>,
    },
    {
      id: "cookie",
      title: t("legal.privacy.s7Title"),
      body: (
        <ul>
          <li>{t("legal.privacy.s7L1")}</li>
          <li>{t("legal.privacy.s7L2")}</li>
          <li>{t("legal.privacy.s7L3")}</li>
        </ul>
      ),
    },
    {
      id: "thoi-gian",
      title: t("legal.privacy.s8Title"),
      body: (
        <ul>
          <li>
            <strong>{t("legal.privacy.s8L1Label")}</strong>: {t("legal.privacy.s8L1Text")}
          </li>
          <li>
            <strong>{t("legal.privacy.s8L2Label")}</strong>: {t("legal.privacy.s8L2Text")}
          </li>
          <li>
            <strong>{t("legal.privacy.s8L3Label")}</strong>: {t("legal.privacy.s8L3Text")}
          </li>
          <li>
            <strong>{t("legal.privacy.s8L4Label")}</strong>: {t("legal.privacy.s8L4Text")}
          </li>
        </ul>
      ),
    },
    {
      id: "quyen",
      title: t("legal.privacy.s9Title"),
      body: (
        <>
          <p>{t("legal.privacy.s9Intro")}</p>
          <ul>
            <li>{t("legal.privacy.s9L1")}</li>
            <li>{t("legal.privacy.s9L2")}</li>
            <li>{t("legal.privacy.s9L3")}</li>
            <li>{t("legal.privacy.s9L4")}</li>
            <li>{t("legal.privacy.s9L5")}</li>
            <li>{t("legal.privacy.s9L6")}</li>
            <li>{t("legal.privacy.s9L7")}</li>
          </ul>
          <p>
            <strong>{t("legal.privacy.s9HowLabel")}</strong> {t("legal.privacy.s9HowPrefix")}
            <ContactLine />
            {t("legal.privacy.s9HowSuffix")}
          </p>
          <p>{t("legal.privacy.s9Note")}</p>
        </>
      ),
    },
    {
      id: "tre-em",
      title: t("legal.privacy.s10Title"),
      body: <p>{t("legal.privacy.s10P1")}</p>,
    },
    {
      id: "bao-mat",
      title: t("legal.privacy.s11Title"),
      body: (
        <>
          <ul>
            <li>{t("legal.privacy.s11L1")}</li>
            <li>{t("legal.privacy.s11L2")}</li>
            <li>{t("legal.privacy.s11L3")}</li>
            <li>{t("legal.privacy.s11L4")}</li>
          </ul>
          <p>{t("legal.privacy.s11Note")}</p>
        </>
      ),
    },
    {
      id: "rui-ro",
      title: t("legal.privacy.s12Title"),
      body: <p>{t("legal.privacy.s12P1")}</p>,
    },
    {
      id: "thay-doi",
      title: t("legal.privacy.s13Title"),
      body: <p>{t("legal.privacy.s13P1")}</p>,
    },
    {
      id: "lien-he",
      title: t("legal.privacy.s14Title"),
      body: (
        <p>
          {t("legal.privacy.s14Prefix")}
          <ContactLine />
          {t("legal.privacy.s14Suffix")}
        </p>
      ),
    },
  ];

  return (
    <LegalDocument
      current="/privacy"
      title={t("legal.privacy.title")}
      intro={<p>{t("legal.privacy.intro")}</p>}
      highlights={highlights}
      sections={sections}
    />
  );
}
