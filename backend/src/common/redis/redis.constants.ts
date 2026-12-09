/** Token DI của client ioredis dùng chung (null khi chưa cấu hình REDIS_URL → mọi thứ chạy in-memory) */
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

/** Tiền tố mặc định cho mọi khóa trong Redis (một instance Upstash có thể dùng chung cho nhiều dự án) */
export const DEFAULT_REDIS_KEY_PREFIX = 'eduhub:';
