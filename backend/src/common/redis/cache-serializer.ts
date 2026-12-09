/**
 * JSON có đánh dấu kiểu cho dữ liệu Prisma: BigInt (id) và Date không tự đi qua JSON.stringify / JSON.parse được.
 * Kết quả đọc từ cache phải giống hệt kết quả đọc từ DB (service phía trên so sánh id BigInt, format Date…).
 */
const BIGINT_TAG = '__bigint__';
const DATE_TAG = '__date__';

export function serialize(value: unknown): string {
  return JSON.stringify(value, function replacer(this: Record<string, unknown>, key, val) {
    // JSON.stringify gọi Date.toJSON() TRƯỚC khi vào replacer → phải nhìn giá trị gốc trên object cha
    const raw = this[key];
    if (raw instanceof Date) return { [DATE_TAG]: raw.toISOString() };
    if (typeof val === 'bigint') return { [BIGINT_TAG]: val.toString() };
    return val;
  });
}

export function deserialize<T>(text: string): T {
  return JSON.parse(text, (_key, val) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const keys = Object.keys(val);
      if (keys.length === 1) {
        if (keys[0] === BIGINT_TAG) return BigInt(val[BIGINT_TAG]);
        if (keys[0] === DATE_TAG) return new Date(val[DATE_TAG]);
      }
    }
    return val;
  }) as T;
}
