#!/usr/bin/env node
/**
 * Chụp ảnh minh họa cho trang hướng dẫn sử dụng (/guide) từ hệ thống đang chạy, kèm vị trí vùng chú thích.
 *
 * Yêu cầu: frontend (mặc định http://localhost:3000) và backend (http://localhost:5000) đang chạy với bộ dữ liệu
 * kiểm thử (`npm run seed:test` ở backend) — ảnh dùng tài khoản và khóa học trong bộ dữ liệu đó.
 *
 *   node scripts/capture-guide.mjs                     # chụp tất cả, cả tiếng Việt và tiếng Anh
 *   node scripts/capture-guide.mjs --only=learning     # chỉ chụp các ảnh khai báo trong scripts/guide-shots/learning.mjs
 *   node scripts/capture-guide.mjs --id=join-course-1  # chỉ chụp các ảnh có mã bắt đầu bằng chuỗi này
 *   node scripts/capture-guide.mjs --locale=vi         # chỉ một ngôn ngữ
 *
 * Mỗi tệp trong scripts/guide-shots/ export default một mảng khai báo ảnh:
 *   {
 *     id: "create-course-1",            // → public/guide/<locale>/create-course-1.webp
 *     account: "gv1",                   // tài khoản <account>@eduhub.test; null = chưa đăng nhập
 *     path: "/teacher/content/courses", // hoặc async (ctx) => string (vd. cần mã khóa học)
 *     prepare: async (ctx) => {},       // thao tác trước khi chụp: mở hộp thoại, điền form… (KHÔNG lưu dữ liệu)
 *     clip: (ctx) => locator | locator[], // tùy chọn: chỉ chụp vùng bao các phần tử này (kèm lề); mặc định cả khung nhìn
 *     regions: { key: (ctx) => locator } // vùng chú thích, khóa trùng với `region` trong lib/guide/content/*.ts
 *   }
 * ctx = { page, locale, t(vi, en), courseId(code), api(path) }.
 * Vị trí vùng ghi vào lib/guide/shots/<tệp>.json theo % kích thước ảnh, nên chú thích luôn khớp với ảnh.
 */
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const ROOT = resolve(import.meta.dirname, "..");
const SPEC_DIR = join(ROOT, "scripts", "guide-shots");
const MANIFEST_DIR = join(ROOT, "lib", "guide", "shots");
const PUBLIC_DIR = join(ROOT, "public", "guide");

const BASE_URL = process.env.GUIDE_BASE_URL || "http://localhost:3000";
const API_URL = process.env.GUIDE_API_URL || "http://localhost:5000/api/v1";
/** Mật khẩu chung của bộ dữ liệu kiểm thử (backend/prisma/seed-test/people.ts) — chỉ dùng trên máy phát triển */
const PASSWORD = process.env.GUIDE_PASSWORD || "Password123@";
const VIEWPORT = { width: 1440, height: 900 };
/** Mật độ điểm ảnh khi chụp (GUIDE_SCALE=1 để chụp nhanh khi thử selector) */
const SCALE = Number(process.env.GUIDE_SCALE) || 2;
const CLIP_PADDING = 16; // có thể đổi theo từng ảnh bằng spec.clipPadding
const REGION_PADDING = 4;

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  }),
);
const locales = args.locale ? [args.locale] : ["vi", "en"];

const specFiles = readdirSync(SPEC_DIR)
  .filter((f) => f.endsWith(".mjs") && !f.startsWith("_"))
  .filter((f) => !args.only || basename(f, ".mjs") === args.only);

const round = (n) => Math.round(n * 100) / 100;

/**
 * Phiên đăng nhập dùng lại cho mọi ảnh của cùng tài khoản (backend giới hạn 5 lần đăng nhập/phút theo IP).
 * Lưu cookie ra node_modules/.cache để các lần chạy liền nhau cũng không phải đăng nhập lại; hết 10 phút thì đăng nhập mới
 * (access token sống 15 phút). Gặp 429 thì chờ rồi thử lại.
 */
const SESSION_DIR = resolve(ROOT, "node_modules/.cache/capture-guide");
const SESSION_TTL_MS = 10 * 60 * 1000;
const sessions = new Map();

async function login(context, account) {
  const file = join(SESSION_DIR, `${account}.json`);
  let cookies = sessions.get(account);
  if (!cookies && existsSync(file)) {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (Date.now() - saved.at < SESSION_TTL_MS) cookies = saved.cookies;
  }
  if (cookies) {
    sessions.set(account, cookies);
    await context.addCookies(cookies);
    return;
  }
  for (let attempt = 1; ; attempt++) {
    const res = await context.request.post(`${API_URL}/auth/login`, {
      data: { email: `${account}@eduhub.test`, password: PASSWORD },
    });
    if (res.ok()) break;
    if (res.status() !== 429 || attempt >= 6) throw new Error(`Đăng nhập ${account} thất bại: ${res.status()}`);
    console.log(`  … ${account}: bị giới hạn đăng nhập (429), chờ 20 giây rồi thử lại`);
    await new Promise((r) => setTimeout(r, 20_000));
  }
  cookies = (await context.cookies()).filter((c) => c.name !== "eduhub_locale");
  sessions.set(account, cookies);
  mkdirSync(SESSION_DIR, { recursive: true });
  writeFileSync(file, JSON.stringify({ at: Date.now(), cookies }));
}

function makeCtx(page, locale) {
  const courseCache = new Map();
  const api = async (path) => {
    const res = await page.request.get(`${API_URL}${path}`);
    if (!res.ok()) throw new Error(`GET ${path} → ${res.status()}`);
    return (await res.json()).data;
  };
  return {
    page,
    locale,
    t: (vi, en) => (locale === "en" ? en : vi),
    api,
    async courseId(code) {
      if (!courseCache.has(code)) {
        const data = await api("/courses?limit=100");
        const course = (data.items ?? data).find((c) => c.courseCode === code);
        if (!course) throw new Error(`Không tìm thấy khóa học ${code}`);
        courseCache.set(code, course.id);
      }
      return courseCache.get(code);
    },
  };
}

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  // chờ hiệu ứng xuất hiện / skeleton tải xong
  await page.waitForTimeout(900);
}

async function boxOf(locator) {
  const target = locator.first();
  await target.waitFor({ state: "visible", timeout: 10_000 });
  return target.boundingBox();
}

async function captureOne(browser, spec, locale) {
  const context = await browser.newContext({
    viewport: spec.viewport ?? VIEWPORT,
    // Chụp ở mật độ điểm ảnh gấp đôi để ảnh sắc nét trên màn hình độ phân giải cao và khi phóng to;
    // kích thước + vùng chú thích trong manifest vẫn tính theo pixel CSS nên bố cục không đổi.
    deviceScaleFactor: SCALE,
    locale: locale === "en" ? "en-US" : "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
  });
  await context.addCookies([{ name: "eduhub_locale", value: locale, url: BASE_URL }]);
  try {
    if (spec.account) await login(context, spec.account);
    const page = await context.newPage();
    const ctx = makeCtx(page, locale);
    const path = typeof spec.path === "function" ? await spec.path(ctx) : spec.path;
    await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    // Ẩn con trỏ nhập liệu nhấp nháy và nút công cụ của Next ở chế độ phát triển để ảnh gọn
    // Khóa thử của Cloudflare Turnstile (môi trường phát triển) in một dòng cảnh báo đỏ ở đáy ô xác minh;
    // cắt bớt phần đáy đó để ảnh giống bản chạy thật.
    await page.addStyleTag({
      content: [
        "*{caret-color:transparent!important}",
        "nextjs-portal{display:none!important}",
        "div.min-h-\\[65px\\]{min-height:0!important;height:50px!important;overflow:hidden!important}",
      ].join(" "),
    });
    await settle(page);
    if (spec.prepare) {
      await spec.prepare(ctx);
      await settle(page);
    }

    const size = page.viewportSize();
    let clip = { x: 0, y: 0, width: size.width, height: size.height };
    if (spec.clip) {
      const pad = spec.clipPadding ?? CLIP_PADDING;
      // clip trả về một locator hoặc mảng locator (chụp khung bao quanh tất cả, vd. thẻ khóa học + menu đang mở)
      const targets = [spec.clip(ctx)].flat();
      const boxes = await Promise.all(targets.map(boxOf));
      const left = Math.min(...boxes.map((r) => r.x));
      const top = Math.min(...boxes.map((r) => r.y));
      const b = {
        x: left,
        y: top,
        width: Math.max(...boxes.map((r) => r.x + r.width)) - left,
        height: Math.max(...boxes.map((r) => r.y + r.height)) - top,
      };
      const x = Math.max(0, b.x - pad);
      const y = Math.max(0, b.y - pad);
      clip = {
        x,
        y,
        width: Math.min(size.width - x, b.width + pad * 2),
        height: Math.min(size.height - y, b.height + pad * 2),
      };
    }

    const regions = {};
    for (const [key, locate] of Object.entries(spec.regions ?? {})) {
      const b = await boxOf(locate(ctx)).catch((err) => {
        throw new Error(`vùng "${key}": ${err.message}`);
      });
      const x1 = Math.max(clip.x, b.x - REGION_PADDING);
      const y1 = Math.max(clip.y, b.y - REGION_PADDING);
      const x2 = Math.min(clip.x + clip.width, b.x + b.width + REGION_PADDING);
      const y2 = Math.min(clip.y + clip.height, b.y + b.height + REGION_PADDING);
      if (x2 <= x1 || y2 <= y1) throw new Error(`Vùng "${key}" nằm ngoài ảnh`);
      regions[key] = [
        round(((x1 - clip.x) / clip.width) * 100),
        round(((y1 - clip.y) / clip.height) * 100),
        round(((x2 - x1) / clip.width) * 100),
        round(((y2 - y1) / clip.height) * 100),
      ];
    }

    const png = await page.screenshot({ clip, animations: "disabled" });
    const outDir = join(PUBLIC_DIR, locale);
    mkdirSync(outDir, { recursive: true });
    await sharp(png).webp({ quality: 86, smartSubsample: true }).toFile(join(outDir, `${spec.id}.webp`));
    return { width: Math.round(clip.width), height: Math.round(clip.height), regions };
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch();
let failures = 0;
try {
  for (const file of specFiles) {
    const name = basename(file, ".mjs");
    const specs = (await import(pathToFileURL(join(SPEC_DIR, file)).href)).default;
    const manifestFile = join(MANIFEST_DIR, `${name}.json`);
    const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, "utf8")) : {};
    for (const locale of locales) {
      manifest[locale] ??= {};
      for (const spec of specs) {
        if (args.id && !spec.id.startsWith(args.id)) continue;
        try {
          manifest[locale][spec.id] = await captureOne(browser, spec, locale);
          console.log(`✓ ${locale} ${spec.id}`);
        } catch (err) {
          failures++;
          console.error(`✗ ${locale} ${spec.id}: ${err.message.split("\n")[0]}`);
        }
      }
    }
    // Sắp xếp khóa để diff gọn khi chụp lại
    const sorted = Object.fromEntries(
      Object.entries(manifest).map(([loc, shots]) => [loc, Object.fromEntries(Object.entries(shots).sort(([a], [b]) => a.localeCompare(b)))]),
    );
    mkdirSync(MANIFEST_DIR, { recursive: true });
    // Mỗi vùng [x, y, rộng, cao] viết trên một dòng cho dễ đọc
    const json = JSON.stringify(sorted, null, 2).replace(/\[\s+([\d.]+),\s+([\d.]+),\s+([\d.]+),\s+([\d.]+)\s+\]/g, "[$1, $2, $3, $4]");
    writeFileSync(manifestFile, `${json}\n`);
  }
} finally {
  await browser.close();
}
if (failures) {
  console.error(`${failures} ảnh lỗi`);
  process.exitCode = 1;
}
