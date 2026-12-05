// AES-256-CBC + base64 giống internal/protocol/protocol.go:
// key 32 byte ASCII, IV = 16 byte 0, padding PKCS#7 (Web Crypto tự thêm/bỏ).
import { md5hex } from "./md5.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ZERO_IV = new Uint8Array(16);
const keyCache = new Map();

export function b64ToBytes(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64(bytes) {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

export function textToB64(s) {
  return bytesToB64(encoder.encode(s));
}

function importKey(keyText) {
  let p = keyCache.get(keyText);
  if (!p) {
    p = crypto.subtle.importKey(
      "raw",
      encoder.encode(keyText),
      "AES-CBC",
      false,
      ["encrypt", "decrypt"],
    );
    keyCache.set(keyText, p);
  }
  return p;
}

/** Client gửi base64(AES(json)); trả về chuỗi JSON đã giải mã. */
export async function decryptText(body, keyText) {
  const raw = b64ToBytes(String(body).trim());
  if (raw.length === 0 || raw.length % 16 !== 0) {
    throw new Error("ciphertext không hợp lệ");
  }
  const plain = await crypto.subtle.decrypt(
    { name: "AES-CBC", iv: ZERO_IV },
    await importKey(keyText),
    raw,
  );
  return decoder.decode(plain);
}

/** Trả về base64(AES(JSON.stringify(value))). */
export async function encryptJson(value, keyText) {
  const data = encoder.encode(JSON.stringify(value));
  const enc = await crypto.subtle.encrypt(
    { name: "AES-CBC", iv: ZERO_IV },
    await importKey(keyText),
    data,
  );
  return bytesToB64(new Uint8Array(enc));
}

/** key = md5hex(tên action) — đúng như tv.j() phía client. */
export function deriveKey(actionName) {
  return md5hex(actionName);
}
