// CNN-CTC inference thuần TypeScript cho Cloudflare Worker.
// Model: ctc_model.bin (CTC1) do tools/export_ctc.py sinh ra.
// Cùng thuật toán với internal/ctc/ctc.go, tối ưu cho V8.

export const WIDTH = 100;
export const HEIGHT = 20;
const INPUT_W = 160;
const INPUT_H = 32;
const CLASSES = 31;
const STEPS = 40;

interface ArchSpec {
  kh: number;
  kw: number;
  padT: number;
  padL: number;
  poolH: number;
  poolW: number;
  poolSH: number;
  poolSW: number;
}

export interface ConvLayer extends ArchSpec {
  outC: number;
  inC: number;
  w: Float32Array;
  b: Float32Array;
}

export interface CnnModel {
  convs: ConvLayer[];
  headW: Float32Array;
  headB: Float32Array;
  dict: string[];
}

export interface SolveSuccess {
  error?: undefined;
  text: string;
  answer: string;
  conf: number;
}

export interface SolveFailure {
  error: "unsupported" | "low" | "unmapped";
  text?: string;
  answer?: string;
  conf: number;
}

export type SolveResult = SolveSuccess | SolveFailure;

const ARCH: readonly ArchSpec[] = [
  { kh: 3, kw: 3, padT: 1, padL: 1, poolH: 2, poolW: 2, poolSH: 2, poolSW: 2 },
  { kh: 3, kw: 3, padT: 1, padL: 1, poolH: 2, poolW: 2, poolSH: 2, poolSW: 2 },
  { kh: 3, kw: 3, padT: 1, padL: 1, poolH: 2, poolW: 1, poolSH: 2, poolSW: 1 },
  { kh: 4, kw: 3, padT: 0, padL: 1, poolH: 0, poolW: 0, poolSH: 1, poolSW: 1 },
];

const DIGIT_WORDS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
const WORD_DIGITS: Record<string, string> = Object.fromEntries(
  DIGIT_WORDS.map((w, i) => [w, String(i)]),
);

function toArrayBuffer(input: ArrayBuffer | ArrayBufferView): ArrayBuffer {
  if (input instanceof ArrayBuffer) return input;
  if (ArrayBuffer.isView(input)) {
    return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
  }
  throw new Error("model không phải ArrayBuffer");
}

/** Đọc ctc_model.bin (CTC1) thành weights. */
export function loadModel(input: ArrayBuffer | ArrayBufferView): CnnModel {
  const buffer = toArrayBuffer(input);
  const dv = new DataView(buffer);
  let off = 0;
  const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 4));
  if (magic !== "CTC1") throw new Error("model CTC không hợp lệ");
  off = 4;

  const readI32 = (): number => {
    const v = dv.getInt32(off, true);
    off += 4;
    return v;
  };
  const readF32 = (n: number): Float32Array => {
    const a = new Float32Array(buffer, off, n);
    off += n * 4;
    return a;
  };

  const convs: ConvLayer[] = ARCH.map((a) => {
    const outC = readI32();
    const inC = readI32();
    const kh = readI32();
    const kw = readI32();
    if (outC <= 0 || inC <= 0 || kh !== a.kh || kw !== a.kw) {
      throw new Error("model CTC không tương thích");
    }
    return { ...a, outC, inC, kh, kw, w: readF32(outC * inC * kh * kw), b: readF32(outC) };
  });

  const headIn = readI32();
  const headOut = readI32();
  if (headOut !== CLASSES || headIn !== convs[convs.length - 1].outC) {
    throw new Error("model CTC head không tương thích");
  }
  const headW = readF32(headIn * headOut);
  const headB = readF32(headOut);

  const dictLen = dv.getUint32(off, true);
  off += 4;
  const dictText = new TextDecoder()
    .decode(new Uint8Array(buffer, off, dictLen))
    .replace(/\n$/, "");
  const dict = dictText.split("\n");
  if (dict.length !== CLASSES - 1) throw new Error("dict CTC không khớp");
  return { convs, headW, headB, dict };
}

/** Bitmap 2000 ký tự ('0' = mực) -> tensor 32x160, giá trị 0..1. */
function preprocess(bitmap: string): Float32Array | null {
  if (bitmap.length !== WIDTH * HEIGHT) return null;
  const src = new Uint8Array(WIDTH * HEIGHT);
  let ink = 0;
  for (let i = 0; i < bitmap.length; i++) {
    if (bitmap.charCodeAt(i) === 48) {
      src[i] = 0;
      ink++;
    } else {
      src[i] = 255;
    }
  }
  if (ink === 0) return null;

  const out = new Float32Array(INPUT_H * INPUT_W);
  for (let y = 0; y < INPUT_H; y++) {
    let fy = ((y + 0.5) * HEIGHT) / INPUT_H - 0.5;
    if (fy < 0) fy = 0;
    let y0 = Math.floor(fy);
    if (y0 > HEIGHT - 1) y0 = HEIGHT - 1;
    const y1 = y0 + 1 > HEIGHT - 1 ? HEIGHT - 1 : y0 + 1;
    const wy = fy - y0;
    for (let x = 0; x < INPUT_W; x++) {
      let fx = ((x + 0.5) * WIDTH) / INPUT_W - 0.5;
      if (fx < 0) fx = 0;
      let x0 = Math.floor(fx);
      if (x0 > WIDTH - 1) x0 = WIDTH - 1;
      const x1 = x0 + 1 > WIDTH - 1 ? WIDTH - 1 : x0 + 1;
      const wx = fx - x0;
      const v00 = src[y0 * WIDTH + x0];
      const v01 = src[y0 * WIDTH + x1];
      const v10 = src[y1 * WIDTH + x0];
      const v11 = src[y1 * WIDTH + x1];
      const v = (1 - wy) * ((1 - wx) * v00 + wx * v01) + wy * ((1 - wx) * v10 + wx * v11);
      out[y * INPUT_W + x] = v / 255;
    }
  }
  return out;
}

function convRelu(
  input: Float32Array,
  inC: number,
  h: number,
  w: number,
  l: ConvLayer,
): [Float32Array, number, number] {
  const oh = h + 2 * l.padT - l.kh + 1;
  const ow = w + 2 * l.padL - l.kw + 1;
  const out = new Float32Array(l.outC * oh * ow);
  const ph = h + 2 * l.padT;
  const pw = w + 2 * l.padL;
  const pad = new Float32Array(inC * ph * pw);
  for (let ic = 0; ic < inC; ic++) {
    const ib = ic * h * w;
    const pb = ic * ph * pw;
    for (let y = 0; y < h; y++) {
      pad.set(input.subarray(ib + y * w, ib + (y + 1) * w), pb + (y + l.padT) * pw + l.padL);
    }
  }

  for (let oc = 0; oc < l.outC; oc++) {
    const baseW = oc * l.inC * l.kh * l.kw;
    for (let y = 0; y < oh; y++) {
      for (let x = 0; x < ow; x++) {
        let s = l.b[oc];
        for (let ic = 0; ic < l.inC; ic++) {
          const pb = ic * ph * pw;
          const wb = baseW + ic * l.kh * l.kw;
          const row = pb + y * pw + x;
          for (let ky = 0; ky < l.kh; ky++) {
            const pr = row + ky * pw;
            const wr = wb + ky * l.kw;
            for (let kx = 0; kx < l.kw; kx++) {
              s += pad[pr + kx] * l.w[wr + kx];
            }
          }
        }
        out[oc * oh * ow + y * ow + x] = s > 0 ? s : 0;
      }
    }
  }
  return [out, oh, ow];
}

function maxPool(
  input: Float32Array,
  ch: number,
  h: number,
  w: number,
  kh: number,
  kw: number,
  sh: number,
  sw: number,
): [Float32Array, number, number] {
  const oh = Math.floor((h - kh) / sh) + 1;
  const ow = Math.floor((w - kw) / sw) + 1;
  const out = new Float32Array(ch * oh * ow);
  for (let c = 0; c < ch; c++) {
    const ib = c * h * w;
    const ob = c * oh * ow;
    for (let y = 0; y < oh; y++) {
      for (let x = 0; x < ow; x++) {
        let mx = -Infinity;
        for (let ky = 0; ky < kh; ky++) {
          for (let kx = 0; kx < kw; kx++) {
            const v = input[ib + (y * sh + ky) * w + x * sw + kx];
            if (v > mx) mx = v;
          }
        }
        out[ob + y * ow + x] = mx;
      }
    }
  }
  return [out, oh, ow];
}

function forward(model: CnnModel, input: Float32Array): Float32Array {
  let x = input;
  let ch = 1;
  let h = INPUT_H;
  let w = INPUT_W;
  for (const l of model.convs) {
    [x, h, w] = convRelu(x, ch, h, w, l);
    ch = l.outC;
    if (l.poolH > 0) [x, h, w] = maxPool(x, ch, h, w, l.poolH, l.poolW, l.poolSH, l.poolSW);
  }

  const logits = new Float32Array(STEPS * CLASSES);
  for (let t = 0; t < STEPS; t++) {
    for (let o = 0; o < CLASSES; o++) {
      let s = model.headB[o];
      for (let k = 0; k < ch; k++) {
        s += x[k * STEPS + t] * model.headW[k * CLASSES + o];
      }
      logits[t * CLASSES + o] = s;
    }
  }
  return logits;
}

function decode(logits: Float32Array, dict: string[]): { text: string; conf: number } {
  let text = "";
  let prev = 0;
  let conf = 1;
  for (let t = 0; t < STEPS; t++) {
    let best = 0;
    for (let c = 1; c < CLASSES; c++) {
      if (logits[t * CLASSES + c] > logits[t * CLASSES + best]) best = c;
    }
    const mx = logits[t * CLASSES + best];
    let sum = 0;
    for (let c = 0; c < CLASSES; c++) sum += Math.exp(logits[t * CLASSES + c] - mx);
    const p = 1 / sum;
    if (best !== 0 && best !== prev) {
      text += dict[best - 1];
      if (p < conf) conf = p;
    }
    prev = best;
  }
  if (text.length === 0) return { text: "", conf: 0 };
  return { text, conf };
}

function levenshtein(a: string, b: string): number {
  const ra = Array.from(a);
  const rb = Array.from(b);
  const short = ra.length < rb.length ? ra : rb;
  const long = ra.length < rb.length ? rb : ra;
  let prev = Array.from({ length: short.length + 1 }, (_, i) => i);
  for (let i = 1; i <= long.length; i++) {
    const cur = new Array<number>(short.length + 1);
    cur[0] = i;
    for (let j = 1; j <= short.length; j++) {
      const cost = long[i - 1] === short[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[short.length];
}

function isSubsequence(s: string, sub: string): boolean {
  const r = Array.from(s);
  const t = Array.from(sub);
  let j = 0;
  for (const c of t) {
    while (j < r.length && r[j] !== c) j++;
    if (j === r.length) return false;
    j++;
  }
  return true;
}

/** "730bốn" -> "7304"; map mờ cho các từ bị đọc lệch. */
export function textToAnswer(text: string): string | null {
  let i = 0;
  while (i < text.length && text[i] >= "0" && text[i] <= "9") i++;
  const head = text.slice(0, i);
  const tail = text.slice(i);
  if (head === "") return null;
  if (tail === "") return head.length === 3 || head.length === 4 ? head : null;
  if (WORD_DIGITS[tail] !== undefined) return head + WORD_DIGITS[tail];
  if (tail.length === 1 && tail >= "0" && tail <= "9") return head + tail;

  let best = "";
  let bestDist = 99;
  let bestLenDiff = 99;
  let bestSub = false;
  for (const w of DIGIT_WORDS) {
    const d = levenshtein(tail, w);
    if (d > 2) continue;
    const sub = isSubsequence(tail, w);
    const ld = Math.abs(Array.from(w).length - Array.from(tail).length);
    if (
      best === "" ||
      (sub && !bestSub) ||
      (sub === bestSub && (d < bestDist || (d === bestDist && ld < bestLenDiff)))
    ) {
      best = w;
      bestDist = d;
      bestLenDiff = ld;
      bestSub = sub;
    }
  }
  if (best === "") return null;
  return head + WORD_DIGITS[best];
}

/**
 * Giải captcha.
 * Trả về {text, answer, conf} hoặc {error:"unsupported"|"low"|"unmapped"}.
 */
export function solve(model: CnnModel, bitmap: string, minConfidence = 0): SolveResult {
  const input = preprocess(bitmap);
  if (!input) return { error: "unsupported", conf: 0 };
  const logits = forward(model, input);
  const { text, conf } = decode(logits, model.dict);
  if (!text) return { error: "low", text, conf };
  const answer = textToAnswer(text);
  if (!answer) return { error: "unmapped", text, conf };
  if (conf < minConfidence) return { error: "low", text, answer, conf };
  return { text, answer, conf };
}
