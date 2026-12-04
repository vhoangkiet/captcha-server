// Cloudflare Worker PoC cho captcha J2ME.
// - AES-256-CBC + base64 giống hệt captcha-server.
// - Chạy model CNN-CTC bằng JS (không cần Python/Go).
// - Endpoint: POST / hoặc /deCaptcha, POST / (msgType=getDefaultData), GET /healthz.
import modelBin from "../ctc_model.bin";
import { loadModel, solve } from "./model.js";

const KEY_TEXT = "k5NZbgYM1FCYJfFzBqkWiuRIpKQ2rWgb";
const MIN_CONFIDENCE = 0.6;
const model = loadModel(modelBin);

const keyPromise = crypto.subtle.importKey(
  "raw",
  new TextEncoder().encode(KEY_TEXT),
  "AES-CBC",
  false,
  ["encrypt", "decrypt"],
);

// getDefaultData tối thiểu; farmCodeData là phần quan trọng cho chăm farm.
// Lấy từ response thật của upxu.net (xem README captcha-server).
const GAME_CONFIG = {
  version: "Avatar26118",
  headNoti: "",
  mainNoti: "Captcha Worker đang chạy.",
  updateNoti: "",
  isEventSupport: true,
  isAutoLogin: false,
  isDraw: false,
  listNPC: "",
  listMap: "0",
  listMenu: "Auto-0",
  listBlockUsers: "",
  roamingTime: 0,
  maxArea: 0,
  delayWheel: 0,
  rotateCode: 0,
  rotateName: "",
  eventChat: "",
  fishMatchingNoti: "",
  farmCodeData: {
    "boss-farm-id": 43,
    "quick-care": [27, 0, 0],
    "quick-buy-products": [43, 1, 2],
    "daily-report": [43, 2, 0],
  },
  eventMatchingNoti: [],
};

function b64ToBytes(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes) {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

async function decryptBody(body) {
  const raw = b64ToBytes(String(body).trim());
  const key = await keyPromise;
  const plain = await crypto.subtle.decrypt(
    { name: "AES-CBC", iv: new Uint8Array(16) },
    key,
    raw,
  );
  return new TextDecoder().decode(plain);
}

async function encryptJson(obj) {
  const data = new TextEncoder().encode(JSON.stringify(obj));
  const key = await keyPromise;
  const enc = await crypto.subtle.encrypt(
    { name: "AES-CBC", iv: new Uint8Array(16) },
    key,
    data,
  );
  return bytesToB64(new Uint8Array(enc));
}

async function encryptedReply(obj) {
  return new Response(await encryptJson(obj), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });
}

function jsonReply(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });
}

async function handleCaptcha(request) {
  const body = await request.text();
  if (body.length === 0 || body.length > 4 * 1024 * 1024) {
    return encryptedReply({ status: 0, message: "dữ liệu không hợp lệ" });
  }

  let req;
  try {
    req = JSON.parse(await decryptBody(body));
  } catch (e) {
    console.log("decrypt error:", e.message);
    return encryptedReply({ status: 0, message: "dữ liệu không hợp lệ" });
  }

  const bitmap = req.captchaText;
  if (!bitmap) {
    return encryptedReply({ status: 0, message: "thiếu captchaText" });
  }

  const t0 = performance.now();
  const res = solve(model, bitmap, MIN_CONFIDENCE);
  const ms = (performance.now() - t0).toFixed(1);

  if (res.error) {
    console.log(
      `captcha user=${req.userName || ""} -> SKIP ${res.error} (${ms}ms, text=${JSON.stringify(res.text || "")}, conf=${res.conf || 0})`,
    );
    return encryptedReply({ status: 0, message: "captcha không đủ rõ" });
  }

  console.log(
    `captcha user=${req.userName || ""} -> ${res.answer} (doc ${JSON.stringify(res.text)}, conf=${res.conf.toFixed(3)}, ${ms}ms)`,
  );
  return encryptedReply({ status: 1, captcha: res.answer });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET,POST,OPTIONS",
          "access-control-allow-headers": "content-type,msgType",
        },
      });
    }

    if (request.method === "GET" && url.pathname === "/healthz") {
      return jsonReply({
        status: "ok",
        runtime: "cloudflare-worker",
        model: "ctc",
        min_confidence: MIN_CONFIDENCE,
      });
    }

    if (request.method !== "POST") {
      return jsonReply({ status: 0, message: "method không hỗ trợ" }, 405);
    }

    const action = (request.headers.get("msgType") || "").trim().toLowerCase();
    if (action === "getdefaultdata") {
      return encryptedReply(GAME_CONFIG);
    }
    if (action === "" || action === "decaptcha") {
      return handleCaptcha(request);
    }
    return encryptedReply({ status: 0, message: `action không hỗ trợ: ${action}` });
  },
};
