import type { Env } from "../../types";
import { readConfig } from "../../config";
import { decryptText, deriveKey, encryptJson } from "../../protocol";
import { defaultDataResponse, gameActionPayload, makeGameConfig } from "../../game";
import { readBodyText } from "../../lib/http";

const MAX_BODY_BYTES = 4 * 1024 * 1024;

function asRec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function getDefaultDataHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  return new Response(await encryptJson(defaultDataResponse(cfg.game), cfg.aesKey), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function gameActionHandler(action: string, request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const map: Record<string, string> = {
    getperiodcaptcha: "_getPeriodCaptcha",
    getfishing: "_getFishing",
    getavdata: "_getAvData",
    saveavdata: "_saveAvData",
  };
  const keyName = map[action];
  const key = deriveKey(keyName);
  let bodyText: string;
  try {
    bodyText = await readBodyText(request, MAX_BODY_BYTES);
  } catch {
    if (action === "saveavdata") return new Response(await encryptJson({ status: 1 }, key), { headers: { "content-type": "application/json; charset=utf-8" } });
    return new Response(await encryptJson({ status: 0, message: "dữ liệu không hợp lệ" }, key), { headers: { "content-type": "application/json; charset=utf-8" } });
  }
  let req: Record<string, unknown>;
  try {
    req = asRec(JSON.parse(await decryptText(bodyText, key)));
  } catch {
    if (action === "saveavdata") return new Response(await encryptJson({ status: 1 }, key), { headers: { "content-type": "application/json; charset=utf-8" } });
    return new Response(await encryptJson({ status: 0, message: "dữ liệu không hợp lệ" }, key), { headers: { "content-type": "application/json; charset=utf-8" } });
  }
  const payload = gameActionPayload(action, req, cfg.game);
  if (action === "saveavdata") {
    console.log(`saveAvData user=${String(req.userName || "")} type=${JSON.stringify(req.type || "")}`);
  }
  return new Response(await encryptJson(payload, key), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
