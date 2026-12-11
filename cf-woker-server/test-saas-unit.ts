import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, sha256Hex, timingSafeEqual, hmacSha256Hex, generateApiKey, generateSessionToken } from "./src/lib/crypto";
import { dayKey, monthKey, minuteKey, toIso } from "./src/lib/time";
import { newId, newOrderCode } from "./src/lib/ids";
import { validateUsername, validatePassword, validateEmail } from "./src/lib/validate";

test("password hash/verify", async () => {
  const h = await hashPassword("secret123");
  assert.ok(h.startsWith("pbkdf2_sha256$210000$"));
  assert.equal(await verifyPassword("secret123", h), true);
  assert.equal(await verifyPassword("wrong", h), false);
});

test("sha256 hex", async () => {
  const h = await sha256Hex("abc");
  assert.equal(h, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("timingSafeEqual", () => {
  assert.equal(timingSafeEqual("abc", "abc"), true);
  assert.equal(timingSafeEqual("abc", "abd"), false);
  assert.equal(timingSafeEqual("abc", "abcd"), false);
});

test("hmac sha256", async () => {
  const h = await hmacSha256Hex("key", "data");
  assert.equal(h.length, 64);
});

test("api key format", () => {
  const g = generateApiKey();
  assert.match(g.plaintext, /^cap_[A-Za-z0-9_-]+$/);
  assert.equal(g.prefix.length, 12);
});

test("session token", () => {
  const t = generateSessionToken();
  assert.ok(t.length >= 32);
});

test("ids", () => {
  assert.match(newId("usr"), /^usr_/);
  const code = newOrderCode();
  assert.match(code, /^CAP[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
});

test("time keys", () => {
  const ms = Date.parse("2026-12-11T01:30:00.000Z");
  const d = dayKey(ms);
  assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(monthKey(ms), /^\d{4}-\d{2}$/);
  assert.match(minuteKey(ms), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  assert.equal(toIso(ms), "2026-12-11T01:30:00.000Z");
});

test("validate", () => {
  assert.equal(validateUsername("abc"), null);
  assert.ok(validateUsername("ab") !== null);
  assert.ok(validateUsername("a b") !== null);
  assert.equal(validatePassword("123456"), null);
  assert.ok(validatePassword("123") !== null);
  assert.equal(validateEmail(""), null);
  assert.equal(validateEmail("a@b.com"), null);
  assert.ok(validateEmail("bad") !== null);
});
