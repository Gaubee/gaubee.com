/** 空间书架产物预算（2026-12）：检查真实 build，递归包含静态与字面动态模块依赖。 */
import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const build = resolve(dirname(fileURLToPath(import.meta.url)), "../build");
const entry = resolve(build, "reader/spatial-room.js");
const modules = new Set<string>();
const staticEntryModules = new Set<string>();

async function collectModule(file: string, staticOnly = false): Promise<void> {
  if (staticOnly) {
    if (staticEntryModules.has(file)) return;
    staticEntryModules.add(file);
  }
  if (modules.has(file)) {
    if (!staticOnly) return;
    // 已作为动态依赖收集过的模块仍需补记其静态依赖闭包。
  } else {
    if (relative(build, file).startsWith("..")) throw new Error("依赖越过 build 边界");
    modules.add(file);
  }
  const source = await readFile(file, "utf8");
  // 产物为 ESM；模板导入不属于空间岛运行路径，字面导入包括延迟的渲染器和解码器。
  // 静态导入（`import ... from "./x.js"`）计入首屏入口闭包；动态 `import("./x.js")` 属于懒加载。
  for (const match of source.matchAll(/(?:from\s+|import\s*\()\s*["'](\.[^"']+\.js)["']/g)) {
    const isDynamic = match[0].startsWith("import") && match[0].includes("(");
    await collectModule(resolve(dirname(file), match[1]), staticOnly && !isDynamic);
  }
}

await collectModule(entry, true);
const entryStaticGzip = (
  await Promise.all(
    [...staticEntryModules].map(async (file) => gzipSync(await readFile(file)).length),
  )
).reduce((sum, size) => sum + size, 0);

async function collectCss(directory: string): Promise<string[]> {
  const result: string[] = [];
  for (const name of await readdir(directory)) {
    const path = resolve(directory, name);
    if ((await stat(path)).isDirectory()) result.push(...(await collectCss(path)));
    else if (extname(path) === ".css") result.push(path);
  }
  return result;
}

await collectModule(entry);
const sizes = await Promise.all(
  [...modules].map(async (file) => ({
    path: relative(build, file),
    gzip: gzipSync(await readFile(file)).length,
  })),
);
const cssSizes = await Promise.all(
  (await collectCss(build)).map(async (file) => ({
    path: relative(build, file),
    gzip: gzipSync(await readFile(file)).length,
  })),
);
const largestCss = cssSizes.sort((a, b) => b.gzip - a.gzip)[0];
const home = await readFile(resolve(build, "index.html"));
const checks = [
  { name: "首页 HTML（raw）", bytes: home.length, limit: 50 * 1024 },
  { name: "单 CSS（gzip）", bytes: largestCss?.gzip ?? 0, limit: 25 * 1024 },
  // 入口拆分出文章 overlay 懒加载 chunk 后，入口本体是薄包装；按「入口 + 静态导入闭包」计量首屏空间 JS。
  { name: "空间入口（gzip）", bytes: entryStaticGzip, limit: 8 * 1024 },
  {
    // 2026-12-18：房间从 Three.js 全量迁到 @gelatin/engine 原生 WebGPU（渲染器 + glTF + 元数据图），
    // 依赖集从约 365 KiB 增至不到 900 KiB；上限按 1 MiB 守住原生 WebGPU 栈的体量。
    // 2026-12-26：引擎 1.7.4 → 1.9.0（写实光照/表面贴图/散射天空图/bandLimit/POM/LTC/雾等）
    // 使递归闭包从 947,298 增至 1,100,976 B（+153,678 B）；本门禁仍保守计入仅在运行时懒加载
    // 才取的 WebGL2/软件回退与烘焙器，上限随之调整至 1280 KiB（1.25 MiB）继续兜底。
    name: "空间递归依赖（gzip）",
    bytes: sizes.reduce((sum, item) => sum + item.gzip, 0),
    limit: 1280 * 1024,
  },
];
console.log(
  JSON.stringify(
    {
      checks: checks.map((check) => ({ ...check, pass: check.bytes <= check.limit })),
      modules: sizes.sort((a, b) => b.gzip - a.gzip),
      largestCss,
    },
    null,
    2,
  ),
);
if (checks.some((check) => check.bytes > check.limit)) process.exitCode = 1;
