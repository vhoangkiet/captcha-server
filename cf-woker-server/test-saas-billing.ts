import test from "node:test";
import assert from "node:assert/strict";
import { newOrderCode } from "./src/lib/ids";
import { hmacSha256Hex, hmacSha256Verify, timingSafeEqual } from "./src/lib/crypto";

const CODE_REGEX = /CAP[A-Z0-9]{8}/gi;

test("order code format", () => {
  for (let i = 0; i < 100; i++) {
    const c = newOrderCode();
    assert.match(c, /^CAP[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  }
});

test("memo extraction: one code", () => {
  const text = "Thanh toan CAPABCD1234";
  const codes = Array.from(new Set((text.match(CODE_REGEX) || []).map((c) => c.toUpperCase())));
  assert.equal(codes.length, 1);
  assert.equal(codes[0], "CAPABCD1234");
});

test("memo extraction: multiple distinct codes", () => {
  const text = "CAPAAAAAAAA CAPBBBBBBBB";
  const codes = Array.from(new Set((text.match(CODE_REGEX) || []).map((c) => c.toUpperCase())));
  assert.equal(codes.length, 2);
});

test("memo extraction: no code", () => {
  const text = "chuyen khoan";
  const codes = Array.from(new Set((text.match(CODE_REGEX) || []).map((c) => c.toUpperCase())));
  assert.equal(codes.length, 0);
});

test("hmac verify correct/incorrect", async () => {
  const sig = await hmacSha256Hex("secret", "data");
  assert.equal(await hmacSha256Verify("secret", "data", sig), true);
  assert.equal(await hmacSha256Verify("secret", "data", "00" + sig.slice(2)), false);
  assert.equal(await hmacSha256Verify("wrong", "data", sig), false);
});

test("timingSafeEqual", () => {
  assert.equal(timingSafeEqual("abc", "abc"), true);
  assert.equal(timingSafeEqual("abc", "abd"), false);
});
