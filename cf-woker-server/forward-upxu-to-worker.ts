// Proxy test: nhận http://upxu.net:80 (Host: upxu.net) và forward sang
// http://captcha.kietvh.io.vn, đổi Host header để Cloudflare route đúng Worker.
// Chạy: sudo npx tsx forward-upxu-to-worker.ts
import http from "node:http";

const TARGET = new URL(process.env.TARGET || "http://captcha.kietvh.io.vn");
const LISTEN = process.env.LISTEN || "127.0.0.1:80";
const [host, port] = LISTEN.split(":");

const server = http.createServer((req, res) => {
  const headers = { ...req.headers, host: TARGET.host };
  const upstream = http.request(
    {
      hostname: TARGET.hostname,
      port: TARGET.port || 80,
      path: req.url,
      method: req.method,
      headers,
    },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on("error", (err: Error) => {
    res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end(`proxy error: ${err.message}\n`);
  });
  req.pipe(upstream);
});

server.listen(Number(port), host, () => {
  console.log(`forward ${LISTEN} -> ${TARGET.href} (Host: ${TARGET.host})`);
});
