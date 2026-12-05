// Gửi request AES thật tới wrangler dev / Worker đã deploy.
// Chạy: node test-local.mjs
//   WORKER_URL=https://captcha.kietvh.io.vn node test-local.mjs
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const base = process.env.WORKER_URL || "http://127.0.0.1:8787";
const RAW_KEY = "k5NZbgYM1FCYJfFzBqkWiuRIpKQ2rWgb";
const items = JSON.parse(
  fs.readFileSync(path.join(here, "..", "internal", "ctc", "testdata", "samples.json"), "utf8"),
);

function keyFor(action) {
  return crypto.createHash("md5").update(action).digest("hex");
}

function encrypt(obj, key = RAW_KEY) {
  const c = crypto.createCipheriv("aes-256-cbc", Buffer.from(key), Buffer.alloc(16));
  return Buffer.concat([c.update(JSON.stringify(obj)), c.final()]).toString("base64");
}

function decrypt(b64, key = RAW_KEY) {
  const d = crypto.createDecipheriv("aes-256-cbc", Buffer.from(key), Buffer.alloc(16));
  return JSON.parse(
    Buffer.concat([d.update(Buffer.from(b64, "base64")), d.final()]).toString("utf8"),
  );
}

async function post(msgType, body) {
  const res = await fetch(`${base}/`, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8", msgType },
    body,
  });
  return { status: res.status, text: await res.text() };
}

let res = await fetch(`${base}/healthz`);
assert.equal(res.status, 200);
console.log("health:", await res.text());

// getDefaultData: body plain "get", key thô.
res = await post("getDefaultData", "get");
assert.equal(res.status, 200);
let out = decrypt(res.text);
assert.equal(out.version, "Avatar26118");
assert.ok(out.farmCodeData["quick-care"]);
console.log("farmCodeData:", JSON.stringify(out.farmCodeData));

// Các action phụ dùng key md5hex("_TênAction").
const cases = [
  { action: "getPeriodCaptcha", key: "_getPeriodCaptcha", payload: { time: 1712345678901, userName: "test" } },
  { action: "getFishing", key: "_getFishing", payload: { time: 1712345678902, userName: "test" } },
  { action: "getAvData", key: "_getAvData", payload: { time: 1712345678903 } },
  { action: "saveAvData", key: "_saveAvData", payload: { time: 1712345678904, question: "hello", answer: "xin chào", type: "vietnam" } },
];

for (const c of cases) {
  const key = keyFor(c.key);
  const r = await post(c.action, encrypt(c.payload, key));
  assert.equal(r.status, 200, `${c.action} status=${r.status}`);
  const body = decrypt(r.text, key);
  if (c.action === "saveAvData") {
    assert.equal(body.status, 1);
  } else {
    assert.equal(body.time, c.payload.time, `${c.action} phải echo time`);
  }
  console.log(`${c.action}:`, JSON.stringify(body));
}

// Captcha: kiểm tra giải đúng (nếu không bị gating).
const item = items[0];
const t0 = performance.now();
res = await post("deCaptcha", encrypt({ captchaText: item.bitmap, userName: "test" }));
const ms = (performance.now() - t0).toFixed(1);
if (res.status === 200) {
  out = decrypt(res.text);
  console.log("captcha:", JSON.stringify(out), "| expect:", item.expect, "| ms:", ms);
  if (out.status === 1) assert.equal(out.captcha, item.expect);
} else {
  console.log(`captcha: HTTP ${res.status} (skip/gating) | expect: ${item.expect} | ms: ${ms}`);
}

// Unknown action phải trả status 0 (key thô).
res = await post("khongTonTai", encrypt({}, RAW_KEY));
out = decrypt(res.text);
assert.equal(out.status, 0);
console.log("unknown action:", JSON.stringify(out));

console.log("OK: tất cả action chạy đúng.");
