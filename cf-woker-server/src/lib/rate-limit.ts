// Rate limiter in-memory theo isolate. Chỉ là lớp giảm lạm dụng cục bộ;
// production nên bật thêm Cloudflare WAF Rate Limiting Rules.
const buckets = new Map<string, { start: number; count: number }>();

export function allow(key: string, limit: number, windowMs: number): boolean {
  if (limit <= 0) return true;
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now - b.start >= windowMs) {
    buckets.set(key, { start: now, count: 1 });
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) {
        if (now - v.start >= windowMs) buckets.delete(k);
      }
    }
    return true;
  }
  if (b.count >= limit) return false;
  b.count++;
  return true;
}

export function resetRateLimits(): void {
  buckets.clear();
}
