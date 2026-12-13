/**
 * 搜索页是纯静态外壳：`?q=` 由浏览器读取并触发服务端检索。
 *
 * 为什么不走 `+page.server.ts`（SSG 出结果）：查询串是无限变体，
 * 预渲染无法覆盖；静态服务器把任意 `?q=` 落到同一份 HTML 正是设计意图。
 */
export const prerender = true;
export const ssr = true;
export const csr = false;
