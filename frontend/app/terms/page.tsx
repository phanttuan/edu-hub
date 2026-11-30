import vi from "@/lib/i18n/vi.json";
import TermsContent from "./TermsContent";

export const metadata = {
  title: `${vi.common.appName} | ${vi.legal.terms.title}`,
  description: vi.legal.terms.intro,
};

export default function TermsPage() {
  return <TermsContent />;
}
