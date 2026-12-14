/** 阅读站跨文档 VT：list↔detail 标题共享；旧 Chromium/reduced-motion 跳过。 */
(function () {
  "use strict";
  var w = window;
  var d = document;
  if (!w || !d || w.__readingTransitions) return;
  w.__readingTransitions = 1;
  var t = null;
  var click = null;
  var hidden = null;
  var hiddenVal = "";
  var css = null;
  var mq = w.matchMedia && w.matchMedia("(prefers-reduced-motion: reduce)");

  function off(ua, reduce) {
    if (reduce) return true;
    var m = /(?:Chromium|Chrome|CriOS|HeadlessChrome|Edg(?:A|iOS)?)\/(\d+)/.exec(ua || "");
    return !!m && Number(m[1]) < 150;
  }
  var disabled = off(navigator.userAgent, mq && mq.matches);
  function relocate() {
    if (css && disabled) (d.head || d.documentElement).appendChild(css);
  }
  function sync() {
    disabled = off(navigator.userAgent, mq && mq.matches);
    if (!disabled) {
      if (css && css.parentNode) css.parentNode.removeChild(css);
      css = null;
      return;
    }
    if (!css) {
      css = d.createElement("style");
      css.textContent = "@view-transition{navigation:none}";
    }
    relocate();
    var vt = d.activeViewTransition;
    if (vt && vt.skipTransition) vt.skipTransition();
  }
  sync();
  if (mq) {
    if (mq.addEventListener) mq.addEventListener("change", sync);
    else if (mq.addListener) mq.addListener(sync);
  }
  d.addEventListener("DOMContentLoaded", relocate);

  function path(href) {
    var p;
    try {
      var u = new URL(href, location.href);
      if (u.origin !== location.origin) return "";
      p = u.pathname;
    } catch (e) {
      return "";
    }
    return (
      p
        .replace(/\/index\.html$/i, "/")
        .replace(/\.html$/i, "")
        .replace(/\/+$/, "") || "/"
    );
  }
  function key(href) {
    var m = /^\/pages\/article\/(articles|events)\/([^/]+)$/.exec(path(href));
    if (!m) return "";
    var stem = m[2];
    try {
      stem = decodeURIComponent(stem);
    } catch (e) {}
    return m[1] + "/" + stem;
  }
  function list(href) {
    var p = path(href);
    return (
      p === "/" ||
      /^\/(?:events|articles)(?:\/|$)/.test(p) ||
      /^\/pages(?:\/(?:archive|search|tags(?:\/[^/]+)?|page\/\d+))?$/.test(p)
    );
  }
  function box(a) {
    var el = a.closest ? a.closest("[data-reading-title]") : null;
    if (el) return el;
    var li = a.closest ? a.closest("li") : null;
    return li ? li.querySelector("[data-reading-title]") : null;
  }
  function find(k, prefer) {
    if (prefer && key(prefer.href) === k) {
      var hit = box(prefer);
      if (hit) return hit;
    }
    var links = d.querySelectorAll('a[href*="/pages/article/"]');
    var found = [];
    for (var i = 0; i < links.length; i += 1) {
      if (key(links[i].href) !== k) continue;
      var el = box(links[i]);
      if (el && found.indexOf(el) < 0) found.push(el);
    }
    return found.length === 1 ? found[0] : null;
  }
  function clear() {
    if (!t) return;
    t.style.viewTransitionName = "";
    t = null;
  }
  function hide(h1) {
    if (h1 && h1.style.viewTransitionName !== "none") {
      hidden = h1;
      hiddenVal = h1.style.viewTransitionName;
      h1.style.viewTransitionName = "none";
    }
  }
  function flush() {
    if (!hidden) return;
    hidden.style.viewTransitionName = hiddenVal;
    hidden = null;
  }
  function name(el) {
    clear();
    if (!el || el.style.viewTransitionName) return;
    el.style.viewTransitionName = "reading-title";
    t = el;
  }
  function done(vt) {
    if (!vt || !vt.finished) return;
    vt.finished.then(
      function () {
        clear();
        flush();
      },
      function () {
        clear();
        flush();
      },
    );
  }
  function onClick(event) {
    click = null;
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    var a = event.target && event.target.closest ? event.target.closest("a[href]") : null;
    if (a && (!a.target || a.target === "_self")) click = a;
  }
  d.addEventListener("click", onClick, true);

  function stopped(event) {
    if (!disabled) return false;
    var vt = event.viewTransition;
    if (vt && vt.skipTransition) vt.skipTransition();
    return true;
  }

  function swap(event) {
    if (stopped(event)) return;
    var vt = event.viewTransition;
    var a = click;
    click = null;
    if (!vt) return;
    var act = event.activation;
    var to = act && act.entry && act.entry.url ? act.entry.url : a && a.href;
    var dst = key(to);
    var src = key(location.href);
    var h1 = d.querySelector(".article-head h1");
    if (src) {
      clear();
      if (dst || !list(to)) {
        hide(h1);
        done(vt);
      }
      return;
    }
    if (!dst) return clear();
    var el = find(dst, a);
    if (el) {
      name(el);
      done(vt);
    }
  }

  function reveal(event) {
    if (stopped(event)) return;
    var vt = event.viewTransition;
    if (!vt) return clear();
    var act = event.activation || (w.navigation && w.navigation.activation);
    var src = key(act && act.from && act.from.url);
    var dst = key(location.href);
    clear();
    if (dst) {
      if (src) {
        hide(d.querySelector(".article-head h1"));
        done(vt);
      }
      return;
    }
    if (!src) return;
    var el = find(src);
    if (el) {
      name(el);
      done(vt);
    }
  }

  w.addEventListener("pageswap", swap);
  w.addEventListener("pagereveal", reveal);
  w.addEventListener("pageshow", function (event) {
    if (event.persisted) {
      click = null;
      clear();
      flush();
    }
  });
})();
