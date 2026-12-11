// Time helpers (Asia/Ho_Chi_Minh).
const TZ = "Asia/Ho_Chi_Minh";
const FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parts(ms: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of FORMATTER.formatToParts(new Date(ms))) {
    if (p.type !== "literal") out[p.type] = p.value;
  }
  return out;
}

export function nowMs(): number {
  return Date.now();
}

export function toIso(ms: number): string {
  return new Date(ms).toISOString();
}

export function fromIso(s: string): number {
  return Date.parse(s);
}

export function dayKey(ms: number): string {
  const p = parts(ms);
  return `${p.year}-${p.month}-${p.day}`;
}

export function monthKey(ms: number): string {
  const p = parts(ms);
  return `${p.year}-${p.month}`;
}

export function minuteKey(ms: number): string {
  const p = parts(ms);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function msFromDays(days: number): number {
  return days * 24 * 60 * 60 * 1000;
}

/** Số ngày lịch còn lại theo Asia/Ho_Chi_Minh (hết hạn hôm nay = 0). */
export function calendarDaysLeft(now: number, expires: number): number {
  const [ay, am, ad] = dayKey(now).split("-").map(Number);
  const [by, bm, bd] = dayKey(expires).split("-").map(Number);
  const d = Math.floor((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / (24 * 60 * 60 * 1000));
  return d < 0 ? 0 : d;
}
