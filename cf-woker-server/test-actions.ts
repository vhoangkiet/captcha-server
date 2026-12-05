// Test logic thuần TypeScript (không cần wrangler): MD5, AES protocol, payload action.
// Chạy: npm test
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { md5hex } from "./src/md5";
import { decryptText, deriveKey, encryptJson } from "./src/protocol";
import {
  DEFAULT_GAME_CONFIG,
  defaultDataResponse,
  gameActionPayload,
  makeGameConfig,
} from "./src/game";

const KEY = "k5NZbgYM1FCYJfFzBqkWiuRIpKQ2rWgb";

test("md5hex khớp node:crypto", () => {
  const samples = ["", "abc", "_getPeriodCaptcha", "_getFishing", "xin chào", "a".repeat(1000)];
  for (const s of samples) {
    const want = crypto.createHash("md5").update(s, "utf8").digest("hex");
    assert.equal(md5hex(s), want, `md5(${JSON.stringify(s)})`);
  }
});

test("deriveKey trả hex 32 ký tự", () => {
  for (const action of ["_getPeriodCaptcha", "_getFishing", "_getAvData", "_saveAvData"]) {
    const want = crypto.createHash("md5").update(action).digest("hex");
    const got = deriveKey(action);
    assert.equal(got, want);
    assert.equal(got.length, 32);
  }
});

test("AES roundtrip với Unicode", async () => {
  const value = { time: 1712345678901, message: "Captcha: không giới hạn" };
  const enc = await encryptJson(value, KEY);
  assert.equal(JSON.parse(await decryptText(enc, KEY)).message, value.message);

  // Giải mã bằng client Node để chắc chắn đúng format base64 + IV 0 + PKCS#7.
  const d = crypto.createDecipheriv("aes-256-cbc", Buffer.from(KEY), Buffer.alloc(16));
  const plain = Buffer.concat([d.update(Buffer.from(enc, "base64")), d.final()]);
  assert.deepEqual(JSON.parse(plain.toString("utf8")), value);
});

test("AES nhận key md5 hex như client", async () => {
  const key = deriveKey("_getFishing");
  const value = { time: 1712345678902, userName: "test" };
  const c = crypto.createCipheriv("aes-256-cbc", Buffer.from(key), Buffer.alloc(16));
  const body = Buffer.concat([c.update(JSON.stringify(value)), c.final()]).toString("base64");
  assert.deepEqual(JSON.parse(await decryptText(body, key)), value);
});

test("getDefaultData có farmCodeData + listMap/listMenu hợp lệ", () => {
  const out = defaultDataResponse(makeGameConfig({}));
  assert.equal(out.version, "Avatar26118");
  assert.equal(out.isEventSupport, true);
  assert.equal(out.listMap, "0");
  assert.equal(out.listMenu, "Auto-0");
  assert.ok(Array.isArray(out.farmCodeData["quick-care"]));
  assert.ok(Array.isArray(out.farmCodeData["quick-buy-products"]));
  assert.ok(Array.isArray(out.eventMatchingNoti));
});

test("GAME_CONFIG override giữ default cho field thiếu", () => {
  const g = makeGameConfig({ mainNoti: "hello", farmCodeData: { "quick-care": [1, 2, 3] } });
  assert.equal(g.mainNoti, "hello");
  assert.equal(g.version, DEFAULT_GAME_CONFIG.version);
  assert.deepEqual(g.farmCodeData["quick-care"], [1, 2, 3]);
  assert.deepEqual(g.farmCodeData["quick-buy-products"], [43, 1, 2]);
});

test("action payload echo đúng time", () => {
  const g = makeGameConfig({});
  const period = gameActionPayload("getperiodcaptcha", { time: 1712345678901 }, g);
  assert.deepEqual(period, { time: 1712345678901, message: g.periodCaptchaMessage });

  const fishing = gameActionPayload("getfishing", { time: 1712345678902 }, g);
  assert.equal(fishing?.time, 1712345678902);
  assert.equal(fishing?.status, 1);
  assert.deepEqual(fishing?.color2, [0, 0, 0]);

  const av = gameActionPayload("getavdata", { time: 1712345678903 }, g);
  assert.equal(av?.time, 1712345678903);
  assert.ok(Array.isArray(av?.english));
  assert.ok(Array.isArray(av?.vietnam));

  assert.deepEqual(gameActionPayload("saveavdata", { time: 1 }, g), { status: 1 });
});

test("getAvData base64 UTF-8 giống Go", () => {
  const g = makeGameConfig({
    avEnglish: [{ question: "hello", answer: "world" }],
    avVietnam: [{ question: "xin chào", answer: "tạm biệt" }],
  });
  const out = gameActionPayload("getavdata", { time: 1 }, g) as {
    english: { question: string; answer: string }[];
    vietnam: { question: string; answer: string }[];
  };
  assert.equal(Buffer.from(out.english[0].question, "base64").toString("utf8"), "hello");
  assert.equal(Buffer.from(out.vietnam[0].question, "base64").toString("utf8"), "xin chào");
  assert.equal(Buffer.from(out.vietnam[0].answer, "base64").toString("utf8"), "tạm biệt");
});
