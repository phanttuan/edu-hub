// Tạo toàn bộ favicon / icon ứng dụng từ một ảnh gốc vuông (mặc định public/images/favicon.png).
//   node scripts/generate-icons.mjs [ảnh-gốc.png]
// Kết quả (URL cố định, khai báo ở lib/seo.ts → ICON_LINKS và app/manifest.ts):
//   public/favicon.ico            16, 32, 48, 256 (PNG trong ICO)  → tab trình duyệt + Google Search
//   public/icon-48.png, icon-192.png                               → Google Search (bội số 48px), Android
//   public/apple-touch-icon.png   180, nền đặc (iOS tô đen phần trong suốt)
//   public/icon-512.png, icon-maskable-512.png                     → manifest (cài như ứng dụng)
// sharp có sẵn trong node_modules (Next dùng để tối ưu ảnh) nên không cần cài thêm gói.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(ROOT, "public");
const source = path.resolve(process.argv[2] ?? path.join(PUBLIC, "images", "favicon.png"));

// Bỏ viền trong suốt của ảnh gốc để logo chiếm trọn ô (ở cỡ 16px từng điểm ảnh đều quý)
const tile = await sharp(await readFile(source)).trim({ threshold: 1 }).png().toBuffer();
const { width, height, channels } = await sharp(tile).metadata();
if (Math.abs(width - height) > 4) console.warn(`[icons] Ảnh gốc sau khi cắt viền không vuông: ${width}×${height}`);

// Màu nền cho icon cần nền đặc: lấy ngay mép trên-giữa của khối logo (cùng màu với nền khối, không lộ viền)
const raw = await sharp(tile).raw().toBuffer();
const at = (x, y) => (y * width + x) * channels;
const i = at(Math.floor(width / 2), Math.max(2, Math.floor(height * 0.03)));
const background = { r: raw[i], g: raw[i + 1], b: raw[i + 2], alpha: 1 };

/** Logo vừa khít ô vuông `size`, chừa `pad` (tỷ lệ) mỗi cạnh; `bg` = nền đặc hoặc trong suốt */
async function square(size, { pad = 0, bg } = {}) {
  const inner = Math.round(size * (1 - 2 * pad));
  const logo = await sharp(tile)
    .resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: "lanczos3" })
    .toBuffer();
  return sharp({
    create: { width: size, height: size, channels: 4, background: bg ?? { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: logo, gravity: "center" }])
    // Bảng màu tối ưu (≤ 256 màu, giữ kênh trong suốt): nhẹ hơn 3–5 lần, mắt thường không thấy khác
    .png({ palette: true, quality: 92, effort: 10, compressionLevel: 9 })
    .toBuffer();
}

/** Ghép nhiều ảnh PNG thành một file .ico (định dạng ICO cho phép nhúng PNG nguyên bản) */
function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0); // dành riêng
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, n) => {
    const e = 6 + n * 16;
    header.writeUInt8(size >= 256 ? 0 : size, e); // 0 nghĩa là 256
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt8(0, e + 2); // không dùng bảng màu
    header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4); // số mặt phẳng màu
    header.writeUInt16LE(32, e + 6); // 32 bit/điểm ảnh
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((im) => im.data)]);
}

const out = async (name, data) => {
  await writeFile(path.join(PUBLIC, name), data);
  console.log(`  public/${name}  ${(data.length / 1024).toFixed(1)} KB`);
};

console.log(`[icons] Ảnh gốc: ${path.relative(ROOT, source)} (${width}×${height} sau khi cắt viền)`);
const icoSizes = [16, 32, 48, 256];
await out("favicon.ico", ico(await Promise.all(icoSizes.map(async (size) => ({ size, data: await square(size) })))));
await out("icon-48.png", await square(48));
await out("icon-192.png", await square(192));
await out("icon-512.png", await square(512));
// iOS: logo phủ kín ô, góc bo của logo được lấp bằng nền cùng màu (iOS tự bo góc lại)
await out("apple-touch-icon.png", await square(180, { bg: background }));
// Android maskable: mũ tốt nghiệp nằm trong vùng an toàn 80% ở giữa, nền đặc để hệ điều hành cắt theo hình bất kỳ
await out("icon-maskable-512.png", await square(512, { pad: 0.04, bg: background }));
