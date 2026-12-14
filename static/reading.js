/**
 * 阅读站轻量脚本（无框架，生产 br ≈2KB）。
 *
 * 1. 阅读路由不 hydration（`csr = dev`）：主题、TOC 高亮/锚点滚动、进度用纯 DOM。
 * 2. 跨文档 VT 在 `static/reading-transitions.js`（head 同步）处理；本脚本只管页内交互。
 * 3. 只在有 `.paper-root` 的阅读路由运行；同一容器只绑定一次。
 * 4. 返回链接默认走 href；仅 canonical 详情 + 空 hash + 同源同 collection
 *    静态索引 referrer + history.length > 1 时，才对 [data-reading-back] 历史后退。
 * 5. 按需搜索拆到 `static/search.js`，只由 /pages/search 加载。
 */
(function () {
  "use strict";

  var THEME_KEY = "mode-watcher-mode";
  var hashChanged = false;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  /** 是否阅读路由：以 DOM 里的 `.paper-root` 为准（兼容 .html 直链入口）。 */
  function isReadingRoute() {
    return !!document.querySelector(".paper-root");
  }

  /** 只处理主键、无修饰键的普通点击。 */
  function plainClick(event) {
    return !(
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    );
  }

  /** 目录 href 片段 → 可查 ID：%E6… 解码；非法编码回退原文。 */
  function fragmentId(href) {
    var raw = (href || "").slice(1);
    try {
      return decodeURIComponent(raw);
    } catch (e) {
      return raw;
    }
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

  function syncThemeLabel(mode) {
    var label = modeLabel(mode || readMode());
    var glyph = document.querySelector("[data-theme-glyph]");
    if (glyph) glyph.textContent = label;
    var toggle = document.querySelector("[data-theme-toggle]");
    if (toggle) toggle.setAttribute("aria-label", "切换夜间版，当前：" + label);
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

  function onThemeClick(event) {
    var target = event.target;
    var el = target && target.closest ? target.closest("[data-theme-toggle]") : null;
    if (!el) return;
    var current = readMode();
    applyMode(current === "system" ? "dark" : current === "dark" ? "light" : "system");
  }

  /** 系统偏好变化时，只有「跟随系统」模式需要重新应用。 */
  function watchTheme() {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    function onChange() {
      if (readMode() === "system") applyMode("system");
    }
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  /** 返回窄条件（纯函数）：仅同 collection 静态索引来源才用历史后退。 */
  function canRestoreBack(pathname, hash, referrer, historyLength, href, origin, hashChanged) {
    if (hashChanged || hash || historyLength <= 1) return false;
    var detail = pathname.match(/^\/pages\/article\/(articles|events)\//);
    if (!detail) return false;
    var collection = detail[1];
    var allowed =
      collection === "articles"
        ? /^\/articles(?:\/page\/\d+)?$/
        : /^\/events(?:\/source\/[^/]+)?(?:\/page\/\d+)?$/;
    function sameIndex(path) {
      return allowed.test(path.replace(/\/index(?:\.html)?$|\.html$|\/$/, ""));
    }
    try {
      var dest = new URL(href, origin);
      if (dest.origin !== origin || !sameIndex(dest.pathname)) return false;
      var source = new URL(referrer);
      return source.origin === origin && sameIndex(source.pathname);
    } catch (e) {
      return false;
    }
  }

  function onBackClick(event) {
    if (!plainClick(event)) return;
    var link =
      event.target && event.target.closest ? event.target.closest("a[data-reading-back]") : null;
    if (!link || (link.target && link.target !== "_self")) return;
    if (
      !canRestoreBack(
        location.pathname,
        location.hash,
        document.referrer,
        window.history.length,
        link.href,
        location.origin,
        hashChanged,
      )
    ) {
      return;
    }
    event.preventDefault();
    window.history.back();
  }

  // ---- 跨文档 View Transition 已移至 static/reading-transitions.js ----------

  /** 目录锚点：hash 由原生锚点更新；解码 fragment 后用 rAF 修正滚动位置。 */
  function onTocClick(event) {
    if (!plainClick(event)) return;
    var link =
      event.target && event.target.closest
        ? event.target.closest('.toc a[href^="#"], .toc-collapsed a[href^="#"]')
        : null;
    if (!link) return;
    var details = link.closest("details");
    if (details) details.open = false;
    var target = document.getElementById(fragmentId(link.getAttribute("href")));
    if (!target) return;
    requestAnimationFrame(function () {
      target.scrollIntoView({
        block: "start",
        behavior: reduceMotion.matches ? "auto" : "smooth",
      });
    });
  }

  // ---- 文章目录滚动高亮 ---------------------------------------------------
  function initToc() {
    var toc = document.querySelector("[data-article-toc]");
    if (!toc || toc.dataset.tocBound === "1") return;
    toc.dataset.tocBound = "1";

    var links = Array.prototype.slice.call(toc.querySelectorAll('a[href^="#"]'));
    if (!links.length) return;

    var byId = {};
    links.forEach(function (link) {
      var id = fragmentId(link.getAttribute("href"));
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
     * 用「滚动位置」判定当前小节（原 IO 的窄条带在连续滚动时会漏 entry）。
     * 取视口上方 1/3 处之前最后一个标题，与「读到哪了」的直觉一致。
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
    // BFCache 恢复后只重算高亮，不滚动页面（不覆盖浏览器恢复的位置）
    window.addEventListener("pageshow", update);
    update();
  }

  // ---- 阅读进度条（文章页顶部 2px 朱红线） --------------------------------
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
    window.addEventListener("pageshow", update);
    update();
  }

  function boot() {
    if (!isReadingRoute()) return;

    document.addEventListener("click", onThemeClick);
    document.addEventListener("click", onBackClick);
    document.addEventListener("click", onTocClick);
    // 一旦发生页内锚点导航，即使随后后退清掉 hash，也不再让返回走历史栈
    window.addEventListener("hashchange", function () {
      hashChanged = true;
    });
    // 首屏脚本（app.html）已设置 .dark，这里只同步按钮文案
    syncThemeLabel();
    watchTheme();

    initToc();
    initProgress();

    // BFCache 恢复：按当前系统偏好重新应用主题
    window.addEventListener("pageshow", function (event) {
      if (!event.persisted) return;
      applyMode(readMode());
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
