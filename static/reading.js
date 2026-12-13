/**
 * 阅读站轻量脚本（无框架，生产 br ≈1.9KB）。
 *
 * 正交意图：
 * 1. 阅读路由生产环境不 hydration（`csr = dev`），页面上的交互必须靠纯 DOM 脚本：
 *    - 夜间版切换（[data-theme-toggle]，与 app.html 首屏脚本共用 localStorage key）
 *    - 文章目录滚动高亮（[data-article-toc] 的 IntersectionObserver）
 * 2. 只在阅读路由（`/` 与 `/pages/*`）运行：app.html 以 defer 无条件加载，
 *    脚本内部先做路径判断，SPA 工具页直接 return。
 * 3. 幂等：同一容器只绑定一次；重复 import 或 service worker 缓存不影响。
 * 4. 按需搜索拆到独立文件 `static/search.js`（与本源文件同级），只由
 *    /pages/search 加载：首开（头版/文章页）不为搜索付任何字节，搜索页
 *    也不背 TOC/主题的代码。不放 `static/reader/`：该目录由
 *    `scripts/build-reader-island.ts` 的 emptyOutDir 整体重建。
 */

(function () {
  "use strict";

  var THEME_KEY = "mode-watcher-mode";

  /**
   * 是否阅读路由（复核 P1-3，2026-12-08）。
   *
   * 不用 pathname 前缀判断：预渲染产物可被直接访问为 `/index.html`、
   * `/pages.html`、`/pages/archive.html` 等，后缀形态不匹配前缀规则，
   * 会让主题按钮与 TOC 高亮全部失效。以 DOM 里的 `.paper-root` 为准
   * （只有阅读布局渲染它），对任意入口形态都成立。
   */
  function isReadingRoute() {
    return !!document.querySelector(".paper-root");
  }

  // ---- 夜间版切换 ---------------------------------------------------------
  function readMode() {
    try {
      var value = localStorage.getItem(THEME_KEY);
      return value === "light" || value === "dark" ? value : "system";
    } catch (e) {
      return "system";
    }
  }

  function modeLabel(mode) {
    return mode === "dark" ? "夜间版" : mode === "light" ? "日间版" : "跟随系统";
  }

  function applyMode(mode) {
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch (e) {
      /* 隐私模式忽略 */
    }
    var prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var dark = mode === "dark" || (mode === "system" && prefersDark);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    syncThemeLabel(mode);
  }

  function syncThemeLabel(mode) {
    var glyph = document.querySelector("[data-theme-glyph]");
    if (glyph) glyph.textContent = modeLabel(mode || readMode());
  }

  function onThemeClick(event) {
    var target = event.target;
    var el = target && target.closest ? target.closest("[data-theme-toggle]") : null;
    if (!el) return;
    var current = readMode();
    applyMode(current === "system" ? "dark" : current === "dark" ? "light" : "system");
  }

  // ---- 文章目录滚动高亮 ---------------------------------------------------
  function initToc() {
    var toc = document.querySelector("[data-article-toc]");
    if (!toc || toc.dataset.tocBound === "1") return;
    if (!("IntersectionObserver" in window)) return;
    toc.dataset.tocBound = "1";

    var links = Array.prototype.slice.call(toc.querySelectorAll('a[href^="#"]'));
    if (!links.length) return;

    var byId = {};
    links.forEach(function (link) {
      var id = link.getAttribute("href").slice(1);
      if (id) byId[id] = link;
    });

    var current = null;
    function setCurrent(link) {
      if (current === link) return;
      if (current) current.removeAttribute("aria-current");
      current = link;
      if (link) link.setAttribute("aria-current", "true");
    }

    /*
     * 用「滚动位置」判定当前小节，不用 IntersectionObserver。
     *
     * 原来的 IO 方案 rootMargin 是 "-20% 0px -70% 0px"，可触发区只有视口
     * 中间 10% 条带；实测连续滚动（跳页、拖滚动条、程序化 scrollTo）时
     * 小标题会整段跨过这条窄带，观察者拿不到 entry，大纲就一直是空白。
     * 这里改成：取「视口上方 1/3 处」之前最后一个标题作为当前项 ——
     * 与读者「读到哪了」的直觉一致，且任何滚动方式都稳定。
     */
    var headingIds = Object.keys(byId);
    var headings = [];
    headingIds.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) headings.push({ id: id, el: el });
    });
    if (!headings.length) return;

    function update() {
      var line = window.innerHeight * 0.34;
      var active = headings[0];
      for (var i = 0; i < headings.length; i += 1) {
        var top = headings[i].el.getBoundingClientRect().top;
        if (top <= line) active = headings[i];
        else break;
      }
      setCurrent(byId[active.id]);
    }

    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        ticking = false;
        update();
      });
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    update();
  }

  // ---- 阅读进度条（Owner PR #12：文章页顶部 2px 朱红线） ---------------
  // 只在有 [data-read-progress] 的文章页运行；用 rAF 合并滚动事件。
  function initProgress() {
    var bar = document.querySelector("[data-read-progress]");
    var article = document.querySelector("[data-article-page] .read-body");
    if (!bar || !article) return;

    var ticking = false;
    function update() {
      ticking = false;
      var rect = article.getBoundingClientRect();
      var vh = window.innerHeight || document.documentElement.clientHeight;
      // 可滚动长度：正文高度 - 视口高度的 40%（读完最后一段即满格）
      var total = rect.height - vh * 0.4;
      if (total <= 0) {
        bar.style.transform = "scaleX(1)";
        return;
      }
      var passed = Math.min(total, Math.max(0, -rect.top + vh * 0.2));
      bar.style.transform = "scaleX(" + (passed / total).toFixed(4) + ")";
    }

    function onScroll() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(update);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    update();
  }

  function boot() {
    if (!isReadingRoute()) return;

    document.addEventListener("click", onThemeClick);
    // 首屏脚本（app.html）已设置 .dark，这里只同步按钮文案
    syncThemeLabel();
    initToc();
    initProgress();

    // 折叠目录里的锚点跳到正文后收起，避免遮挡阅读
    document.addEventListener("click", function (event) {
      var link =
        event.target && event.target.closest
          ? event.target.closest("details.toc-collapsed a")
          : null;
      if (!link) return;
      var details = link.closest("details");
      if (details) details.open = false;
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
