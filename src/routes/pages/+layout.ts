// SSG 阅读站：构建时预渲染成静态 HTML（SEO + no-JS + AI 友好）。
import { dev } from "$app/environment";

export const prerender = true;
export const ssr = true;
// Owner 2026-12-03 裁决 B+C：生产环境不做 hydration（省 ~57KB gzip/页），
// 仅开发环境保留，方便调试；文章媒体交互由 reader island 接管（见 island.ts）。
export const csr = dev;
