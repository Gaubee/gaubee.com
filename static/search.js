/**
 * 搜索页驱动（/pages/search 独占，生产 br ≈1.5KB）。
 *
 * 正交意图：
 * 1. 原始需求（Owner 2026-12-08 Milestone B）：把 A1 头版的搜索占位变成真实检索，
 *    但**首开不为搜索付字节**——头版/文章页不加载本文件，也不下载 18.7MB 静态索引。
 * 2. 查询提交后才 `POST /api/search`（search-server：SQLite FTS5 + 向量混合），
 *    服务不可用/超时（2.5s）时给可读错误文案，页面底部的浏览入口保持可用。
 * 3. 为什么不用 MiniSearch 静态索引：分片总量 18.7MB（br 后仍 ~5MB 量级），
 *    首查要先拉 manifest + 命中应用的全部分片，首开与移动端都不可接受；
 *    服务端索引常驻内存，单次查询毫秒级。
 * 4. 为什么放在 `static/search.js` 而不是 `static/reader/`：后者由
 *    `scripts/build-reader-island.ts` 的 emptyOutDir 整体清空重建，
 *    手写脚本放进去会在每次构建时被删掉。与 `static/reading.js` 同级最稳。
 * 5. 无 JS 降级：页面本身是 SSG 的说明 + 浏览入口；本脚本缺席时表单仍可
 *    GET 提交（URL 带 ?q=），用户不会看到空壳。脚本加载后接管提交。
 * 6. 结果 href 改写：索引里的 href 是 SPA 时代的 `/article/{collection}/{stem}`，
 *    阅读站的文章页是 `/pages/article/{collection}/{stem}`，这里统一补前缀。
 * 7. 安全：结果节点全部用 textContent 构建（不拼 innerHTML），
 *    excerpt 由服务端从 markdown 去标签后生成，仍按不可信文本处理。
 */

(function () {
  "use strict";

  /** 检索服务端点：生产由 openresty 把 /api/search 反代到 search-server。 */
  var SEARCH_ENDPOINT = "/api/search";
  /** 与既有 server-service 的请求上限一致（服务端去重后返回）。 */
  var SEARCH_LIMIT = 20;
  /**
   * 冷启动首查超时（P1-2，独立复核 2026-12-08）。
   *
   * 服务端 embedding 超时是 3s（search-server 的查询侧降级阈值，超时才转 FTS
   * 并置 degraded=true）。客户端此前 2.5s，会在服务端降级**之前**就 abort，
   * 于是 `degraded` 分支永远不可达、冷启动首查也更容易直接报错。
   * 现在留 2s 余量：5s ≥ 3s 降级 + 网络/排队时间。
   */
  var SEARCH_TIMEOUT_MS = 5000;
  /** 搜索范围：阅读站只有文章与短评两类内容。 */
  var SEARCH_APPS = ["articles", "event"];

  var form = document.querySelector("[data-search-form]");
  var input = document.querySelector("[data-search-input]");
  var submit = document.querySelector("[data-search-submit]");
  var status = document.querySelector("[data-search-status]");
  var message = document.querySelector("[data-search-message]");
  var list = document.querySelector("[data-search-results]");
  if (!form || !input || !status || !message || !list) return;

  /** 当前进行中的请求控制器（新查询取消旧查询）。 */
  var controller = null;
  /** 最近一次成功的查询串，用于「同词不重查」。 */
  var lastQuery = null;

  function setState(state, text) {
    status.setAttribute("data-search-state", state);
    message.textContent = text;
    // results 态才展示列表；其余状态（含 loading）收起旧结果，避免误读。
    list.hidden = state !== "results";
    if (submit) submit.disabled = state === "loading";
  }

  /**
   * 索引 href（`/article/...`）→ 阅读站文章页（`/pages/article/...`）。
   *
   * P2（独立复核 2026-12-08）：只接受**以 `/article/` 开头的同源路径**。
   * 服务端返回的 href 是数据，不能当可信 URL 直接赋给 `a.href`：
   * `javascript:…`、`//evil.com`、`https://…` 都会变成可点的外链/执行入口。
   * 其余一律落到 `/pages`（浏览入口），结果仍可读但不会跳出站点。
   */
  function readingHref(href) {
    if (typeof href === "string" && href.indexOf("/article/") === 0 && href.indexOf("//") !== 3) {
      return "/pages" + href;
    }
    return "/pages";
  }

  /** 毫秒时间戳 → YYYY-MM-DD（无效值返回空串，行内就不显示日期）。 */
  function formatDate(ms) {
    if (typeof ms !== "number" || !isFinite(ms) || ms <= 0) return "";
    var date = new Date(ms);
    if (isNaN(date.getTime())) return "";
    var month = String(date.getMonth() + 1);
    var day = String(date.getDate());
    return date.getFullYear() + "-" + (month.length < 2 ? "0" + month : month) + "-" + (day.length < 2 ? "0" + day : day);
  }

  /** 构造一条结果行（DOM 搭建，不拼 HTML 字符串）。 */
  function renderResult(item) {
    var li = document.createElement("li");
    li.className = "search-result";

    var meta = document.createElement("p");
    meta.className = "search-result-meta";
    var date = formatDate(item.date);
    meta.textContent = [date, item.appName || item.appId || ""].filter(Boolean).join(" · ");

    var heading = document.createElement("h3");
    var link = document.createElement("a");
    link.href = readingHref(item.href);
    link.textContent = item.title || "(无标题)";
    heading.appendChild(link);

    li.appendChild(meta);
    li.appendChild(heading);

    if (typeof item.excerpt === "string" && item.excerpt.trim()) {
      var excerpt = document.createElement("p");
      excerpt.className = "search-result-excerpt";
      excerpt.textContent = item.excerpt.trim();
      li.appendChild(excerpt);
    }

    return li;
  }

  function renderResults(payload, query) {
    var results = Array.isArray(payload.results) ? payload.results : [];
    list.textContent = "";
    results.forEach(function (item) {
      if (item && typeof item === "object") list.appendChild(renderResult(item));
    });

    if (!results.length) {
      setState("empty", "没有找到与「" + query + "」相关的内容。可以换个关键词，或从下方入口直接浏览。");
      return;
    }

    var total = typeof payload.total === "number" && payload.total > 0 ? payload.total : results.length;
    var took = typeof payload.tookMs === "number" ? " · " + payload.tookMs + "ms" : "";
    var degraded = payload.degraded ? "（服务降级为关键词匹配）" : "";
    setState("results", "共 " + total + " 条结果" + took + degraded);
  }

  /** 清空结果与状态，回到初始态（空查询/清空输入时）。 */
  function resetIdle() {
    list.textContent = "";
    lastQuery = null;
    setState("idle", "输入关键词后按回车。");
  }

  /** 执行一次检索。query 已 trim 且非空。 */
  function run(query) {
    // 同词重查（输入框回车两次）直接复用当前结果/进行中的请求，不取消自己。
    if (query === lastQuery) return;
    if (controller) controller.abort();
    lastQuery = query;

    controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = null;
    if (controller) {
      timer = setTimeout(function () {
        controller.abort();
      }, SEARCH_TIMEOUT_MS);
    }

    setState("loading", "正在检索「" + query + "」…");

    fetch(SEARCH_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ q: query, apps: SEARCH_APPS, limit: SEARCH_LIMIT }),
      signal: controller ? controller.signal : undefined,
    })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then(function (payload) {
        // 过期响应（已被新查询取消）不会走到这里；防御服务返回非对象。
        if (!payload || typeof payload !== "object") throw new Error("bad payload");
        renderResults(payload, query);
      })
      .catch(function (error) {
        // 新查询取消了旧请求：由新请求负责状态，忽略这里。
        if (error && error.name === "AbortError" && query !== lastQuery) return;
        lastQuery = null;
        if (error && error.name === "AbortError") {
          setState("error", "检索超时。稍后重试，或从下方入口直接浏览。");
        } else {
          setState("error", "检索服务暂时不可用（网络错误）。稍后重试，或从下方入口直接浏览。");
        }
      })
      .then(function () {
        if (timer) clearTimeout(timer);
      });
  }

  /** 读取 URL 的 ?q=（无则空串）。 */
  function queryFromLocation() {
    try {
      return (new URLSearchParams(window.location.search).get("q") || "").trim();
    } catch (error) {
      return "";
    }
  }

  /** 提交：改写地址栏（可分享/刷新可复现），再检索。 */
  function onSubmit(event) {
    event.preventDefault();
    var query = input.value.trim();
    try {
      var url = new URL(window.location.href);
      if (query) url.searchParams.set("q", query);
      else url.searchParams.delete("q");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch (error) {
      /* file:// 等环境忽略地址栏改写 */
    }
    if (!query) {
      resetIdle();
      return;
    }
    run(query);
  }

  form.addEventListener("submit", onSubmit);

  // 浏览器后退/前进恢复查询串时重查（replaceState 不产生历史项，但外链跳转可能）。
  window.addEventListener("popstate", function () {
    var query = queryFromLocation();
    input.value = query;
    if (query) run(query);
    else resetIdle();
  });

  // 首开：URL 自带 ?q=（无 JS 提交后的回访）自动检索；否则保持 idle 说明态。
  var initial = queryFromLocation();
  if (initial) {
    input.value = initial;
    run(initial);
  } else {
    setState("idle", "输入关键词后按回车。");
  }
})();
