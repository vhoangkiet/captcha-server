import { randomBytes } from "./crypto";

const ORDER_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newId(prefix: string): string {
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < b.length; i++) s += b[i].toString(36).padStart(2, "0");
  return `${prefix}_${s}`.slice(0, 40);
}

export function newOrderCode(): string {
  const bytes = randomBytes(8);
  let out = "CAP";
  for (let i = 0; i < 8; i++) {
    out += ORDER_ALPHABET[bytes[i] % ORDER_ALPHABET.length];
  }
  return out;
}
