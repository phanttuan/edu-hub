# syntax=docker/dockerfile:1.7
# ==============================================================================
# EduHub — image backend (NestJS + Prisma). Build: docker build -t eduhub-backend ./backend
#
# Các target:
#   runtime (mặc định) — chỉ chạy API: node dist/main.js, người dùng không phải root, có HEALTHCHECK.
#   tools              — bước phát hành: `prisma migrate deploy` (lệnh mặc định), kèm công cụ quản trị
#                        (`npm run admin:create`, `npm run seed` cho máy dev). Chạy MỘT lần trước khi bật bản mới,
#                        không đặt trong lệnh khởi động API để nhiều instance không cùng migrate.
# ==============================================================================
ARG NODE_VERSION=24

# --- 1. Phụ thuộc đầy đủ (kể cả devDependencies để build) ---------------------
FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
# postinstall chạy `prisma generate` → cần schema trước khi `npm ci`
COPY package.json package-lock.json prisma7.config.ts ./
COPY prisma ./prisma
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# --- 2. Build -------------------------------------------------------------------
FROM deps AS build
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts
# Sinh lại Prisma Client vào src/generated (thư mục này bị .dockerignore loại khỏi ngữ cảnh) rồi build;
# nest build chạy plugin @nestjs/swagger theo nest-cli.json
RUN npx prisma generate && npx nest build

# --- 3. Chỉ phụ thuộc production -----------------------------------------------
FROM build AS prod-deps
RUN npm prune --omit=dev --no-audit --no-fund

# --- 4. Bước phát hành: migrate + công cụ quản trị -----------------------------
FROM build AS tools
ENV NODE_ENV=production
USER node
CMD ["npx", "prisma", "migrate", "deploy", "--config", "prisma7.config.ts"]

# --- 5. Image chạy API ----------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=5000 \
    API_PREFIX=api/v1
WORKDIR /app
# Tệp thuộc root, tiến trình chạy bằng user `node` → mã trong image không bị sửa lúc chạy.
# Tệp tải lên tạm thời ghi vào /tmp (os.tmpdir()), vẫn ghi được.
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 5000
# Liveness: GET /health (nằm ngoài API_PREFIX, công khai). Đặt HEALTHCHECK_URL nếu cần đường dẫn khác.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD ["node", "-e", "fetch(process.env.HEALTHCHECK_URL||`http://127.0.0.1:${process.env.PORT||5000}/health`,{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Nhận SIGTERM trực tiếp (exec form) → enableShutdownHooks đóng kết nối DB / Redis gọn gàng
CMD ["node", "dist/main.js"]
