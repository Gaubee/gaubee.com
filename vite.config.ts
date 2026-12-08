import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";
import { mdsvex } from "mdsvex";
import { defineConfig } from "vitest/config";

// 注：isomorphic-git 的 Buffer polyfill 在 +layout.svelte 运行时注入（globalThis.Buffer）。

// 本地 Worker（wrangler dev）地址：/auth、/api 同源转发（dev 与 preview 同一目标）。
// GAUBEE_WORKER_PORT 可覆盖（默认 8787）：media-geo E2E 用测试专用端口 8799 起隔离
// 实例（r12 P1-1），对应 preview 须以 GAUBEE_WORKER_PORT=8799 启动，否则代理仍指 8787。
const workerPort = process.env.GAUBEE_WORKER_PORT ?? "8787";
const proxyLocalWorker = {
  target: `http://localhost:${workerPort}`,
  changeOrigin: true, // 必需：portless 反代下避免 508 循环检测
  secure: false,
};

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
      // SPA 模式：工具路由（/app/*）由 NavController 接管，SvelteKit 输出一个
      // SPA fallback。文件名必须是 app.html 而不是 index.html——
      // 2026-12-08 起根 `/` 是预渲染的静态报纸头版（build/index.html），
      // adapter-static 的 fallback 写入会覆盖同名预渲染产物。
      // 全链路契约：static-server 阶段三兜底、deploy/nginx.conf try_files 末项
      // 都必须指向 app.html。
      adapter: adapter({ fallback: "app.html", strict: false }),
      preprocess: [mdsvex({ extensions: [".svx", ".md"] })],
      extensions: [".svelte", ".svx", ".md"],
      // 预渲染时遇到坏链接（文章正文里的相对 .md 链接等）不中断构建，只警告。
      prerender: {
        handleHttpError: ({ path, referrer, message }) => {
          console.warn(`prerender 跳过坏链接: ${path}（来自 ${referrer}）— ${message}`);
        },
        handleMissingId: "warn",
        entries: ["*"],
      },
    }),
  ],
  // 本地开发：vite 经 portless 暴露为 https://gaubee.com.localhost，
  // Worker（wrangler dev，localhost:8787）的 /auth/*、/api/* 经 vite proxy 同源转发。
  // 前端 OAuth 跳转走相对路径 /auth/github，vite proxy 转发到 Worker。
  // 新架构前端直连 api.github.com（不走 proxy），Worker 仅处理 OAuth + 图片上传 + /api/geo。
  // /api/geo：cdn-media 地区路由（Phase 2）——worker 不起时 proxy 502，action 静默不重写（A8）。
  server: {
    proxy: {
      "/auth": proxyLocalWorker,
      "/api": proxyLocalWorker,
    },
  },
  // vite preview 同拓扑：E2E/本地验收用 build 产物 + wrangler dev 复现生产反代路由。
  preview: {
    proxy: {
      "/api": proxyLocalWorker,
    },
  },
  test: {
    expect: { requireAssertions: true },
    projects: [
      {
        extends: "./vite.config.ts",
        test: {
          name: "client",
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [{ browser: "chromium", headless: true }],
          },
          include: ["src/**/*.svelte.{test,spec}.{js,ts}"],
          exclude: ["src/lib/server/**"],
        },
      },

      {
        extends: "./vite.config.ts",
        test: {
          name: "server",
          environment: "node",
          include: ["src/**/*.{test,spec}.{js,ts}"],
          exclude: ["src/**/*.svelte.{test,spec}.{js,ts}"],
        },
      },
    ],
  },
});
