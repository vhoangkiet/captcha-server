// Benchmark model CTC bằng Node (cùng V8 với Cloudflare Workers).
// Chạy: npm run bench
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModel, solve } from "./src/model";

interface Sample {
  file: string;
  bitmap: string;
  expect: string;
}

interface RecordItem {
  ok: boolean;
  conf: number;
  file?: string;
  got?: string;
  want?: string;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const raw = fs.readFileSync(path.join(here, "ctc_model.bin"));
const model = loadModel(
  raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
);

const items = JSON.parse(
  fs.readFileSync(path.join(here, "..", "go-server", "ctc", "testdata", "samples.json"), "utf8"),
) as Sample[];

// warm-up
for (let i = 0; i < 3; i++) solve(model, items[i].bitmap, 0);

let ok = 0;
let low = 0;
let unmapped = 0;
let unsupported = 0;
let sum = 0;
let min = Infinity;
let max = 0;
const start = performance.now();
const records: RecordItem[] = [];
for (const it of items) {
  const t0 = performance.now();
  const r = solve(model, it.bitmap, 0);
  const dt = performance.now() - t0;
  sum += dt;
  if (dt < min) min = dt;
  if (dt > max) max = dt;
  if (r.error) {
    if (r.error === "low") low++;
    else if (r.error === "unmapped") unmapped++;
    else unsupported++;
    records.push({
      ok: false,
      conf: r.conf || 0,
      file: it.file,
      got: r.text || "",
      want: it.expect,
    });
    continue;
  }
  const good = r.answer === it.expect;
  if (good) ok++;
  else records.push({ ok: false, conf: r.conf, file: it.file, got: r.text, want: it.expect });
  records.push({ ok: good, conf: r.conf });
}
const total = performance.now() - start;
const n = items.length;
console.log(`samples: ${n}`);
console.log(`answer: ${ok}/${n} = ${((ok / n) * 100).toFixed(2)}%`);
console.log(`errors: low=${low} unmapped=${unmapped} unsupported=${unsupported}`);
console.log(
  `latency: avg ${(sum / n).toFixed(1)} ms | min ${min.toFixed(1)} | max ${max.toFixed(1)} | total ${total.toFixed(0)} ms`,
);
for (const th of [0.5, 0.6, 0.7, 0.8, 0.9]) {
  const sel = records.filter((r) => r.conf >= th);
  const good = sel.filter((r) => r.ok).length;
  const cover = (sel.length / n) * 100;
  const prec = sel.length ? (good / sel.length) * 100 : 0;
  console.log(
    `  conf>=${th}: cover ${cover.toFixed(1)}% (${sel.length}) | precision ${prec.toFixed(2)}% (${good}/${sel.length})`,
  );
}
for (const r of records.filter((x) => !x.ok).slice(0, 8)) {
  console.log(
    `  SAI ${r.file}: got=${JSON.stringify(r.got)} want=${r.want} conf=${((r.conf || 0) * 100).toFixed(1)}%`,
  );
}
