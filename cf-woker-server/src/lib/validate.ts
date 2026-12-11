export function validateUsername(u: string): string | null {
  if (typeof u !== "string") return "username không hợp lệ";
  if (u.length < 3 || u.length > 32) return "username từ 3 đến 32 ký tự";
  if (!/^[a-zA-Z0-9_.-]+$/.test(u)) return "username chỉ gồm chữ, số, _, ., -";
  return null;
}

export function validatePassword(p: string): string | null {
  if (typeof p !== "string") return "password không hợp lệ";
  if (p.length < 6 || p.length > 128) return "password từ 6 đến 128 ký tự";
  return null;
}

export function validateEmail(e: string | null | undefined): string | null {
  if (e === undefined || e === null || e === "") return null;
  if (typeof e !== "string") return "email không hợp lệ";
  if (e.length > 254) return "email quá dài";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return "email không hợp lệ";
  return null;
}

export function sanitizeUsername(u: string): string {
  return u.trim();
}
