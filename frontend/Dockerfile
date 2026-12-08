# syntax=docker/dockerfile:1.7
# ==============================================================================
# EduHub — image frontend (Next.js). Build:
#   docker build -t eduhub-frontend \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.example.edu.vn/api/v1 \
#     --build-arg NEXT_PUBLIC_GOOGLE_CLIENT_ID=xxx.apps.googleusercontent.com ./frontend
#
# Biến NEXT_PUBLIC_* được NHÚNG vào mã lúc build (cả CSP và rewrites trong next.config.ts) → đổi địa chỉ API
# thì phải build lại image. Chúng không phải bí mật.
#
# Hỗ trợ cả hai cấu hình next.config: có `output: "standalone"` thì chạy `node server.js` (image nhỏ);
# chưa có thì chạy `next start` với node_modules production.
# ==============================================================================
ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

FROM deps AS build
ARG NEXT_PUBLIC_API_URL=http://localhost:5000/api/v1
ARG NEXT_PUBLIC_SOCKET_URL=
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID=
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY=
ARG NEXT_PUBLIC_COOKIE_DOMAIN=
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_SOCKET_URL=${NEXT_PUBLIC_SOCKET_URL} \
    NEXT_PUBLIC_GOOGLE_CLIENT_ID=${NEXT_PUBLIC_GOOGLE_CLIENT_ID} \
    NEXT_PUBLIC_TURNSTILE_SITE_KEY=${NEXT_PUBLIC_TURNSTILE_SITE_KEY} \
    NEXT_PUBLIC_COOKIE_DOMAIN=${NEXT_PUBLIC_COOKIE_DOMAIN} \
    NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm run build
# Gom đúng những gì cần để chạy vào /out, tùy next.config có bật standalone hay không
RUN set -eu; mkdir -p /out; \
    if [ -f .next/standalone/server.js ]; then \
      cp -R .next/standalone/. /out/; \
      mkdir -p /out/.next; cp -R .next/static /out/.next/static; \
      cp -R public /out/public; \
    else \
      npm prune --omit=dev --no-audit --no-fund; \
      cp -R package.json next.config.ts public node_modules /out/; \
      mkdir -p /out/.next; cp -R .next/. /out/.next/; \
      rm -rf /out/.next/cache; \
    fi

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build /out ./
# Tệp thuộc root (chỉ đọc với tiến trình); bộ đệm ảnh / ISR của Next cần ghi vào .next/cache
RUN mkdir -p .next/cache && chown node:node .next/cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT||3000}/`,{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"]
CMD ["sh", "-c", "if [ -f server.js ]; then exec node server.js; else exec node node_modules/next/dist/bin/next start; fi"]
