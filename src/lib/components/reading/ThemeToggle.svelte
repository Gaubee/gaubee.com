<!--
	ThemeToggle：夜间版切换按钮（跟随系统 → 夜间版 → 日间版 循环）。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：暗色是「夜间版」——深墨纸 + 米色墨，
	   跟随系统 + 手动切换，不做简单 invert。
	2. 阅读路由生产环境不 hydration（`csr = dev`），行为统一由 static/reading.js
	   接管（`[data-theme-toggle]` 点击委托），与 app.html 首屏脚本共用
	   localStorage key（mode-watcher-mode），SPA 与阅读站偏好一致。
	3. 无 JS 时按钮仍可见（点击无效），系统偏好与 app.html 脚本仍生效。
-->
<button
  type="button"
  class="theme-toggle"
  data-theme-toggle
  aria-label="切换夜间版"
  title="切换夜间版（跟随系统 / 夜间 / 日间）"
>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" stroke-linejoin="round" />
  </svg>
  <span data-theme-glyph class="vh">跟随系统</span>
</button>
