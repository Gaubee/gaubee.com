import { spawn } from "node:child_process";
import fs from "node:fs";
// 本地 Web 静态包走查：自己起静态服务 → Web 走查断言 → 关闭浏览器与服务。
//   node tests/web-walk-local.mjs [包目录] [端口]
import http from "node:http";
import path from "node:path";

const root = process.argv[2] ?? ".nsh/out/web/gaubee-x";
const port = Number(process.argv[3] ?? 18129);
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url ?? "/").split("?")[0]);
  if (p.endsWith("/")) p += "index.html";
  const file = path.join(root, p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  res.writeHead(200, {
    "content-type": mime[path.extname(file)] ?? "application/octet-stream",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
  });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
try {
  const child = spawn(process.execPath, [path.resolve("tests/web-walk-main-apps.mjs")], {
    stdio: "inherit",
    env: {
      ...process.env,
      WEB_URL: process.env.WEB_URL ?? `http://127.0.0.1:${port}/`,
      GAUBEE_X_TOKEN: process.env.GAUBEE_X_TOKEN ?? "test-token",
      GAUBEE_X_SESSION:
        process.env.GAUBEE_X_SESSION ??
        JSON.stringify({
          token: "test-token",
          session_token:
            "gxs1.eyJzaWQiOiJ0ZXN0LXNlc3Npb24iLCJzdWIiOiJHYXViZWUiLCJpYXQiOjE3NjQwMDAwMDAsImV4cCI6NDEwMjQ0NDgwMH0.gvkgr62proID9AbyN_UFgQk5Nr6ViX2drdWhI3Fw0dq2K-0yY9-pbqF5HK7Id-tpLTGFo8HP_dyyl4Obz6XrBw",
          login: "Gaubee",
          expires_at: 4102444800,
        }),
    },
  });
  const code = await new Promise((resolve) => child.on("exit", resolve));
  process.exitCode = code ?? 1;
} finally {
  server.close();
}
