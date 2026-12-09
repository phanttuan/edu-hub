// Tạo ảnh xem trước khi chia sẻ liên kết (Open Graph 1200×630) cho tiếng Việt và tiếng Anh:
//   public/og/eduhub-vi.png, public/og/eduhub-en.png  (khai báo ở lib/seo.ts → ogImage)
// Cần frontend đang chạy (npm run dev) để mượn đúng font Plus Jakarta Sans của trang, rồi:
//   node scripts/generate-og-images.mjs [http://localhost:3000]
// Ảnh tĩnh (không tạo lúc chạy): tải nhanh, Facebook / Zalo lưu đệm ổn định, không phụ thuộc font máy chủ.
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.argv[2] ?? "http://localhost:3000";
const OUT = path.join(ROOT, "public", "og");

const COPY = {
  vi: {
    title: "Nền tảng dạy và học trực tuyến",
    text: "Khóa học, học liệu, bài tập, kiểm tra và sổ điểm tập trung trên một nền tảng.",
    chips: ["Khóa học", "Bài tập", "Kiểm tra", "Sổ điểm"],
  },
  en: {
    title: "Online teaching and learning platform",
    text: "Courses, learning materials, assignments, quizzes and grades in one place.",
    chips: ["Courses", "Assignments", "Quizzes", "Grades"],
  },
};

const dataUrl = async (file, mime) => `data:${mime};base64,${(await readFile(path.join(ROOT, "public", file))).toString("base64")}`;
const logo = await dataUrl("images/logo.png", "image/png");
// Ảnh laptop gốc là WebP 1.5K → thu nhỏ trước để trang mẫu nhẹ
const laptop = `data:image/png;base64,${(await sharp(path.join(ROOT, "public/images/laptop.webp")).resize(760).png().toBuffer()).toString("base64")}`;

const html = ({ title, text, chips }) => `
<div id="og" style="position:relative;width:1200px;height:630px;overflow:hidden;font-family:var(--font-sans),system-ui,sans-serif;
  background:radial-gradient(900px 500px at 85% 20%,#dbeafe 0%,transparent 60%),linear-gradient(135deg,#f8fbff 0%,#eaf3ff 100%);">
  <div style="position:absolute;inset:auto auto -180px -160px;width:520px;height:520px;border-radius:50%;background:#0f6cbf;opacity:.06"></div>
  <div style="position:absolute;left:72px;top:0;bottom:0;width:560px;display:flex;flex-direction:column;justify-content:center">
    <img src="${logo}" style="width:300px;height:auto;margin-left:-6px" />
    <div style="margin-top:34px;font-size:54px;line-height:1.12;font-weight:800;color:#0b1f3a;letter-spacing:-0.02em;text-wrap:balance">${title}</div>
    <div style="margin-top:22px;font-size:25px;line-height:1.45;color:#334155;text-wrap:pretty">${text}</div>
    <div style="margin-top:34px;display:flex;gap:12px;flex-wrap:wrap">
      ${chips.map((c) => `<span style="padding:10px 18px;border-radius:999px;background:#fff;border:1px solid #cfe0f5;color:#0f6cbf;font-size:20px;font-weight:700">${c}</span>`).join("")}
    </div>
  </div>
  <img src="${laptop}" style="position:absolute;right:-70px;top:50%;transform:translateY(-50%);width:640px;height:auto;filter:drop-shadow(0 30px 40px rgba(15,60,120,.25))" />
  <div style="position:absolute;right:40px;bottom:28px;font-size:20px;font-weight:700;color:#0f6cbf">eduhubs.app</div>
</div>`;

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(BASE, { waitUntil: "networkidle" });
for (const locale of ["vi", "en"]) {
  await page.evaluate((markup) => {
    document.body.innerHTML = markup;
    document.body.style.margin = "0";
  }, html(COPY[locale]));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const png = await page.locator("#og").screenshot({ type: "png" });
  // Nén bảng màu: ảnh chia sẻ nên dưới ~300 KB để Facebook / Zalo tải nhanh
  const file = path.join(OUT, `eduhub-${locale}.png`);
  await sharp(png).png({ palette: true, quality: 90, effort: 10 }).toFile(file);
  console.log(`  ${path.relative(ROOT, file)}`);
}
await browser.close();
