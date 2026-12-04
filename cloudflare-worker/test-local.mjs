// Gửi request AES thật tới wrangler dev (mặc định http://127.0.0.1:8787).
// Chạy: node test-local.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const base = process.env.WORKER_URL || "http://127.0.0.1:8787";
const key = Buffer.from("k5NZbgYM1FCYJfFzBqkWiuRIpKQ2rWgb");
const items = JSON.parse(
  fs.readFileSync(path.join(here, "..", "internal", "ctc", "testdata", "samples.json"), "utf8"),
);
const item = items[0];

function encrypt(obj) {
  const c = crypto.createCipheriv("aes-256-cbc", key, Buffer.alloc(16));
  return Buffer.concat([c.update(JSON.stringify(obj)), c.final()]).toString("base64");
}

function decrypt(b64) {
  const d = crypto.createDecipheriv("aes-256-cbc", key, Buffer.alloc(16));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(b64, "base64")), d.final()]).toString());
}

let res = await fetch(`${base}/healthz`);
console.log("health:", await res.text());

res = await fetch(`${base}/`, {
  method: "POST",
  headers: { msgType: "getDefaultData" },
  body: "get",
});
const cfg = decrypt(await res.text());
console.log("farmCodeData:", JSON.stringify(cfg.farmCodeData));

const t0 = performance.now();
res = await fetch(`${base}/`, {
  method: "POST",
  headers: { msgType: "deCaptcha" },
  body: encrypt({ captchaText: item.bitmap, userName: "test" }),
});
const out = decrypt(await res.text());
console.log("captcha:", out, "| expect:", item.expect, "| ms:", (performance.now() - t0).toFixed(1));
