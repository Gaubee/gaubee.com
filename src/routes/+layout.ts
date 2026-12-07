// 根布局：渲染模式由子路由 group 决定（reader SSG / app SPA）。
// 这里不设 ssr/prerender，保持默认（ssr=true, prerender=false），让子路由覆盖。
//
// 2026-12-08：根 `/` 已从 SPA 桌面（DesktopView）改为静态报纸头版，
// 阅读路由（/ 与 /pages/**）只加载 reading.css；SPA 工具仍在 [...path] 下。
