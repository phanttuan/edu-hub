import Image from "next/image";
import Link from "next/link";

export interface LegalSection {
  id: string;
  title: string;
  body: React.ReactNode;
}

/** Ngày các văn bản pháp lý hiện hành có hiệu lực — đổi khi nội dung thay đổi */
export const LEGAL_EFFECTIVE_DATE = "10/11/2026";

/** Email tiếp nhận yêu cầu về điều khoản / dữ liệu cá nhân (cấu hình qua NEXT_PUBLIC_SUPPORT_EMAIL) */
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || "";

/** Khối "Liên hệ" dùng chung: có email thì hiện email, chưa cấu hình thì hướng về quản trị viên của đơn vị */
export function ContactLine() {
  return SUPPORT_EMAIL ? (
    <>
      gửi email tới{" "}
      <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-blue-600 hover:underline">
        {SUPPORT_EMAIL}
      </a>
    </>
  ) : (
    <>liên hệ quản trị viên EduHub của đơn vị đào tạo nơi bạn đang học tập / giảng dạy</>
  );
}

/**
 * Khung trình bày văn bản pháp lý (Điều khoản sử dụng, Chính sách bảo vệ dữ liệu cá nhân):
 * tiêu đề, ngày hiệu lực, mục lục bám theo khi cuộn và các điều khoản đánh số.
 */
export default function LegalDocument({
  title,
  intro,
  sections,
  sibling,
}: {
  title: string;
  intro: React.ReactNode;
  sections: LegalSection[];
  /** Văn bản còn lại để dẫn qua lại */
  sibling: { href: string; label: string };
}) {
  return (
    <div className="min-h-screen bg-[#F6F8FB]">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-[68px] max-w-[1120px] items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="Về trang chủ EduHub">
            <Image src="/images/logo.webp" alt="EduHub" width={160} height={44} priority className="h-9 w-auto object-contain" />
          </Link>
          <nav className="flex items-center gap-1 text-[13.5px] font-semibold">
            <Link href={sibling.href} className="rounded-lg px-3 py-2 text-slate-600 transition hover:bg-slate-100">
              {sibling.label}
            </Link>
            <Link href="/login" className="rounded-lg bg-blue-600 px-3.5 py-2 text-white transition hover:bg-blue-700">
              Đăng nhập
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1120px] px-4 py-8 sm:px-6 sm:py-12">
        <div className="rounded-2xl border border-slate-200/70 bg-white px-5 py-7 sm:px-10 sm:py-10">
          <p className="text-[12.5px] font-bold uppercase tracking-wide text-blue-600">Văn bản pháp lý</p>
          <h1 className="mt-1 text-[26px] font-extrabold tracking-tight text-slate-900 sm:text-[32px]">{title}</h1>
          <p className="mt-2 text-[13.5px] text-slate-500">Có hiệu lực từ ngày {LEGAL_EFFECTIVE_DATE}</p>
          <div className="mt-5 max-w-[760px] text-[15px] leading-[1.75] text-slate-600">{intro}</div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          <nav aria-label="Mục lục" className="lg:sticky lg:top-6 lg:self-start">
            <div className="rounded-2xl border border-slate-200/70 bg-white p-4">
              <p className="px-2 text-[12px] font-bold uppercase tracking-wide text-slate-400">Mục lục</p>
              <ol className="mt-2 space-y-0.5">
                {sections.map((s, i) => (
                  <li key={s.id}>
                    <a
                      href={`#${s.id}`}
                      className="block rounded-lg px-2 py-1.5 text-[13.5px] leading-snug text-slate-600 transition hover:bg-slate-50 hover:text-blue-700"
                    >
                      {i + 1}. {s.title}
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          </nav>

          <article className="min-w-0 rounded-2xl border border-slate-200/70 bg-white px-5 py-6 sm:px-10 sm:py-9">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id} className="scroll-mt-6 border-b border-slate-100 py-6 first:pt-0 last:border-0 last:pb-0">
                <h2 className="text-[18px] font-extrabold tracking-tight text-slate-900">
                  {i + 1}. {s.title}
                </h2>
                <div className="legal-body mt-3 space-y-3 text-[14.5px] leading-[1.75] text-slate-600 [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_strong]:font-semibold [&_strong]:text-slate-800 [&_ul]:space-y-1.5">
                  {s.body}
                </div>
              </section>
            ))}
          </article>
        </div>

        <p className="mt-8 text-center text-[13px] text-slate-500">
          © 2026 EduHub ·{" "}
          <Link href="/terms" className="font-semibold text-slate-600 hover:text-blue-700">
            Điều khoản sử dụng
          </Link>{" "}
          ·{" "}
          <Link href="/privacy" className="font-semibold text-slate-600 hover:text-blue-700">
            Chính sách bảo vệ dữ liệu cá nhân
          </Link>
        </p>
      </main>
    </div>
  );
}
