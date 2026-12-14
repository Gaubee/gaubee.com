<!--
  ThemeToggle：夜间版切换按钮（跟随系统 → 夜间版 → 日间版 循环）。

  正交意图：
  1. 暗色是「夜间版」——暖黑纸 + 米白墨，跟随系统 + 手动切换，不做简单 invert。
  2. 阅读路由生产环境不 hydration（`csr = dev`），行为统一由 static/reading.js
     接管（`[data-theme-toggle]` 点击委托），与 app.html 首屏脚本共用
     localStorage key（mode-watcher-mode），SPA 与阅读站偏好一致。
  3. 无 JS 时按钮仍可见（点击无效），系统偏好与 app.html 脚本仍生效。
-->
<script lang="ts">
  import ReadingIcon from "./ReadingIcon.svelte";
</script>

<button
  type="button"
  class="theme-toggle"
  data-theme-toggle
  aria-label="切换夜间版"
  title="切换夜间版（跟随系统 / 夜间 / 日间）"
>
  <ReadingIcon name="moon" size={17} />
  <span data-theme-glyph class="vh">跟随系统</span>
</button>
