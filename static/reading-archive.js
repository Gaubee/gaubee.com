/* 归档页滚动高亮：只观察月份 h2（约一百多个，不是 1544 条内容），
   rAF 合并 scroll/resize，给 TOC 月份与所属年份链接设置 aria-current。
   不接管锚点、不做滚动动画；reduced-motion 的平滑滚动由 reading.css 关闭。 */
(function () {
  "use strict";

  var root = document.querySelector("[data-archive-page]");
  if (!root) return;

  var links = root.querySelectorAll('.archive-toc a[href^="#"], .archive-mobile-toc a[href^="#"]');
  var months = root.querySelectorAll('h2[id^="month-"]');
  if (!links.length || !months.length) return;

  var last = "";

  function update() {
    var line = window.innerHeight * 0.34;
    var active = months[0];
    for (var i = 0; i < months.length; i += 1) {
      if (months[i].getBoundingClientRect().top <= line) active = months[i];
      else break;
    }
    var scrolling = document.scrollingElement || document.documentElement;
    if (scrolling.scrollTop + window.innerHeight >= scrolling.scrollHeight - 2) {
      active = months[months.length - 1];
    }
    if (active.id === last) return;
    last = active.id;

    // month-2026-12 → year-2026；month-undated → year-undated。
    var yearId = "year-" + active.id.slice(6).split("-")[0];
    for (var j = 0; j < links.length; j += 1) {
      var href = links[j].getAttribute("href");
      if (href === "#" + active.id || href === "#" + yearId) {
        links[j].setAttribute("aria-current", "location");
      } else {
        links[j].removeAttribute("aria-current");
      }
    }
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
  window.addEventListener("pageshow", update);
  update();
})();
