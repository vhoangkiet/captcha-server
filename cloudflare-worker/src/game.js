// Cấu hình + payload cho các action phụ của backend upxu.net.
// Tương đương internal/api/game.go bên captcha-server (Go).
import { textToB64 } from "./protocol.js";

export const DEFAULT_GAME_CONFIG = {
  version: "Avatar26118",
  headNoti: "",
  mainNoti: "Chúc bạn cày cuốc vui vẻ! Nhớ giữ nick cẩn thận nhé!",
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
  // Lấy từ getDefaultData thật của upxu.net. Phải có quick-care /
  // quick-buy-products thì chức năng Chăm farm mới hoạt động.
  farmCodeData: {
    "boss-farm-id": 43,
    "quick-care": [27, 0, 0],
    "quick-buy-products": [43, 1, 2],
    "daily-report": [43, 2, 0],
  },
  eventMatchingNoti: [],
  fishingStatus: 1,
  fishingColor2: [0, 0, 0],
  fishingMessage: "Auto câu cá đã bật",
  periodCaptchaMessage: "Captcha: không giới hạn",
  avEnglish: [],
  avVietnam: [],
};

export const GAME_ACTIONS = new Set([
  "getperiodcaptcha",
  "getfishing",
  "getavdata",
  "saveavdata",
]);

function mergeGameConfig(overrides) {
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) {
    return { ...DEFAULT_GAME_CONFIG };
  }
  const g = { ...DEFAULT_GAME_CONFIG, ...overrides };
  const farm =
    overrides.farmCodeData && typeof overrides.farmCodeData === "object"
      ? overrides.farmCodeData
      : {};
  g.farmCodeData = { ...DEFAULT_GAME_CONFIG.farmCodeData, ...farm };
  if (!Array.isArray(g.eventMatchingNoti)) g.eventMatchingNoti = [];
  if (!Array.isArray(g.avEnglish)) g.avEnglish = [];
  if (!Array.isArray(g.avVietnam)) g.avVietnam = [];
  if (!Array.isArray(g.fishingColor2) || g.fishingColor2.length !== 3) {
    g.fishingColor2 = [0, 0, 0];
  }
  if (typeof g.listMap !== "string" || g.listMap.trim() === "") g.listMap = "0";
  if (typeof g.listMenu !== "string" || g.listMenu.trim() === "") g.listMenu = "Auto-0";
  if (typeof g.version !== "string" || g.version.trim() === "") g.version = "Avatar26118";
  if (typeof g.periodCaptchaMessage !== "string" || g.periodCaptchaMessage === "") {
    g.periodCaptchaMessage = DEFAULT_GAME_CONFIG.periodCaptchaMessage;
  }
  if (typeof g.fishingMessage !== "string" || g.fishingMessage === "") {
    g.fishingMessage = DEFAULT_GAME_CONFIG.fishingMessage;
  }
  return g;
}

/** Chuẩn hoá object trong env GAME_CONFIG (JSON) hoặc config mặc định. */
export function makeGameConfig(overrides) {
  return mergeGameConfig(overrides);
}

/** Response getDefaultData — chỉ gồm các field client đọc. */
export function defaultDataResponse(g) {
  return {
    version: g.version,
    headNoti: g.headNoti,
    mainNoti: g.mainNoti,
    updateNoti: g.updateNoti,
    isEventSupport: g.isEventSupport,
    isAutoLogin: g.isAutoLogin,
    isDraw: g.isDraw,
    listNPC: g.listNPC,
    listMap: g.listMap,
    listMenu: g.listMenu,
    listBlockUsers: g.listBlockUsers,
    roamingTime: g.roamingTime,
    maxArea: g.maxArea,
    delayWheel: g.delayWheel,
    rotateCode: g.rotateCode,
    rotateName: g.rotateName,
    eventChat: g.eventChat,
    fishMatchingNoti: g.fishMatchingNoti,
    farmCodeData: g.farmCodeData,
    eventMatchingNoti: g.eventMatchingNoti,
  };
}

function encodeAv(items) {
  return items.map((it) => ({
    question: textToB64(String(it?.question ?? "")),
    answer: textToB64(String(it?.answer ?? "")),
  }));
}

/**
 * Payload trả cho từng action phụ. `req` là JSON client gửi (đã giải mã).
 * time phải echo đúng giá trị client gửi (ms).
 */
export function gameActionPayload(action, req, g) {
  const time = req && req.time !== undefined ? req.time : 0;
  switch (action) {
    case "getperiodcaptcha":
      return { time, message: g.periodCaptchaMessage };
    case "getfishing":
      return {
        time,
        status: g.fishingStatus,
        color2: g.fishingColor2,
        message: g.fishingMessage,
      };
    case "getavdata":
      return {
        time,
        english: encodeAv(g.avEnglish),
        vietnam: encodeAv(g.avVietnam),
      };
    case "saveavdata":
      // Client (l7.java) bỏ qua nội dung response.
      return { status: 1 };
    default:
      return null;
  }
}
