/* 阅读站意图预取：白名单同源阅读文档；rel=prefetch as=document；预算 8 / 并发 2。 */
(function () {
  "use strict";
  var w = typeof window !== "undefined" ? window : null;
  var d = typeof document !== "undefined" ? document : null;
  var loc = typeof location !== "undefined" ? location : null;
  if (!w || !d || !loc || w.__readingPrefetch) return;
  w.__readingPrefetch = 1;

  var nav = typeof navigator !== "undefined" ? navigator : null;
  var head = d.head || d.documentElement;
  if (!head) return;

  var seen = {},
    count = 0,
    queue = [],
    live = 0,
    hover = null,
    idled = false;

  function probe() {
    try {
      var l = d.createElement("link");
      return !!(l.relList && l.relList.supports && l.relList.supports("prefetch"));
    } catch (e) {
      return false;
    }
  }

  var can = probe();

  function net() {
    if (d.visibilityState === "hidden") return false;
    var c = nav && nav.connection;
    return !c || (!c.saveData && c.effectiveType !== "slow-2g" && c.effectiveType !== "2g");
  }

  d.addEventListener("visibilitychange", function () {
    if (!net()) queue.length = 0;
  });

  /* .html / /index / 尾斜线归一，用于白名单与去重。 */
  function nz(path) {
    var p = path
      .replace(/\/index(?:\.html)?$/i, "/")
      .replace(/\.html$/i, "")
      .replace(/\/+$/, "");
    return p || "/";
  }

  /* 合法 href → 规范同源 URL；拒绝外部/query/hash/当前页/工具与 raw 路径。 */
  function allow(href) {
    var u;
    try {
      u = new URL(href, loc.href);
    } catch (e) {
      return null;
    }
    if (u.origin !== loc.origin || u.search || u.hash) return null;
    var p = nz(u.pathname);
    if (p === nz(loc.pathname)) return null;
    if (/^\/(?:auth|api|app|raw|download)(?:\/|$)/i.test(p)) return null;
    if (
      /^\/pages\/article\/(?:articles|events)\/[^/]+$/.test(p) ||
      /^\/events(?:\/source\/(?:notes|x|github|weekly|monthly|archive)(?:\/page\/\d+)?|\/page\/\d+)?$/.test(
        p,
      ) ||
      /^\/articles(?:\/page\/\d+)?$/.test(p) ||
      /^\/pages(?:\/page\/\d+)?$/.test(p) ||
      /^\/pages\/(?:archive|about|search|tags(?:\/[^/]+)?)$/.test(p)
    ) {
      return u.origin + p;
    }
    return null;
  }

  function pump() {
    if (!net()) {
      queue.length = 0;
      return;
    }
    while (live < 2 && queue.length && net()) {
      (function (url) {
        var link = d.createElement("link"),
          done = false;
        function finish() {
          if (done) return;
          done = true;
          live -= 1;
          pump();
        }
        link.setAttribute("rel", "prefetch");
        link.setAttribute("as", "document");
        link.setAttribute("href", url);
        link.addEventListener("load", finish);
        link.addEventListener("error", finish);
        setTimeout(finish, 5000);
        live += 1;
        head.appendChild(link);
      })(queue.shift());
    }
  }

  function ask(href) {
    if (!can || !net()) return;
    var url = allow(href);
    if (!url || seen[url] || count >= 8) return;
    seen[url] = 1;
    count += 1;
    queue.push(url);
    pump();
  }

  /* download / 非 _self target / rel=external 都不是阅读意图，不预取。 */
  function eligible(link) {
    return (
      !(link.hasAttribute && link.hasAttribute("download")) &&
      (!link.target || link.target === "_self") &&
      !/(^|\s)external(\s|$)/i.test(link.rel || "")
    );
  }

  function linkAt(event) {
    var node = event && event.target;
    var link = node && node.closest ? node.closest("a[href]") : null;
    return link && eligible(link) ? link : null;
  }

  function cancel() {
    if (!hover) return;
    clearTimeout(hover.timer);
    hover = null;
  }

  d.addEventListener("pointerover", function (event) {
    if (event.pointerType !== "mouse") return;
    var link = linkAt(event);
    if (!link || (hover && hover.link === link)) return;
    cancel();
    hover = {
      link: link,
      timer: setTimeout(function () {
        hover = null;
        ask(link.href);
      }, 80),
    };
  });

  d.addEventListener("pointerout", function (event) {
    var to = event.relatedTarget;
    if (hover && (!to || !hover.link.contains || !hover.link.contains(to))) cancel();
  });

  d.addEventListener("pointercancel", cancel);

  d.addEventListener("focusin", function (event) {
    var link = linkAt(event);
    if (link) ask(link.href);
  });

  d.addEventListener("pointerdown", function (event) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    var link = linkAt(event);
    if (link) ask(link.href);
  });

  function idle() {
    if (idled) return;
    idled = true;
    if (!net() || !d.querySelectorAll) return;
    var links = d.querySelectorAll("a.post-nav-prev, a.post-nav-next");
    for (var i = 0; i < links.length && i < 2; i += 1) {
      if (eligible(links[i])) ask(links[i].href);
    }
  }

  function idleSoon() {
    if (w.requestIdleCallback) w.requestIdleCallback(idle, { timeout: 2500 });
    else setTimeout(idle, 1200);
  }

  w.addEventListener("load", idleSoon, { once: true });
})();
