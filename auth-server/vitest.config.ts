import { defineConfig } from "vitest/config";

// 独立最小配置：阻断 vitest 向上解析仓库根的 sveltekit vite 配置。
// 干净 worktree 里根 .svelte-kit/tsconfig.json（gitignore 的生成物）可能不存在，
// 根 tsconfig.json 的 extends 会解析失败；这里显式给 esbuild 一份内联 tsconfig。
export default defineConfig({
  esbuild: {
    // 字符串形式让 vite 跳过向上查找 root tsconfig（避免依赖 gitignored 的 .svelte-kit 生成物）
    tsconfigRaw: JSON.stringify({
      compilerOptions: {
        target: "esnext",
        module: "esnext",
        moduleResolution: "bundler",
        useDefineForClassFields: true,
      },
    }),
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
  },
});
