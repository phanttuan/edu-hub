// Cấu hình PM2 cho máy chủ chạy EduHub không qua Docker (dùng bởi scripts/deploy/deploy.sh).
//   APP_DIR  — thư mục mã nguồn (git checkout), mặc định /opt/eduhub
//   RUN_DIR  — thư mục bản frontend đang chạy (standalone), mặc định /opt/eduhub-run
//   TUNNEL_TOKEN_FILE — tệp chứa token Cloudflare Tunnel (không bắt buộc)
const fs = require('fs');

const APP_DIR = process.env.APP_DIR || '/opt/eduhub';
const RUN_DIR = process.env.RUN_DIR || '/opt/eduhub-run';
const TOKEN_FILE = process.env.TUNNEL_TOKEN_FILE || '/root/.cloudflared-token';

const apps = [
  {
    name: 'eduhub-backend',
    cwd: `${APP_DIR}/backend`, // đọc backend/.env từ đây
    script: 'dist/main.js',
    exec_mode: 'fork', // Socket.IO cần phiên dính một tiến trình → không chạy cluster
    instances: 1,
    max_memory_restart: '1G',
    kill_timeout: 30000, // chờ việc nền đang chạy kết thúc (worker dừng êm tối đa 25 giây)
    env: { NODE_ENV: 'production' },
  },
  {
    name: 'eduhub-frontend',
    cwd: `${RUN_DIR}/frontend`,
    script: 'server.js', // Next.js output: standalone
    exec_mode: 'cluster', // 2 tiến trình → pm2 reload lần lượt, không gián đoạn khi triển khai
    instances: 2,
    max_memory_restart: '512M',
    env: { NODE_ENV: 'production', PORT: '3000', HOSTNAME: '127.0.0.1', NEXT_TELEMETRY_DISABLED: '1' },
  },
];

if (fs.existsSync(TOKEN_FILE)) {
  apps.push({
    name: 'cloudflared',
    script: '/usr/local/bin/cloudflared',
    args: 'tunnel --no-autoupdate run',
    interpreter: 'none',
    env: { TUNNEL_TOKEN: fs.readFileSync(TOKEN_FILE, 'utf8').trim() },
  });
}

module.exports = { apps };
