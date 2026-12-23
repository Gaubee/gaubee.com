/**
 * 构建阅读站媒体增强岛（单次多入口）：
 *   src/lib/reader/island.ts      -> static/reader/reader-island.js
 *   src/lib/spatial-room/index.ts -> static/reader/spatial-room.js
 *
 * 两个入口必须放在同一次 build 里共用 emptyOutDir：分两次构建会互相清空产物。
 *
 * 为什么单独打包：`/pages/*` 在生产环境不 hydration，SvelteKit 不会把页面组件的
 * action 依赖带进客户端；用一个独立的 Vite lib 构建产出无框架 ESM，供文章页以
 * `<script type="module">` 加载。CSS（photoswipe 等）输出为同名 .css。
 *
 * grammars（2026-12-08，复核 P1-1）：
 * microlighter 的运行时语法加载器写死了 `import(\`./grammars/${language}.js\`)`，
 * Vite lib 构建把它保留为相对动态导入，产物里就是 `/reader/grammars/<lang>.js`。
 * 如果不把这些文件拷进 `static/reader/grammars/`，浏览器会请求到 SPA fallback 的
 * HTML（MIME text/html），模块脚本被拒绝 → 控制台 MIME 报错 + 代码高亮失效。
 * 所以这里在构建后拷贝 microlighter 自带的 grammars/*.js（40 个、约 68KB）。
 */
import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const grammarsSource = resolve(root, "node_modules/microlighter/dist/grammars");
const grammarsTarget = resolve(root, "static/reader/grammars");

/** 拷贝语法定义（只拷 .js，跳过 .d.ts）：运行时按语言名动态导入。 */
async function copyGrammars(): Promise<number> {
  await mkdir(grammarsTarget, { recursive: true });
  const entries = await readdir(grammarsSource);
  let copied = 0;
  for (const entry of entries) {
    if (!entry.endsWith(".js")) continue;
    await cp(join(grammarsSource, entry), join(grammarsTarget, entry));
    copied += 1;
  }
  return copied;
}

await build({
  root,
  configFile: false,
  logLevel: "warn",
  resolve: {
    alias: { $lib: resolve(root, "src/lib") },
  },
  build: {
    lib: {
      entry: {
        "reader-island": resolve(root, "src/lib/reader/island.ts"),
        "spatial-room": resolve(root, "src/lib/spatial-room/index.ts"),
        "villa-runtime": resolve(root, "src/lib/spatial-room/villa-runtime.ts"),
      },
      formats: ["es"],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    outDir: resolve(root, "static/reader"),
    emptyOutDir: true,
    cssCodeSplit: false,
    minify: "esbuild",
    target: "es2020",
    rollupOptions: {
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunk-[hash].js",
        // 入口 CSS 必须保持 reader-island.css（页面按稳定文件名 <link>）；
        // 其它资源（纹理、字体等）带内容哈希，可交给 immutable 缓存。
        assetFileNames: (assetInfo) =>
          assetInfo.names.some((name) => name.endsWith(".css"))
            ? "reader-island.[ext]"
            : "[name]-[hash].[ext]",
      },
    },
  },
});

// emptyOutDir 会清掉整个 static/reader，所以 grammars 必须在 build 之后拷贝。
const count = await copyGrammars();
const totalBytes = (
  await Promise.all(
    (
      await readdir(grammarsTarget)
    )
      .filter((name) => name.endsWith(".js"))
      .map(async (name) => (await stat(join(grammarsTarget, name))).size),
  )
).reduce((sum, size) => sum + size, 0);

console.log(
  `[reader-island] static/reader/{reader-island,spatial-room,villa-runtime}.js 已生成；grammars ${count} 个（${(totalBytes / 1024).toFixed(1)} KiB）`,
);

// 防御：构建后若 grammars 缺失（上游包改了布局），直接失败而不是静默产出坏站。
if (count === 0) {
  console.error("[reader-island] 未找到 microlighter grammars，代码高亮会失效");
  await rm(grammarsTarget, { recursive: true, force: true });
  process.exitCode = 1;
}
