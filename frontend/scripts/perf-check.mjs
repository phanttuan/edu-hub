/**
 * Đo hiệu năng môi trường production (metric M1, M2 trong bản cam kết sản phẩm).
 *
 * - Trang web: mở bằng Chromium, mỗi lần một phiên mới (không bộ đệm, như người dùng lần đầu),
 *   ghi TTFB, FCP, LCP và thời điểm tải xong.
 * - API: gọi `/ready` (kiểm tra CSDL + Redis), tách thời gian kết nối mới (DNS + TCP + TLS)
 *   và thời gian khi đã có kết nối, kèm thời gian xử lý nội bộ mà `/ready` tự báo.
 *
 * Chạy: node scripts/perf-check.mjs
 * Biến môi trường (tùy chọn): PERF_PAGES (danh sách URL, cách nhau dấu phẩy), PERF_API_URL,
 * PERF_PAGE_RUNS (mặc định 5), PERF_API_RUNS (mặc định 20), PERF_OUT (file JSON kết quả).
 * Trong GitHub Actions, bảng kết quả được ghi vào trang tóm tắt của lượt chạy.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { dirname } from 'node:path';
import { chromium } from '@playwright/test';

const PAGES = (process.env.PERF_PAGES || 'https://eduhubs.app/,https://eduhubs.app/login')
  .split(',')
  .map((url) => url.trim())
  .filter(Boolean);
const API_URL = process.env.PERF_API_URL || 'https://api.eduhubs.app/ready';
const PAGE_RUNS = Number(process.env.PERF_PAGE_RUNS) || 5;
const API_RUNS = Number(process.env.PERF_API_RUNS) || 20;
const OUT = process.env.PERF_OUT || 'perf-results/perf-check.json';

const round = (value) => Math.round(value);
function stats(values) {
  const sorted = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (!sorted.length) return null;
  const pick = (p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
  return { median: round(pick(50)), p95: round(pick(95)), min: round(sorted[0]), max: round(sorted.at(-1)) };
}

async function measurePages() {
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const url of PAGES) {
      const runs = [];
      for (let i = 0; i < PAGE_RUNS; i++) {
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.addInitScript(() => {
          window.__lcp = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) window.__lcp = entry.startTime;
          }).observe({ type: 'largest-contentful-paint', buffered: true });
        });
        const response = await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
        if (!response || response.status() >= 400) {
          throw new Error(`${url} trả mã ${response?.status() ?? 'không phản hồi'}`);
        }
        await page.waitForTimeout(1500); // chờ LCP chốt giá trị cuối
        runs.push(
          await page.evaluate(() => {
            const nav = performance.getEntriesByType('navigation')[0];
            const fcp = performance.getEntriesByName('first-contentful-paint')[0];
            return { ttfb: nav.responseStart, fcp: fcp?.startTime ?? null, lcp: window.__lcp || null, load: nav.loadEventEnd };
          }),
        );
        await context.close();
      }
      results.push({
        url,
        runs: runs.length,
        ttfb: stats(runs.map((r) => r.ttfb)),
        fcp: stats(runs.map((r) => r.fcp)),
        lcp: stats(runs.map((r) => r.lcp)),
        load: stats(runs.map((r) => r.load)),
      });
    }
  } finally {
    await browser.close();
  }
  return results;
}

function request(url, agent) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const req = https.get(url, { agent, headers: { 'cache-control': 'no-cache' } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        let checks = null;
        try {
          checks = JSON.parse(body).checks ?? null;
        } catch {
          // giữ null khi phản hồi không phải JSON
        }
        resolve({ status: res.statusCode, ms: performance.now() - start, checks });
      });
    });
    req.setTimeout(30_000, () => req.destroy(new Error(`Hết thời gian chờ ${url}`)));
    req.on('error', reject);
  });
}

async function measureApi() {
  const cold = [];
  const warm = [];
  const internal = { database: [], redis: [] };
  const statuses = new Map();
  const keepAlive = new https.Agent({ keepAlive: true, maxSockets: 1 });
  await request(API_URL, keepAlive); // mở sẵn kết nối cho nhóm "đã có kết nối"
  for (let i = 0; i < API_RUNS; i++) {
    const fresh = await request(API_URL, false); // kết nối mới: DNS + TCP + TLS mỗi lần
    const reused = await request(API_URL, keepAlive);
    for (const r of [fresh, reused]) {
      statuses.set(r.status, (statuses.get(r.status) ?? 0) + 1);
      if (r.checks?.database?.latencyMs != null) internal.database.push(r.checks.database.latencyMs);
      if (r.checks?.redis?.latencyMs != null) internal.redis.push(r.checks.redis.latencyMs);
    }
    cold.push(fresh.ms);
    warm.push(reused.ms);
  }
  keepAlive.destroy();
  const ok = statuses.get(200) ?? 0;
  return {
    url: API_URL,
    requests: API_RUNS * 2,
    ok,
    statuses: Object.fromEntries(statuses),
    newConnection: stats(cold),
    reusedConnection: stats(warm),
    internalDatabase: stats(internal.database),
    internalRedis: stats(internal.redis),
  };
}

function toSeconds(ms) {
  return ms == null ? '–' : (ms / 1000).toFixed(2);
}

function markdown(report) {
  const lines = [
    `## Hiệu năng production – ${report.ranAt}`,
    '',
    `Nơi đo: ${report.location}. Mỗi trang ${PAGE_RUNS} lần, mỗi lần một phiên trình duyệt mới (không bộ đệm). Đơn vị: giây, trung vị (p95).`,
    '',
    '| Trang | TTFB | FCP | LCP | Tải xong |',
    '|---|---|---|---|---|',
    ...report.pages.map(
      (p) =>
        `| ${p.url} | ${toSeconds(p.ttfb?.median)} (${toSeconds(p.ttfb?.p95)}) | ${toSeconds(p.fcp?.median)} (${toSeconds(p.fcp?.p95)}) | ` +
        `${toSeconds(p.lcp?.median)} (${toSeconds(p.lcp?.p95)}) | ${toSeconds(p.load?.median)} (${toSeconds(p.load?.p95)}) |`,
    ),
    '',
    `API \`${report.api.url}\`: ${report.api.ok}/${report.api.requests} lượt trả 200. Đơn vị: mili giây.`,
    '',
    '| Đo | Trung vị | p95 | Thấp nhất | Cao nhất |',
    '|---|---|---|---|---|',
  ];
  const row = (label, s) => (s ? `| ${label} | ${s.median} | ${s.p95} | ${s.min} | ${s.max} |` : `| ${label} | – | – | – | – |`);
  lines.push(
    row('Kết nối mới (DNS + TCP + TLS + xử lý)', report.api.newConnection),
    row('Đã có kết nối (như trình duyệt đang mở trang)', report.api.reusedConnection),
    row('Xử lý nội bộ: truy vấn CSDL', report.api.internalDatabase),
    row('Xử lý nội bộ: Redis', report.api.internalRedis),
    '',
  );
  return lines.join('\n');
}

const location = process.env.GITHUB_ACTIONS
  ? `GitHub Actions (${process.env.RUNNER_OS ?? 'runner'}, máy ảo GitHub)`
  : 'máy của nhóm phát triển';
const report = { ranAt: new Date().toISOString(), location, pages: await measurePages(), api: await measureApi() };

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(report, null, 2));
const summary = markdown(report);
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);

if (report.api.ok !== report.api.requests) {
  console.error(`Có ${report.api.requests - report.api.ok} lượt gọi API không trả 200`);
  process.exitCode = 1;
}
