import vi from "@/lib/i18n/vi.json";
import PrivacyContent from "./PrivacyContent";

export const metadata = {
  title: `${vi.common.appName} | ${vi.legal.privacy.title}`,
  description: vi.legal.privacy.intro,
};

export default function PrivacyPage() {
  return <PrivacyContent />;
}
