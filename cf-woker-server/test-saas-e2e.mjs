// E2E SaaS CF Worker: chạy sau khi `wrangler dev` + D1 local đã sẵn sàng.
//
// Chuẩn bị:
//   cp .dev.vars.example .dev.vars   # đặt REQUIRE_AUTH=true
//   npm run db:migrate:local
//   npm run dev                     # terminal 1
//   npm run test:saas               # terminal 2
//
// Env tuỳ chọn: WORKER_URL, BOOTSTRAP_TOKEN, SEPAY_WEBHOOK_SECRET.
// Test dùng Dev mode (bootstrap nhiều admin) và chỉ tạo dữ liệu local.
import crypto from "node:crypto";
import fs from "node:fs";

const BASE = process.env.WORKER_URL || "http://127.0.0.1:8787";
const BOOT = process.env.BOOTSTRAP_TOKEN || "dev-bootstrap";
const SEPAY_SECRET = process.env.SEPAY_WEBHOOK_SECRET || "whsec_dev";
const RAW_KEY = "k5NZbgYM1FCYJfFzBqkWiuRIpKQ2rWgb";
const SAMPLES = JSON.parse(
  fs.readFileSync(new URL("../go-server/ctc/testdata/samples.json", import.meta.url), "utf8"),
);

let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("ASSERT: " + msg);
  passed++;
  console.log("  ✓", msg);
}

class Jar {
  constructor() {
    this.map = new Map();
  }
  absorb(res) {
    const all = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const c of all) {
      const first = c.split(";")[0];
      const i = first.indexOf("=");
      const k = first.slice(0, i);
      const v = first.slice(i + 1);
      if (v) this.map.set(k, v);
      else this.map.delete(k);
    }
  }
  header() {
    return [...this.map].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

async function req(jar, path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (jar && jar.header()) headers.cookie = jar.header();
  if (opts.json !== undefined) headers["content-type"] = "application/json";
  if (opts.raw !== undefined) headers["content-type"] = opts.contentType || "text/plain";
  if ((opts.method || "GET") !== "GET" && !headers["x-requested-with"]) {
    headers["x-requested-with"] = "XMLHttpRequest";
  }
  const res = await fetch(BASE + path, {
    method: opts.method || "GET",
    headers,
    body: opts.json !== undefined ? JSON.stringify(opts.json) : opts.raw,
    redirect: "manual",
  });
  if (jar) jar.absorb(res);
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

function encrypt(obj, key = RAW_KEY) {
  const c = crypto.createCipheriv("aes-256-cbc", Buffer.from(key), Buffer.alloc(16));
  return Buffer.concat([c.update(JSON.stringify(obj)), c.final()]).toString("base64");
}

function decrypt(b64, key = RAW_KEY) {
  const d = crypto.createDecipheriv("aes-256-cbc", Buffer.from(key), Buffer.alloc(16));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(b64, "base64")), d.final()]).toString("utf8"));
}

async function captcha(jar, payload) {
  const body = encrypt(payload);
  const res = await req(jar, "/", { method: "POST", raw: body, contentType: "application/json", headers: { msgType: "deCaptcha" } });
  if (res.status !== 200) return { status: res.status, data: null };
  return { status: res.status, data: decrypt(res.data) };
}

async function waitHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(BASE + "/healthz");
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Worker chưa sẵn sàng tại " + BASE);
}

async function main() {
  await waitHealth();
  console.log("health OK");

  const stamp = Date.now().toString(36);
  const adminUser = "admin_" + stamp;
  const user = "user_" + stamp;
  const password = "Passw0rd!123";

  // Bootstrap admin (dev cho phép nhiều)
  const adminJar = new Jar();
  let r = await req(null, "/v1/admin/bootstrap", {
    method: "POST",
    headers: { "x-bootstrap-token": BOOT },
    json: { username: adminUser, password },
  });
  ok([201, 403].includes(r.status), "bootstrap admin (201 mới / 403 nếu đã có)");
  if (r.status === 201) {
    r = await req(adminJar, "/v1/auth/login", { method: "POST", json: { username: adminUser, password } });
    ok(r.status === 200, "login admin");
  } else {
    // production lock: không thể tạo admin mới, dừng phần admin
    console.log("  ! bootstrap bị khoá (production mode?) — bỏ qua test admin");
  }
  const canAdmin = adminJar.header() !== "";

  // Plans
  r = await req(null, "/v1/plans");
  ok(r.status === 200, "GET /v1/plans");
  const plans = Array.isArray(r.data) ? r.data : r.data?.items || [];
  ok(plans.length >= 4, "seed >= 4 gói");
  const trial = plans.find((p) => p.code === "trial");
  const basic = plans.find((p) => p.code === "basic");
  const pro = plans.find((p) => p.code === "pro");
  ok(trial && basic && pro, "có trial/basic/pro");

  // Register + login user
  const userJar = new Jar();
  r = await req(null, "/v1/auth/register", { method: "POST", json: { username: user, password, email: `${user}@example.com` } });
  ok(r.status === 201, "register user");
  r = await req(userJar, "/v1/auth/login", { method: "POST", json: { username: user, password } });
  ok(r.status === 200, "login user");
  r = await req(userJar, "/v1/me");
  ok(r.status === 200 && r.data?.user?.username === user, "GET /v1/me");

  // Trial
  r = await req(userJar, "/v1/orders", { method: "POST", json: { plan_id: trial.id } });
  ok([200, 201].includes(r.status), "tạo trial order");
  const trialOrder = r.data;
  r = await req(userJar, "/v1/me");
  ok(r.status === 200 && r.data?.subscription, "user có subscription sau trial");
  ok(r.data.trial_used === true, "trial_used=true");
  r = await req(userJar, "/v1/orders", { method: "POST", json: { plan_id: trial.id } });
  ok(r.status === 409 && r.data?.error?.code === "TRIAL_USED", "trial lần 2 bị chặn");

  // API key
  r = await req(userJar, "/v1/me/api-keys", { method: "POST", json: { label: "E2E", bound_username: "nhanvat1" } });
  ok(r.status === 201 && typeof r.data?.key === "string" && r.data.key.startsWith("cap_"), "tạo API key");
  const apiKey = r.data.key;

  // Captcha success
  let solved = null;
  for (const s of SAMPLES.slice(0, 8)) {
    const out = await captcha(userJar, { captchaText: s.bitmap, userName: "nhanvat1", apiKey });
    if (out.data?.status === 1) {
      solved = out.data;
      break;
    }
  }
  ok(solved && typeof solved.captcha === "string", "giải captcha bằng API key");

  // Auth errors
  let out = await captcha(userJar, { captchaText: SAMPLES[0].bitmap, userName: "nhanvat1" });
  ok(out.data?.code === "AUTH_REQUIRED", "thiếu key → AUTH_REQUIRED");
  out = await captcha(userJar, { captchaText: SAMPLES[0].bitmap, userName: "nhanvat1", apiKey: "cap_sai" });
  ok(out.data?.code === "INVALID_KEY", "key sai → INVALID_KEY");
  out = await captcha(userJar, { captchaText: SAMPLES[0].bitmap, userName: "nhanvat_khac", apiKey });
  ok(out.data?.code === "ACCOUNT_MISMATCH", "sai userName → ACCOUNT_MISMATCH");

  // Usage
  r = await req(userJar, "/v1/me/usage?days=30");
  ok(r.status === 200 && Array.isArray(r.data?.items), "GET /v1/me/usage");

  // Paid order + admin confirm
  if (canAdmin) {
    r = await req(userJar, "/v1/orders", { method: "POST", json: { plan_id: basic.id } });
    ok([200, 201].includes(r.status) && r.data?.code, "tạo order basic");
    const order = r.data;
    r = await req(adminJar, `/v1/admin/orders/${order.id}/confirm`, { method: "POST", json: { payment_ref: "E2E-" + Date.now() } });
    ok(r.status === 200 || r.status === 204, "admin confirm order");
    r = await req(userJar, "/v1/me");
    ok(r.data?.subscription?.plan?.code === "basic", "user lên gói basic");

    r = await req(userJar, `/v1/orders/${order.id}/cancel`, { method: "POST" });
    ok(r.status === 409, "không huỷ được đơn đã paid");

    // Huỷ đơn pending, admin confirm sau đó phải fail.
    r = await req(userJar, "/v1/orders", { method: "POST", json: { plan_id: basic.id } });
    ok(r.status === 201 && r.data?.id, "tạo đơn pending để huỷ");
    const cancellable = r.data;
    r = await req(userJar, `/v1/orders/${cancellable.id}/cancel`, { method: "POST" });
    ok(r.status === 200 && r.data?.status === "cancelled", "user huỷ đơn pending");
    r = await req(adminJar, `/v1/admin/orders/${cancellable.id}/confirm`, { method: "POST", json: {} });
    ok(r.status === 409, "admin không confirm được đơn đã huỷ");

    // SePay webhook
    r = await req(userJar, "/v1/orders", { method: "POST", json: { plan_id: pro.id } });
    ok([200, 201].includes(r.status) && r.data?.code, "tạo order pro");
    const proOrder = r.data;
    const ts = Math.floor(Date.now() / 1000).toString();
    const payload = {
      id: Math.floor(Date.now() / 1000),
      gateway: "MBBank",
      transactionDate: "2026-12-11 01:30:00",
      accountNumber: "0123456789",
      subAccount: "",
      code: proOrder.code,
      content: proOrder.code + " chuyen tien",
      transferType: "in",
      description: "E2E",
      transferAmount: proOrder.amount_vnd,
      accumulated: 0,
      referenceCode: "FT" + Date.now(),
    };
    const raw = JSON.stringify(payload);
    const sig = crypto.createHmac("sha256", SEPAY_SECRET).update(`${ts}.${raw}`).digest("hex");
    r = await req(null, "/v1/payments/sepay/webhook", {
      method: "POST",
      raw,
      contentType: "application/json",
      headers: { "x-sepay-signature": "sha256=" + sig, "x-sepay-timestamp": ts },
    });
    ok(r.status === 200 && r.data?.success === true, "SePay webhook kích hoạt");
    r = await req(userJar, "/v1/me");
    const exp1 = r.data?.subscription?.expires_at;
    ok(r.data?.subscription?.plan?.code === "pro", "user lên gói pro");
    // duplicate
    r = await req(null, "/v1/payments/sepay/webhook", {
      method: "POST",
      raw,
      contentType: "application/json",
      headers: { "x-sepay-signature": "sha256=" + sig, "x-sepay-timestamp": ts },
    });
    ok(r.status === 200, "webhook lặp 200");
    r = await req(userJar, "/v1/me");
    ok(r.data?.subscription?.expires_at === exp1, "webhook lặp không cộng ngày");

    r = await req(adminJar, `/v1/admin/orders/${order.id}/refund`, { method: "POST", json: { cancel_subscription: true } });
    ok(r.status === 200 || r.status === 204, "admin refund order basic");
    r = await req(userJar, "/v1/me");
    ok(r.data?.subscription?.plan?.code === "pro", "refund basic không ảnh hưởng gói pro");

    // Block
    r = await req(adminJar, `/v1/admin/users/${r.data.user.id}/status`, { method: "POST", json: { status: "blocked" } });
    ok([200, 204].includes(r.status), "admin block user");
    r = await req(userJar, "/v1/me");
    ok(r.status === 401, "session bị đá sau block");
    out = await captcha(userJar, { captchaText: SAMPLES[0].bitmap, userName: "nhanvat1", apiKey });
    ok(out.data?.code === "USER_BLOCKED", "captcha user bị block");
    // unblock id lấy lại từ admin users
    r = await req(adminJar, `/v1/admin/users?q=${encodeURIComponent(user)}`);
    const target = (r.data?.items || [])[0];
    if (target) {
      await req(adminJar, `/v1/admin/users/${target.id}/status`, { method: "POST", json: { status: "active" } });
    }

    // Stats
    r = await req(adminJar, "/v1/admin/stats");
    ok(r.status === 200 && r.data?.users && r.data?.orders, "admin stats");

    // Quota: plan 1 lượt/ngày
    const qcode = "qtest_" + stamp;
    r = await req(adminJar, "/v1/admin/plans", {
      method: "POST",
      json: { code: qcode, name: "Quota Test", price_vnd: 1000, duration_days: 30, daily_quota: 1, monthly_quota: 10, rate_limit_per_min: 60, max_api_keys: 1, active: true, features: [] },
    });
    ok(r.status === 201 && r.data?.id, "tạo plan quota test");
    const qplan = r.data;

    const quser = "quser_" + stamp;
    const qjar = new Jar();
    r = await req(null, "/v1/auth/register", { method: "POST", json: { username: quser, password } });
    ok(r.status === 201, "register quota user");
    r = await req(qjar, "/v1/auth/login", { method: "POST", json: { username: quser, password } });
    ok(r.status === 200, "login quota user");
    r = await req(adminJar, `/v1/admin/users?q=${encodeURIComponent(quser)}`);
    const qtarget = (r.data?.items || []).find((u) => u.username === quser);
    ok(qtarget?.id, "tìm quota user");
    r = await req(adminJar, `/v1/admin/users/${qtarget.id}/grant`, { method: "POST", json: { plan_id: qplan.id } });
    ok([200, 201].includes(r.status), "grant plan quota");
    // Đang có gói trả phí → không được dùng trial.
    r = await req(qjar, "/v1/orders", { method: "POST", json: { plan_id: trial.id } });
    ok(r.status === 409 && r.data?.error?.code === "TRIAL_NOT_AVAILABLE", "chặn trial khi đang có gói trả phí");
    r = await req(qjar, "/v1/me/api-keys", { method: "POST", json: { label: "Quota", bound_username: "qchar" } });
    ok(r.status === 201 && r.data?.key, "tạo key quota user");
    const qkey = r.data.key;
    let qfirst = null;
    for (const s of SAMPLES.slice(0, 5)) {
      const out = await captcha(qjar, { captchaText: s.bitmap, userName: "qchar", apiKey: qkey });
      if (out.data?.status === 1) { qfirst = out.data; break; }
    }
    ok(qfirst, "request 1 quota được phép");
    const qsecond = await captcha(qjar, { captchaText: SAMPLES[0].bitmap, userName: "qchar", apiKey: qkey });
    ok(qsecond.data?.code === "DAILY_LIMIT", "request 2 bị DAILY_LIMIT");
    r = await req(adminJar, `/v1/admin/users/${qtarget.id}/revoke-keys`, { method: "POST", json: {} });
    ok(r.status === 200 && r.data?.revoked === 1, "admin thu hồi API key");
    const qrevoked = await captcha(qjar, { captchaText: SAMPLES[0].bitmap, userName: "qchar", apiKey: qkey });
    ok(qrevoked.data?.code === "KEY_REVOKED", "key đã thu hồi bị chặn");
  }

  console.log(`\nPASS: ${passed} checks`);
}

main().catch((e) => {
  console.error("\nFAIL:", e.stack || e.message);
  process.exit(1);
});
