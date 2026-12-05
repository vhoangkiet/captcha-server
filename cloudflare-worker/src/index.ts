// Cloudflare Worker cho captcha J2ME.
// - AES-256-CBC + base64 giống hệt captcha-server (Go).
// - Chạy model CNN-CTC bằng TypeScript (không cần Python/Go).
// - Port đủ action của backend upxu.net: deCaptcha, getDefaultData,
//   getPeriodCaptcha, getFishing, getAvData, saveAvData.
import modelBin from "../ctc_model.bin";
import { loadModel, solve } from "./model";
import { decryptText, deriveKey, encryptJson } from "./protocol";
import {
  defaultDataResponse,
  gameActionPayload,
  makeGameConfig,
  type GameConfig,
} from "./game";
import { InMemoryUserRepository, InMemorySubscriptionRepository } from "./infrastructure/storage/in-memory";
import { getUserInfo, parseSeed } from "./application/license-service";
import type { User } from "./domain/user";
import type { Subscription } from "./domain/subscription";

interface Env {
  AES_KEY?: string;
  MIN_CONFIDENCE?: string;
  REPLY_MODE?: string;
  GAME_CONFIG?: string;
  USERS_JSON?: string;
  SUBSCRIPTIONS_JSON?: string;
}

type ReplyMode = "guess" | "skip" | "collect" | "disable";

interface Config {
  aesKey: string;
  minConfidence: number;
  replyMode: ReplyMode;
  game: GameConfig;
}

const DEFAULT_KEY = "k5NZbgYM1FCYJfFzBqkWiuRIpKQ2rWgb";
const DEFAULT_MIN_CONFIDENCE = 0.6;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const encoder = new TextEncoder();

// Action phụ dùng key = md5hex("_TênAction") — đúng như tv.j() phía client.
const DERIVED_ACTIONS: Record<string, string> = {
  getperiodcaptcha: "_getPeriodCaptcha",
  getfishing: "_getFishing",
  getavdata: "_getAvData",
  saveavdata: "_saveAvData",
};

const model = loadModel(modelBin);
const stats = { started: 0, total: 0, solved: 0, failed: 0 };
const configCache = new WeakMap<object, Config>();

function readConfig(env: Env | undefined): Config {
  if (env && typeof env === "object" && configCache.has(env)) return configCache.get(env)!;

  const source: Env = env && typeof env === "object" ? env : {};
  let aesKey = typeof source.AES_KEY === "string" ? source.AES_KEY.trim() : "";
  const keyLen = encoder.encode(aesKey).length;
  if (keyLen !== 16 && keyLen !== 24 && keyLen !== 32) aesKey = DEFAULT_KEY;

  let minConfidence = Number.parseFloat(source.MIN_CONFIDENCE ?? "");
  if (!Number.isFinite(minConfidence) || minConfidence <= 0 || minConfidence >= 1) {
    minConfidence = DEFAULT_MIN_CONFIDENCE;
  }

  let replyMode = String(source.REPLY_MODE || "guess").trim().toLowerCase();
  if (!["guess", "skip", "collect", "disable"].includes(replyMode)) replyMode = "guess";

  let gameOverrides: unknown = {};
  if (typeof source.GAME_CONFIG === "string" && source.GAME_CONFIG.trim() !== "") {
    try {
      gameOverrides = JSON.parse(source.GAME_CONFIG);
    } catch (e) {
      console.log("GAME_CONFIG không phải JSON hợp lệ:", (e as Error).message);
    }
  }

  const cfg: Config = {
    aesKey,
    minConfidence,
    replyMode: replyMode as ReplyMode,
    game: makeGameConfig(gameOverrides),
  };
  if (env && typeof env === "object") configCache.set(env, cfg);
  return cfg;
}

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,msgType",
};

function jsonReply(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      ...CORS_HEADERS,
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function encryptedReply(obj: unknown, key: string): Promise<Response> {
  return new Response(await encryptJson(obj, key), {
    headers: {
      ...CORS_HEADERS,
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function emptyReply(status: number): Response {
  return new Response(null, { status, headers: CORS_HEADERS });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function decryptRequest(request: Request, key: string): Promise<unknown> {
  const body = await request.text();
  if (body.length === 0 || body.length > MAX_BODY_BYTES) {
    throw new Error("body rỗng hoặc quá lớn");
  }
  const plain = await decryptText(body, key);
  return JSON.parse(plain);
}

async function handleCaptcha(request: Request, cfg: Config): Promise<Response> {
  stats.total++;

  const body = await request.text();
  if (body.length === 0 || body.length > MAX_BODY_BYTES) {
    return encryptedReply({ status: 0, message: "dữ liệu không hợp lệ" }, cfg.aesKey);
  }

  let req: Record<string, unknown>;
  try {
    req = asRecord(JSON.parse(await decryptText(body, cfg.aesKey)));
  } catch (e) {
    console.log("decrypt error:", (e as Error).message);
    return encryptedReply({ status: 0, message: "dữ liệu không hợp lệ" }, cfg.aesKey);
  }

  const bitmap = req.captchaText;
  if (typeof bitmap !== "string" || bitmap === "") {
    return encryptedReply({ status: 0, message: "thiếu captchaText" }, cfg.aesKey);
  }

  // Chế độ thu mẫu: chỉ nhận request, không gửi đáp án (trả 503 để client bật
  // lại auto, không tính pin sai). Worker không lưu được sample ra đĩa.
  if (cfg.replyMode === "skip" || cfg.replyMode === "collect") {
    stats.failed++;
    console.log(
      `captcha user=${String(req.userName || "")} len=${bitmap.length} -> SKIP (${cfg.replyMode})`,
    );
    return emptyReply(503);
  }

  const t0 = performance.now();
  const res = solve(model, bitmap, cfg.minConfidence);
  const ms = (performance.now() - t0).toFixed(1);

  if (res.error) {
    stats.failed++;
    console.log(
      `captcha user=${String(req.userName || "")} -> SKIP ${res.error} (${ms}ms, text=${JSON.stringify(res.text || "")}, conf=${res.conf || 0})`,
    );
    if (cfg.replyMode === "disable") {
      return encryptedReply({ status: 0, message: "captcha không đủ rõ" }, cfg.aesKey);
    }
    return emptyReply(503);
  }

  stats.solved++;
  console.log(
    `captcha user=${String(req.userName || "")} -> ${res.answer} (doc ${JSON.stringify(res.text)}, conf=${res.conf.toFixed(3)}, ${ms}ms)`,
  );
  return encryptedReply({ status: 1, captcha: res.answer }, cfg.aesKey);
}

async function handleGameAction(action: string, request: Request, cfg: Config): Promise<Response> {
  const canonical = DERIVED_ACTIONS[action];
  const key = deriveKey(canonical);
  let req: Record<string, unknown>;
  try {
    req = asRecord(await decryptRequest(request, key));
  } catch (e) {
    console.log(`${canonical} decrypt error:`, (e as Error).message);
    if (action === "saveavdata") return encryptedReply({ status: 1 }, key);
    return encryptedReply({ status: 0, message: "dữ liệu không hợp lệ" }, key);
  }

  const payload = gameActionPayload(action, req, cfg.game);
  if (action === "saveavdata") {
    console.log(
      `saveAvData user=${String(req.userName || "")} type=${JSON.stringify(req.type || "")} q=${JSON.stringify(req.question || "")} a=${JSON.stringify(req.answer || "")}`,
    );
  } else {
    console.log(`${canonical} user=${String(req.userName || "")} time=${String(req.time ?? 0)}`);
  }
  return encryptedReply(payload, key);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (stats.started === 0) stats.started = Date.now();
    const cfg = readConfig(env);
    const url = new URL(request.url);

    const usersRepo = new InMemoryUserRepository(parseSeed<User>(env?.USERS_JSON));
    const subsRepo = new InMemorySubscriptionRepository(parseSeed<Subscription>(env?.SUBSCRIPTIONS_JSON));

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    if (request.method === "GET" && url.pathname === "/healthz") {
      return jsonReply({
        status: "ok",
        runtime: "cloudflare-worker",
        model: "ctc",
        min_confidence: cfg.minConfidence,
        reply_mode: cfg.replyMode,
        uptime_seconds: Math.floor((Date.now() - stats.started) / 1000),
        requests: stats.total,
        solved: stats.solved,
        failed: stats.failed,
        actions: [
          "deCaptcha",
          "getDefaultData",
          ...Object.keys(DERIVED_ACTIONS).map((a) => DERIVED_ACTIONS[a].slice(1)),
        ],
      });
    }

    if (request.method === "GET" && url.pathname === "/") {
      return jsonReply({
        service: "captcha-worker",
        status: "ok",
        endpoints: [
          "GET /healthz",
          "GET /v1/user/info?username=ten_tk",
          "POST / hoặc /deCaptcha (body AES)",
          "POST / (msgType: getDefaultData)",
          "POST / (msgType: getPeriodCaptcha|getFishing|getAvData|saveAvData)",
        ],
      });
    }

    if (request.method === "GET" && url.pathname === "/v1/user/info") {
      const username = (url.searchParams.get("username") || url.searchParams.get("user") || "").trim();
      if (!username) return jsonReply({ error: "thiếu tham số username" }, 400);
      const info = await getUserInfo(username, usersRepo, subsRepo);
      return jsonReply(info);
    }

    if (request.method !== "POST") {
      return jsonReply({ status: 0, message: "method không hỗ trợ" }, 405);
    }

    const action = (request.headers.get("msgType") || "").trim().toLowerCase();

    try {
      if (action === "getdefaultdata") {
        console.log("getDefaultData");
        return encryptedReply(defaultDataResponse(cfg.game), cfg.aesKey);
      }
      if (action === "" || action === "decaptcha") {
        return handleCaptcha(request, cfg);
      }
      if (DERIVED_ACTIONS[action]) {
        return handleGameAction(action, request, cfg);
      }
      console.log(`msgType không hỗ trợ: ${JSON.stringify(action)}`);
      return encryptedReply(
        { status: 0, message: `action không hỗ trợ: ${action}` },
        cfg.aesKey,
      );
    } catch (e) {
      console.log("unhandled error:", e instanceof Error ? e.stack : e);
      return encryptedReply({ status: 0, message: "lỗi server" }, cfg.aesKey);
    }
  },
};
