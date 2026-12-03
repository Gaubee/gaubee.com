import { dirname, resolve } from "node:path";
/**
 * 构建阅读站媒体增强岛：src/lib/reader/island.ts -> static/reader-island.js。
 *
 * 为什么单独打包：`/pages/*` 在生产环境不 hydration，SvelteKit 不会把页面组件的
 * action 依赖带进客户端；用一个独立的 Vite lib 构建产出无框架 ESM，供文章页以
 * `<script type="module">` 加载。CSS（photoswipe 等）输出为同名 .css。
 */
import { fileURLToPath } from "node:url";

import { build } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

await build({
  root,
  configFile: false,
  logLevel: "warn",
  resolve: {
    alias: { $lib: resolve(root, "src/lib") },
  },
  build: {
    lib: {
      entry: resolve(root, "src/lib/reader/island.ts"),
      formats: ["es"],
      fileName: () => "reader-island.js",
    },
    outDir: resolve(root, "static/reader"),
    emptyOutDir: true,
    cssCodeSplit: false,
    minify: "esbuild",
    target: "es2020",
    rollupOptions: {
      output: {
        entryFileNames: "reader-island.js",
        chunkFileNames: "chunk-[hash].js",
        assetFileNames: "reader-island.[ext]",
      },
    },
  },
});

console.log("[reader-island] static/reader/reader-island.js 已生成");
