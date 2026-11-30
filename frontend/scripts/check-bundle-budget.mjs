#!/usr/bin/env node
// NC-C10: ngân sách dung lượng JavaScript tải lần đầu của từng route (đo SAU `next build`).
//
//   node scripts/check-bundle-budget.mjs              # ngưỡng mặc định
//   BUNDLE_BUDGET_KB=500 node scripts/check-bundle-budget.mjs
//
// Cách đo: tổng JS client (đã gzip, mức 9) mà route cần khi tải lần đầu — chunk riêng của route + layout + chunk dùng chung.
// Nguồn số liệu: `.next/diagnostics/route-bundle-stats.json` (Next 16 ghi khi build bằng Turbopack). Không có tệp này
// (vd. build bằng webpack) thì tự dựng lại từ `*_client-reference-manifest.js` + `build-manifest.json` theo cùng cách.
// Route nào vượt ngưỡng → thoát mã 1. Bảng kết quả ghi thêm vào GITHUB_STEP_SUMMARY khi chạy trong GitHub Actions.
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, '.next');
/** Ngưỡng gzip cho JS tải lần đầu của MỘT route (kB). Hiệu chỉnh theo số đo thật của CI, chừa ~10% dư. */
const BUDGET_KB = Number(process.env.BUNDLE_BUDGET_KB || 600);
const TOP = 15;

if (!existsSync(DIST)) {
  console.error('Không thấy thư mục .next — chạy `npm run build` trước.');
  process.exit(2);
}

const require = createRequire(import.meta.url);

/** Danh sách { route, files[] } với đường dẫn tuyệt đối của chunk JS */
function loadRoutes() {
  const statsFile = join(DIST, 'diagnostics', 'route-bundle-stats.json');
  if (existsSync(statsFile)) {
    const rows = JSON.parse(readFileSync(statsFile, 'utf8'));
    return rows.map((r) => ({
      route: r.route,
      files: r.firstLoadChunkPaths.filter((f) => f.endsWith('.js')).map((f) => resolve(ROOT, f)),
    }));
  }
  return loadRoutesFromManifests();
}

function loadRoutesFromManifests() {
  const buildManifest = JSON.parse(readFileSync(join(DIST, 'build-manifest.json'), 'utf8'));
  const shared = [...(buildManifest.rootMainFiles ?? []), ...(buildManifest.polyfillFiles ?? [])];
  const appDir = join(DIST, 'server', 'app');
  const manifests = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('page_client-reference-manifest.js')) manifests.push(full);
    }
  };
  if (existsSync(appDir)) walk(appDir);
  const routes = [];
  for (const file of manifests) {
    globalThis.__RSC_MANIFEST = undefined;
    require(file);
    for (const [key, entry] of Object.entries(globalThis.__RSC_MANIFEST ?? {})) {
      const own = Object.values(entry?.entryJSFiles ?? {}).flat();
      const files = [...new Set([...own, ...shared])].filter((f) => f.endsWith('.js')).map((f) => join(DIST, f));
      routes.push({ route: key.replace(/\/page$/, '') || '/', files });
    }
  }
  return routes;
}

const gzipCache = new Map();
function gzipBytes(file) {
  if (!gzipCache.has(file)) {
    gzipCache.set(file, existsSync(file) ? gzipSync(readFileSync(file), { level: 9 }).length : 0);
  }
  return gzipCache.get(file);
}

const routes = loadRoutes();
if (routes.length === 0) {
  console.error('Không đọc được số liệu route từ .next (định dạng bản build có thể đã đổi) — cần cập nhật script.');
  process.exit(2);
}

const kb = (n) => n / 1024;
const rows = routes
  .map((r) => ({ route: r.route, gzipKb: kb(r.files.reduce((s, f) => s + gzipBytes(f), 0)), chunks: r.files.length }))
  .sort((a, b) => b.gzipKb - a.gzipKb);
const over = rows.filter((r) => r.gzipKb > BUDGET_KB);

const table = [
  `| Route | JS tải lần đầu (gzip) | Số chunk |`,
  `|---|---:|---:|`,
  ...rows.slice(0, TOP).map((r) => `| \`${r.route}\` | ${r.gzipKb.toFixed(1)} kB${r.gzipKb > BUDGET_KB ? ' ❌' : ''} | ${r.chunks} |`),
].join('\n');

const summary = [
  `### Ngân sách gói JS (ngưỡng ${BUDGET_KB} kB gzip / route)`,
  '',
  `${rows.length} route; lớn nhất \`${rows[0].route}\` ${rows[0].gzipKb.toFixed(1)} kB. ${over.length ? `**${over.length} route vượt ngưỡng.**` : 'Tất cả trong ngưỡng.'}`,
  '',
  table,
  '',
].join('\n');

console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);

if (over.length) {
  for (const r of over) {
    console.error(`::error title=Vượt ngân sách gói JS::${r.route} = ${r.gzipKb.toFixed(1)} kB gzip (ngưỡng ${BUDGET_KB} kB)`);
  }
  console.error(`Nguồn số liệu: ${relative(ROOT, DIST)}. Tách bằng next/dynamic hoặc import() cho thư viện lớn chỉ dùng ở một màn hình.`);
  process.exit(1);
}
