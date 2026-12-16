import { gzipSync } from "node:zlib";

import { expect, test, type Page } from "@playwright/test";

type BootSample = {
  present: boolean;
  display: string;
  visibility: string;
  opacity: string;
  htmlClass: string;
  hasReaderMeta: boolean;
};

type BootTrace = {
  mutation: Array<{ display: string; visibility: string }>;
  domLoaded: BootSample | null;
  frames: BootSample[];
};

/**
 * 从文档初始化就盯着启动屏：
 * - MutationObserver 记录节点刚插入时的 computed display（此时内联 style 可能还没解析，
 *   仅作诊断，不作为可见性判据）；
 * - DOMContentLoaded 同步采样，并在随后连续 10 个 rAF 帧采样。
 * 阅读页 boot 应从一开始 display:none 或已被移除；SPA /app 则应真正显示。
 */
async function installBootProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const trace: BootTrace = {
      mutation: [],
      domLoaded: null,
      frames: [],
    };
    (window as typeof window & { __bootTrace?: BootTrace }).__bootTrace = trace;

    const sample = (): BootSample => {
      const boot = document.getElementById("gaubee-boot");
      const htmlClass = document.documentElement.className;
      const hasReaderMeta = Boolean(document.querySelector('meta[name="gaubee-reader"]'));
      if (!boot) {
        return {
          present: false,
          display: "absent",
          visibility: "absent",
          opacity: "absent",
          htmlClass,
          hasReaderMeta,
        };
      }
      const style = getComputedStyle(boot);
      return {
        present: true,
        display: style.display,
        visibility: style.visibility,
        opacity: style.opacity,
        htmlClass,
        hasReaderMeta,
      };
    };

    const observer = new MutationObserver(() => {
      const boot = document.getElementById("gaubee-boot");
      if (!boot) return;
      const style = getComputedStyle(boot);
      trace.mutation.push({ display: style.display, visibility: style.visibility });
    });
    observer.observe(document, { childList: true, subtree: true });

    document.addEventListener(
      "DOMContentLoaded",
      () => {
        trace.domLoaded = sample();
        let frame = 0;
        const tick = () => {
          trace.frames.push(sample());
          frame += 1;
          if (frame < 10) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      },
      { once: true },
    );
  });
}

async function readBootTrace(page: Page): Promise<BootTrace> {
  return page.evaluate(() => {
    const trace = (window as typeof window & { __bootTrace?: BootTrace }).__bootTrace;
    if (!trace) throw new Error("boot trace 未安装");
    return trace;
  });
}

function bootIsVisible(sample: BootSample): boolean {
  return (
    sample.present &&
    sample.display !== "none" &&
    sample.visibility !== "hidden" &&
    sample.opacity !== "0"
  );
}

async function waitBootFrames(page: Page): Promise<void> {
  // Let the first rAF samples fire before polling; the spatial room starts its WebGL
  // initialization as soon as the module executes, which can otherwise starve the
  // boot-probe frames under software rendering.
  await page.waitForTimeout(200);
  await expect
    .poll(async () => (await readBootTrace(page)).frames.length, { timeout: 8000 })
    .toBeGreaterThanOrEqual(10);
}

/** 阅读路由：首绘不得出现 boot，首 10 帧也不得出现。 */
async function expectReaderBootHidden(page: Page, label: string): Promise<void> {
  await waitBootFrames(page);
  const trace = await readBootTrace(page);
  expect(trace.domLoaded, `${label} 缺少 DOMContentLoaded 采样`).not.toBeNull();
  expect(trace.domLoaded!.htmlClass, `${label} 不应启用 gaubee-spa-boot`).not.toContain(
    "gaubee-spa-boot",
  );
  expect(
    !trace.domLoaded!.present || trace.domLoaded!.display === "none",
    `${label} DOMContentLoaded 时启动屏未隐藏：${JSON.stringify(trace.domLoaded)}`,
  ).toBe(true);

  const visible = trace.frames.filter(bootIsVisible);
  expect(visible, `${label} 首 10 帧出现启动屏：${JSON.stringify(visible)}`).toEqual([]);
}

/** SPA /app：无 reader meta 时应带 gaubee-spa-boot 标记；启动可能快于 DOMReady。 */
async function expectSpaBootFlags(page: Page, label: string): Promise<BootTrace> {
  await waitBootFrames(page);
  const trace = await readBootTrace(page);
  expect(trace.domLoaded, `${label} 缺少 DOMContentLoaded 采样`).not.toBeNull();
  expect(trace.domLoaded!.hasReaderMeta, `${label} 不应有 gaubee-reader meta`).toBe(false);
  expect(trace.domLoaded!.htmlClass, `${label} 缺少 gaubee-spa-boot`).toContain("gaubee-spa-boot");
  return trace;
}

/**
 * SSG 阅读站 E2E 测试。
 *
 * 正交意图：
 * 1. 原始需求（2026-12-08，Milestone A）：阅读站不依赖 SPA hydration。
 * 2. 2026-12-14 沉浸阅读改版：根 `/` 是事件流首页（按天分组），
 *    文章退居 `stream-sidebar` 的独立 `article-shelf`；`/events`、`/articles`
 *    是两条独立索引，详情仍走 canonical `/pages/article/<collection>/<stem>`。
 * 3. 锁定 SEO 契约：title / description / canonical / OG 完整，文章 URL 不变。
 * 4. 锁定 no-JS 友好：禁用 JS 后正文、事件流与列表仍完整（SSG 直出）。
 * 5. 锁定阅读层性能契约：生产环境不加载 hydration JS / 不加载 SPA 的 app.css。
 * 6. 启动屏只在工具 SPA 显示；阅读页首绘与站内跳转不得重播 LOGO。
 * 7. 箭头改为 SVG 图标后，链接可访问名仍保持纯文字语义。
 */

test.describe("事件流首页（根路径 /）", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("首屏是事件流，且按天分组（日期倒序、组内不串天）", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });

    await expect(page.locator(".stream-home")).toHaveCount(1);
    await expect(page.locator(".stream-intro")).toHaveCount(1);
    await expect(page.locator(".stream-layout")).toHaveCount(1);

    const feed = page.locator(".stream-feed");
    await expect(feed).toHaveCount(1);

    const groups = feed.locator(".day-group[data-date]");
    expect(await groups.count(), "首页必须按天分组").toBeGreaterThanOrEqual(2);

    const dates = await groups.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-date") ?? ""),
    );
    for (const date of dates) {
      expect(date, `day-group data-date 非法：${date}`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(new Set(dates).size, "同一天只能出现一个 day-group").toBe(dates.length);
    expect(dates, "day-group 必须按日期倒序").toEqual([...dates].sort().reverse());

    for (const group of await groups.all()) {
      await expect(group.locator(".day-heading")).toHaveCount(1);
      const dataDate = await group.getAttribute("data-date");
      await expect(group.locator(".day-heading time")).toHaveAttribute("datetime", dataDate!);
      expect(await group.locator(".event-entry[data-kind]").count()).toBeGreaterThan(0);
    }

    // 首屏：事件本身要进入第一屏，不能被导语/文章区挤到折叠线以下。
    const firstEntry = feed.locator(".event-entry[data-kind]").first();
    await expect(firstEntry).toBeVisible();
    const box = await firstEntry.boundingBox();
    expect(box, "首条事件未渲染").not.toBeNull();
    expect(box!.y, `首条事件 y=${box!.y} 不在首屏`).toBeLessThan(900);
    expect(box!.y + box!.height).toBeGreaterThan(0);
  });

  test("事件条目结构完整，且事件流不混入文章", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });

    const entries = page.locator(".stream-feed .event-entry[data-kind]");
    const count = await entries.count();
    expect(count).toBeGreaterThanOrEqual(3);

    for (let index = 0; index < Math.min(count, 8); index += 1) {
      const entry = entries.nth(index);
      await expect(entry.locator(".event-meta")).toHaveCount(1);
      await expect(entry.locator(".event-title")).toHaveCount(1);
      const open = entry.locator(".event-open");
      await expect(open).toHaveCount(1);
      const href = await open.getAttribute("href");
      expect(href, "事件条目必须指向事件详情 canonical").toMatch(/^\/pages\/article\/events\//);
      const kind = await entry.getAttribute("data-kind");
      expect(kind?.trim().length, "event-entry 缺少 data-kind").toBeGreaterThan(0);
    }

    // 文章只能出现在独立的低位入口，不能混进事件流。
    expect(
      await page.locator('.stream-feed a[href^="/pages/article/articles/"]').count(),
      "事件流里出现了文章链接",
    ).toBe(0);
  });

  test("文章与月刊入口独立低位：sidebar 的两个 article-shelf 都位于事件流之后", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "networkidle" });

    const feed = page.locator(".stream-feed");
    // 事件月刊复用 `article-shelf` 样式类；这里只锁定「最新文章」这一书架。
    const shelf = page.locator(".stream-sidebar .article-shelf:not(.monthly-issues)");
    const monthly = page.locator(".stream-sidebar .article-shelf.monthly-issues");
    await expect(feed).toHaveCount(1);
    await expect(shelf).toHaveCount(1);
    await expect(monthly).toHaveCount(1);

    // 独立入口固定指向文章索引（不抢事件流首屏）。
    await expect(
      page
        .locator(
          '.stream-sidebar a[href="/articles"], .stream-sidebar .article-shelf[href="/articles"]',
        )
        .first(),
    ).toBeVisible();

    const shelfEntries = shelf.locator(".shelf-entry");
    expect(await shelfEntries.count(), "article-shelf 没有条目").toBeGreaterThan(0);

    const sidebarStyle = await page.locator(".stream-sidebar").evaluate((element) => {
      const style = getComputedStyle(element);
      return { position: style.position, overflowY: style.overflowY, maxHeight: style.maxHeight };
    });
    expect(sidebarStyle.position, "长侧栏不应 sticky 裁切后续文章").not.toBe("sticky");
    expect(sidebarStyle.overflowY, "首页侧栏不应形成嵌套滚动区").not.toBe("auto");
    expect(sidebarStyle.maxHeight, "首页侧栏不应受视口高度裁切").toBe("none");

    const hrefs = await shelf
      .locator("a, .shelf-entry[href]")
      .evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLAnchorElement).getAttribute("href") ?? ""),
      );
    expect(hrefs.length, "article-shelf 条目没有 href").toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(
        href === "/articles" || href.startsWith("/pages/article/articles/"),
        `article-shelf 出现非文章 href：${href}`,
      ).toBe(true);
    }

    // 月刊是独立低位书架：条目必须指向可预渲染的 /events/month/YYYY-MM。
    const monthlyEntries = monthly.locator(".shelf-entry");
    expect(await monthlyEntries.count(), "月刊 article-shelf 没有条目").toBeGreaterThan(0);
    const monthlyHrefs = await monthly
      .locator(".shelf-entry a[href]")
      .evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLAnchorElement).getAttribute("href") ?? ""),
      );
    expect(monthlyHrefs.length, "月刊 article-shelf 条目没有 href").toBeGreaterThan(0);
    for (const href of monthlyHrefs) {
      expect(href, `月刊条目不是静态月刊路径：${href}`).toMatch(
        /^\/events\/month\/\d{4}-(0[1-9]|1[0-2])$/,
      );
    }

    // 低位：DOM 中位于事件流之后，不以视觉 order 覆盖首屏动线。
    const shelfFollowsFeed = await page.evaluate(() => {
      const feedNode = document.querySelector(".stream-feed");
      const shelfNode = document.querySelector(".article-shelf:not(.monthly-issues)");
      const monthlyNode = document.querySelector(".article-shelf.monthly-issues");
      if (!feedNode || !shelfNode || !monthlyNode) return false;
      const follows = (node: Element): boolean =>
        Boolean(feedNode.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
      return follows(shelfNode) && follows(monthlyNode);
    });
    expect(shelfFollowsFeed, "article-shelf 不应混在事件流之前/之中").toBe(true);
  });

  test("首页 canonical 仍指向站点根", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://gaubee.com/",
    );
  });

  test("首页不出现编辑器入口（工具已迁出公共阅读导航）", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator("header nav").first()).not.toContainText("编辑器");
    await expect(page.locator("footer").first()).not.toContainText("在编辑器打开");
  });

  test("首页正文使用 MiSans 自托管字体并署名", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    // 页脚字体署名（MiSans 许可要求）
    await expect(page.locator("footer").first()).toContainText("MiSans");
    // 字体文件真实可下载（首屏两片）
    for (const url of [
      "/fonts/misans-regular.latin.woff2",
      "/fonts/misans-regular.han-common.woff2",
    ]) {
      const response = await page.request.get(url);
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"] ?? "").toContain("woff2");
    }
  });
});

test.describe("全部内容（/pages）", () => {
  test("时间流保留全部内容与分页", async ({ page }) => {
    await page.goto("/pages", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: "全部内容" })).toHaveCount(1);
    expect(await page.locator(".feed-item").count()).toBeGreaterThan(10);
    await expect(page.locator(".pager")).toContainText("第 1 /");
  });

  test("文章详情页含完整正文与目录（SEO + 阅读）", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform", { waitUntil: "networkidle" });
    await expect(page).toHaveTitle(/AI 生命体/);
    // 页面唯一 h1 是文章标题
    await expect(page.getByRole("heading", { level: 1 })).toContainText("AI 生命体");
    // SEO meta
    const desc = await page.locator('meta[name="description"]').getAttribute("content");
    expect(desc?.length).toBeGreaterThan(50);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(canonical).toBe("https://gaubee.com/pages/article/articles/0060.ai-lifeform");
    // 正文（.read-body）
    const bodyText = await page.locator(".read-body").textContent();
    expect(bodyText?.length).toBeGreaterThan(500);
    // 目录：宽屏 sticky 目录存在且链接指向真实 heading id
    const toc = page.locator(".toc[data-article-toc]");
    await expect(toc).toHaveCount(1);
    const firstHref = await toc.locator("a").first().getAttribute("href");
    expect(firstHref?.startsWith("#")).toBe(true);
    const targetId = firstHref!.slice(1);
    await expect(page.locator(`[id="${targetId}"]`)).toHaveCount(1);
  });

  test("文章正文 h1 已降级为 h2（页面唯一 h1）", async ({ page }) => {
    // 0017 正文里有两处 `# ` 一级标题，是降级规则的真实样本
    await page.goto("/pages/article/articles/0017.The-Study-of-Folklore", {
      waitUntil: "networkidle",
    });
    expect(await page.locator(".read-body h1").count()).toBe(0);
    expect(await page.locator(".read-body h2").count()).toBeGreaterThanOrEqual(2);
    expect(await page.locator("h1").count()).toBe(1);
  });

  test("互链：文章页保留 raw markdown 入口，不再出现编辑器入口", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform", { waitUntil: "networkidle" });
    const raw = page.locator('a[href="/pages/raw/articles/0060.ai-lifeform.md"]');
    await expect(raw).toHaveCount(1);
    await expect(raw).toContainText("原始 Markdown");
    // 编辑器已迁出阅读站（工具站 /app/* 不进入公共阅读导航/题头）。
    expect(await page.locator('a:has-text("在编辑器打开")').count()).toBe(0);
  });

  test("raw markdown 端点返回 text/markdown", async ({ request }) => {
    const resp = await request.get("/pages/raw/articles/0060.ai-lifeform.md");
    expect(resp.status()).toBe(200);
    const contentType = resp.headers()["content-type"] ?? "";
    expect(contentType).toContain("text/markdown");
    const body = await resp.text();
    expect(body).toContain("title:");
    expect(body).toContain("AI 生命体");
  });

  test("标签页列出带该标签的内容", async ({ page }) => {
    await page.goto("/pages/tags/article", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: /标签：article/ })).toHaveCount(1);
    const links = page.locator('a[href*="/pages/article/"]');
    expect(await links.count()).toBeGreaterThan(0);
  });

  test("归档页按年月分组", async ({ page }) => {
    await page.goto("/pages/archive", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: "归档" })).toHaveCount(1);
    expect(await page.locator(".archive-month h2").count()).toBeGreaterThan(0);
  });
});

/**
 * 复核 P1-3：预渲染产物可被直接访问为 `index.html` / `pages.html` /
 * `archive.html`。启动屏退场不能靠 pathname 前缀（这些形态不匹配 `/pages`），
 * 必须按 DOM 里的 `.paper-root` 判断，否则永久卡在启动屏。
 */
test.describe("预渲染 .html 直链入口（启动屏退场）", () => {
  for (const path of ["/index.html", "/pages.html", "/pages/archive.html"]) {
    test(`${path} 启动屏退场且内容可见`, async ({ page }) => {
      await page.goto(path, { waitUntil: "networkidle" });
      // 启动屏由 app.html 脚本移除（最长 2500ms 兜底）
      await expect(page.locator("#gaubee-boot")).toHaveCount(0, { timeout: 6000 });
      // 阅读站根节点存在，且不是 SPA 外壳
      await expect(page.locator(".paper-root")).toHaveCount(1);
      await expect(page.locator(".app-layout")).toHaveCount(0);
      // 正文/列表真的渲染出来（不是空壳）
      const text = (await page.locator("body").innerText()).trim();
      expect(text.length).toBeGreaterThan(200);
    });
  }

  test("/pages.html 的主题切换按钮可用（reading.js 也按 DOM 判断）", async ({ page }) => {
    await page.goto("/pages.html", { waitUntil: "networkidle" });

    const toggle = page.locator("[data-theme-toggle]");
    await expect(toggle).toHaveCount(1);

    // 先把偏好固定到「日间版」并应用，避免依赖上一用例残留的 localStorage
    await page.evaluate(() => {
      localStorage.setItem("mode-watcher-mode", "light");
      document.documentElement.classList.remove("dark");
      document.documentElement.style.colorScheme = "light";
    });
    const before = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    expect(before).toBe(false);

    // light → system（app.html 阵营判定）；再点一次 system → dark，必然变色
    await toggle.click();
    await page.waitForTimeout(250);
    await toggle.click();
    await page.waitForTimeout(400);

    const after = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    expect(after, "点击两次后应切到另一态").not.toBe(before);

    // 偏好确实落盘（与 SPA 共用 mode-watcher-mode）
    const stored = await page.evaluate(() => localStorage.getItem("mode-watcher-mode"));
    expect(["dark", "light", "system"]).toContain(stored);
  });
});

test.describe("启动屏：阅读页不重播，SPA 保留", () => {
  for (const route of [
    "/",
    "/events",
    "/articles",
    "/pages/article/events/01970.github-daily-2026-12-12",
    "/pages/archive",
    "/index.html",
  ]) {
    test(`阅读路由首绘不显示启动屏：${route}`, async ({ page }) => {
      await installBootProbe(page);
      const response = await page.goto(route, { waitUntil: "networkidle" });
      expect(response?.status(), `${route} 不可访问`).toBe(200);
      await expectReaderBootHidden(page, route);
    });
  }

  test("阅读跳转不重播：首页 → /events", async ({ page }) => {
    await installBootProbe(page);
    // 新首页在允许动效时由 3D 房间接管并隐藏站点头；本用例只验收 SSG 跳转
    // 不重播启动屏，用 reduced motion 保持静态语义首页，避免 canvas 改变点击目标。
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/", { waitUntil: "networkidle" });
    await expectReaderBootHidden(page, "首页");

    await page.locator("header .site-nav a[href='/events']").click();
    await page.waitForLoadState("networkidle");
    await expectReaderBootHidden(page, "首页 → /events");
  });

  test("阅读跳转不重播：/events → 详情", async ({ page }) => {
    await installBootProbe(page);
    await page.goto("/events", { waitUntil: "networkidle" });
    await expectReaderBootHidden(page, "/events");

    await page.locator(".index-list a[href^='/pages/article/events/']").first().click();
    await page.waitForLoadState("networkidle");
    await expectReaderBootHidden(page, "/events → 详情");
  });

  test("阅读跳转不重播：详情 → /articles", async ({ page }) => {
    await installBootProbe(page);
    await page.goto("/pages/article/events/01970.github-daily-2026-12-12", {
      waitUntil: "networkidle",
    });
    await expectReaderBootHidden(page, "事件详情");

    await page.locator("header .site-nav a[href='/articles']").click();
    await page.waitForLoadState("networkidle");
    await expectReaderBootHidden(page, "详情 → /articles");
  });

  test("工具站 /app 保留 gaubee-spa-boot 标记且无崩溃", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await installBootProbe(page);
    await page.goto("/app", { waitUntil: "networkidle" });
    await expectSpaBootFlags(page, "/app");
    await expect(page.locator("html")).toHaveClass(/gaubee-spa-boot/);
    await expect(page.locator(".app-layout")).toBeVisible();
    expect(errors, `页面崩溃：${errors.join("；")}`).toEqual([]);
  });

  test("工具站 /app 启动流程结束后工具壳可用", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto("/app", { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveClass(/gaubee-spa-boot/);
    await expect(page.locator(".app-layout")).toBeVisible();
    await expect.poll(() => page.locator("#gaubee-boot").count(), { timeout: 8000 }).toBe(0);
    expect(errors, `页面崩溃：${errors.join("；")}`).toEqual([]);
  });
});

test.describe("链接图标：可访问名保持纯文字", () => {
  test("首页：全部文章与阅读全文保留 href 与纯文字名", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });

    const shelfMore = page.locator(".stream-sidebar .shelf-more");
    await expect(shelfMore).toBeVisible();
    await expect(shelfMore).toHaveAttribute("href", "/articles");
    await expect(shelfMore).toHaveAccessibleName("全部文章");

    const readMore = page.locator(".stream-feed .event-entry .event-open").first();
    await expect(readMore).toBeVisible();
    expect(await readMore.getAttribute("href")).toMatch(/^\/pages\/article\/events\//);
    await expect(readMore).toHaveAccessibleName("阅读全文");
  });

  test("/events：返回头版与阅读全文保留 href 与纯文字名", async ({ page }) => {
    await page.goto("/events", { waitUntil: "networkidle" });

    const back = page.locator(".index-back");
    await expect(back).toBeVisible();
    await expect(back).toHaveAttribute("href", "/");
    await expect(back).toHaveAccessibleName("返回头版");

    const readMore = page.locator(".index-list .event-entry .event-open").first();
    await expect(readMore).toBeVisible();
    expect(await readMore.getAttribute("href")).toMatch(/^\/pages\/article\/events\//);
    await expect(readMore).toHaveAccessibleName("阅读全文");
  });

  test("/events/page/2：上一页/下一页保留 href 与纯文字名", async ({ page }) => {
    await page.goto("/events/page/2", { waitUntil: "networkidle" });

    const prev = page.locator(".pagination-prev");
    await expect(prev).toBeVisible();
    await expect(prev).toHaveAttribute("href", "/events");
    await expect(prev).toHaveAccessibleName("上一页");

    const next = page.locator(".pagination-next");
    await expect(next).toBeVisible();
    await expect(next).toHaveAttribute("href", "/events/page/3");
    await expect(next).toHaveAccessibleName("下一页");
  });

  test("/pages：返回头版与下一页保留 href 与纯文字名", async ({ page }) => {
    await page.goto("/pages", { waitUntil: "networkidle" });

    const back = page.getByRole("link", { name: "返回头版" });
    await expect(back).toHaveCount(1);
    await expect(back).toHaveAttribute("href", "/");
    await expect(back).toBeVisible();

    const next = page.locator(".pager a").filter({ hasText: "下一页" });
    await expect(next).toHaveCount(1);
    await expect(next).toHaveAttribute("href", "/pages/page/2");
    await expect(next).toBeVisible();
    await expect(next).toHaveAccessibleName("下一页");
  });

  test("文章详情：同系列方位标签为纯文字，卡片 href 保真", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform", {
      waitUntil: "networkidle",
    });

    const labels = await page.locator(".post-nav-label").allTextContents();
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      const text = label.trim();
      expect(text.length).toBeGreaterThan(0);
      expect(text, `方位标签仍含箭头：${text}`).not.toMatch(/[←→]/);
    }

    const cards = page.locator(".post-nav a.post-nav-card");
    expect(await cards.count()).toBeGreaterThan(0);
    for (const card of await cards.all()) {
      await expect(card).toBeVisible();
      expect(await card.getAttribute("href")).toMatch(/^\/pages\/article\//);
    }
  });

  test("/pages/search：返回头版链接保留 href 与纯文字名", async ({ page }) => {
    await page.goto("/pages/search", { waitUntil: "networkidle" });

    const back = page.locator(".search-kicker > a");
    await expect(back).toBeVisible();
    await expect(back).toHaveAttribute("href", "/");
    await expect(back).toHaveAccessibleName("返回头版");
  });
});

test.describe("文章详情页（沉浸阅读）", () => {
  const ARTICLE = "/pages/article/articles/0060.ai-lifeform";

  test("轻题头：面包屑 / 大标题 / byline / 标签与 raw 入口齐全", async ({ page }) => {
    await page.goto(ARTICLE, { waitUntil: "networkidle" });

    const eyebrow = page.locator(".article-eyebrow");
    await expect(eyebrow).toHaveCount(1);
    await expect(eyebrow.locator('a[href="/"]')).toHaveText("首页");
    await expect(eyebrow.locator('a[href="/articles"]')).toHaveText("文章");

    await expect(page.locator(".article-head h1")).toContainText("AI 生命体");

    const byline = page.locator(".article-byline");
    await expect(byline).toContainText("Gaubee");
    await expect(byline).toContainText("分钟");
    const text = await byline.innerText();
    const chars = Number(text.match(/([\d,]+) 字/)?.[1]?.replace(/,/g, ""));
    expect(chars, "byline 未显示字数").toBeGreaterThan(100);
    expect(text).toMatch(/约 \d+ 分钟/);

    const footline = page.locator(".article-footline");
    await expect(footline.locator(".article-tags .tag-chip").first()).toBeVisible();
    await expect(footline.locator('a[href="/pages/raw/articles/0060.ai-lifeform.md"]')).toHaveCount(
      1,
    );
  });

  test("作者自带序号时不生成章节编号（避免双编号）", async ({ page }) => {
    // 0060 全篇 h3 自带「1.」…「6.」，且首块是「摘要」元块
    await page.goto(ARTICLE, { waitUntil: "networkidle" });
    const state = await page.evaluate(() => {
      const aside = document.querySelector(".article-aside");
      const leads = [...document.querySelectorAll(".read-body [data-sec]")];
      return {
        tocNums: [...(aside?.querySelectorAll(".toc-num") ?? [])].map((el) =>
          el.textContent.trim(),
        ),
        leadNums: leads.map((el) => el.getAttribute("data-sec-num") ?? ""),
        secBefore: leads.map((el) => getComputedStyle(el, "::before").content),
      };
    });
    // 目录里不应出现任何 SEC 数字（作者已自编号）
    expect(state.tocNums.filter((num) => num !== "")).toEqual([]);
    // 正文也不应出现 SEC. 前缀
    expect(state.secBefore.filter((c) => c.includes("SEC."))).toEqual([]);
    // 「摘要」块不能是 SEC.01（这里连编号都不该有）
    expect(state.leadNums.every((num) => num === "")).toBe(true);
  });

  test("无自编号文章：目录与正文小节共用同一套 01/02 编号", async ({ page }) => {
    // 0017 有 11 个 h2，全部无自带序号
    await page.goto("/pages/article/articles/0017.The-Study-of-Folklore", {
      waitUntil: "networkidle",
    });
    const nums = (await page.locator(".article-aside .toc-num").allTextContents()).map((n) =>
      n.trim(),
    );
    expect(nums.length).toBeGreaterThanOrEqual(4);
    expect(nums[0]).toBe("01");
    expect(nums.every((num) => !num.startsWith("00"))).toBe(true);

    const bodyNums = await page.evaluate(() =>
      [...document.querySelectorAll('.read-body [data-sec="lead"]')].map((el) =>
        el.getAttribute("data-sec-num"),
      ),
    );
    expect(bodyNums.length).toBeGreaterThanOrEqual(4);
    // 正文小节编号必须与目录编号一致（同一份计划）
    expect(bodyNums).toEqual(nums.slice(0, bodyNums.length));
  });

  test("h2+h3 混排：目录编号 01 / 01.1 / 02", async ({ page }) => {
    await page.goto(
      "/pages/article/articles/0038.Encapsulate-the-idea-of-time-in-asynchronous-programming",
      {
        waitUntil: "networkidle",
      },
    );
    const nums = (await page.locator(".article-aside .toc-num").allTextContents()).map((n) =>
      n.trim(),
    );
    expect(nums.length).toBeGreaterThan(2);
    expect(nums[0]).toBe("01");
    // 存在子编号形态（h3 → 01.x）
    expect(nums.some((n) => n.includes("."))).toBe(true);
    expect(nums.every((n) => !n.startsWith("00"))).toBe(true);
  });

  test("首字下沉标记保留，但沉浸版已视觉复位为行内", async ({ page }) => {
    // 0055 首段是普通正文段，render.ts 仍会输出 dropcap 标记
    await page.goto("/pages/article/articles/0055.css-view-transitions-2", {
      waitUntil: "networkidle",
    });
    await expect(page.locator(".read-body .dropcap")).toHaveCount(1);

    const metrics = await page.evaluate(() => {
      const drop = document.querySelector<HTMLElement>(".read-body .dropcap");
      const paragraph = drop?.closest("p");
      return {
        float: drop ? getComputedStyle(drop).float : "",
        dropH: drop ? drop.getBoundingClientRect().height : 0,
        lineHeight: paragraph ? parseFloat(getComputedStyle(paragraph).lineHeight) : 0,
      };
    });

    // 不再做报纸式三行下沉；标记保留只为内容管道兼容。
    expect(metrics.float).toBe("none");
    expect(metrics.dropH).toBeGreaterThan(0);
    expect(metrics.dropH).toBeLessThan(metrics.lineHeight * 1.8);
  });

  test("章节编号由 data-sec-num 属性驱动（与目录同源）", async ({ page }) => {
    // 0017：11 个 h2，全部无自带序号
    await page.goto("/pages/article/articles/0017.The-Study-of-Folklore", {
      waitUntil: "networkidle",
    });
    const state = await page.evaluate(() => {
      const leads = [...document.querySelectorAll<HTMLElement>('.read-body [data-sec="lead"]')];
      return {
        nums: leads.map((el) => el.getAttribute("data-sec-num")),
        beforeContents: leads.map((el) => getComputedStyle(el, "::before").content),
      };
    });
    expect(state.nums.length).toBeGreaterThanOrEqual(4);
    expect(state.nums[0]).toBe("01");
    // 沉浸版只在 ::before 输出数字，不再出现 SEC. / SECTION。
    expect(state.beforeContents[0]).toContain("01");
    expect(state.beforeContents[0]).not.toContain("SEC");
  });

  test("侧栏：目录 + 主题标签（sticky，不重复统计/前后篇）", async ({ page }) => {
    await page.goto(ARTICLE, { waitUntil: "networkidle" });
    const aside = page.locator(".article-aside");
    await expect(aside).toHaveCount(1);
    await expect(aside.locator(".toc-title")).toHaveText("目录");
    await expect(aside.locator("nav.toc")).toHaveAttribute("aria-label", "本文目录");
    expect(await aside.locator(".toc-num").count()).toBeGreaterThan(0);

    await expect(aside.locator(".aside-title")).toHaveText("主题");
    await expect(aside.locator(".aside-tag-list a").first()).toBeVisible();

    // 统计与前后篇已移至题头/尾注，侧栏不再重复。
    await expect(aside).not.toContainText("本文信息");
    await expect(aside).not.toContainText("更新于");

    const position = await aside.evaluate((el) => getComputedStyle(el).position);
    expect(position).toBe("sticky");
  });

  test("页脚：同系列更早/更新 + 延伸阅读双栏", async ({ page }) => {
    await page.goto(ARTICLE, { waitUntil: "networkidle" });
    const end = page.locator(".article-end");
    await expect(end.locator(".post-nav-kicker")).toContainText("同系列");
    expect(await end.locator(".post-nav a").count()).toBeGreaterThan(0);
    await expect(end.locator(".related h2")).toHaveText("延伸阅读");
    // 延伸阅读双栏（桌面）
    const columns = await end.locator(".related ul").evaluate((el) => {
      return getComputedStyle(el).gridTemplateColumns.split(" ").length;
    });
    expect(columns).toBe(2);
  });

  test("侧栏目录随滚动高亮（aria-current）", async ({ page }) => {
    await page.goto("/pages/article/articles/0055.css-view-transitions-2", {
      waitUntil: "networkidle",
    });
    await page.waitForTimeout(400);

    // 初始就有当前项（不等滚动也该指向第一节）
    const before = page.locator(".article-aside .toc a[aria-current='true']");
    await expect(before).toHaveCount(1);

    // 滚到第 3 个 SEC 后，当前项应随之变化
    const first = await before.first().getAttribute("href");
    await page.evaluate(() => {
      // 0055 的小节标题自带「一、二、」，标记为 data-sec="plain"，故用 [data-sec]
      const leads = document.querySelectorAll(".read-body [data-sec]");
      const target = leads[2];
      if (target) window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY - 60);
    });
    // reading.js 用 rAF 合并滚动事件，等下一帧 + 一点余量
    await page.waitForTimeout(900);
    const after = page.locator(".article-aside .toc a[aria-current='true']");
    await expect(after).toHaveCount(1);
    await expect
      .poll(async () => after.first().getAttribute("href"), { timeout: 3000 })
      .not.toBe(first);
  });

  test("中文目录真实点击：hash 解码为「提交」并定位到标题", async ({ page }) => {
    // 01970（GitHub 日报 2026-12-12）的第二节标题就是中文「提交」。
    await page.goto("/pages/article/events/01970.github-daily-2026-12-12", {
      waitUntil: "networkidle",
    });

    const tocLink = page.locator(".article-aside .toc a").filter({ hasText: "提交" });
    await expect(tocLink, "目录缺少「提交」锚点").toHaveCount(1);
    const href = await tocLink.getAttribute("href");
    expect(decodeURIComponent(href!.slice(1)), "目录 href 不是中文「提交」").toBe("提交");

    await tocLink.click();

    await expect
      .poll(() => page.evaluate(() => decodeURIComponent(new URL(location.href).hash.slice(1))), {
        timeout: 3000,
      })
      .toBe("提交");
    await expect
      .poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 })
      .toBeGreaterThan(300);
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const id = decodeURIComponent(new URL(location.href).hash.slice(1));
            const target = document.getElementById(id);
            return target ? target.getBoundingClientRect().top : Number.POSITIVE_INFINITY;
          }),
        { timeout: 5000 },
      )
      .toBeLessThanOrEqual(150);
  });

  test("阅读进度条存在、随滚动推进、且限制在文章容器内", async ({ page }) => {
    await page.goto(ARTICLE, { waitUntil: "networkidle" });
    const bar = page.locator("[data-read-progress]");
    await expect(bar).toHaveCount(1);
    // 不再横贯视口：sticky 挂在文章容器内。
    await expect(bar).toHaveCSS("position", "sticky");

    const initial = await bar.evaluate((el) => getComputedStyle(el).transform);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.6));
    await page.waitForTimeout(400);
    const scrolled = await bar.evaluate((el) => getComputedStyle(el).transform);
    expect(scrolled, "滚动后进度条没有推进").not.toBe(initial);
    expect(scrolled).not.toBe("none");

    // 宽度不超出文章容器（sticky + 100% ⇒ 等于 article 内容宽度）
    const widths = await page.evaluate(() => {
      const progress = document.querySelector("[data-read-progress]")!.getBoundingClientRect();
      const article = document.querySelector("[data-article-page]")!.getBoundingClientRect();
      return {
        progress: progress.left,
        progressRight: progress.right,
        articleLeft: article.left,
        articleRight: article.right,
        articleWidth: article.width,
        viewport: window.innerWidth,
      };
    });
    expect(widths.progress).toBeGreaterThanOrEqual(widths.articleLeft - 1);
    expect(widths.progressRight).toBeLessThanOrEqual(widths.articleRight + 1);
    expect(widths.progressRight, "进度条宽度为 0").toBeGreaterThan(widths.progress);
    expect(widths.articleWidth, "文章容器不应铺满视口").toBeLessThan(widths.viewport);
  });
});

test.describe("文章详情页移动端（390px）", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("17px/1.8、目录折叠、无横向溢出、目录热区 44px", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform", { waitUntil: "networkidle" });
    const metrics = await page.evaluate(() => {
      const body = document.querySelector<HTMLElement>(".read-body");
      const bodyStyle = body ? getComputedStyle(body) : null;
      const aside = document.querySelector<HTMLElement>(".article-aside");
      const details = document.querySelector<HTMLElement>(".toc-collapsed");
      const summary = document.querySelector<HTMLElement>(".toc-collapsed > summary");
      return {
        fontSize: bodyStyle?.fontSize ?? "",
        lineHeight: bodyStyle?.lineHeight ?? "",
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        asideDisplay: aside ? getComputedStyle(aside).display : "",
        detailsDisplay: details ? getComputedStyle(details).display : "",
        summaryHeight: summary?.getBoundingClientRect().height ?? 0,
      };
    });

    expect(metrics.fontSize).toBe("17px");
    expect(parseFloat(metrics.lineHeight)).toBeCloseTo(17 * 1.8, 0);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
    expect(metrics.asideDisplay).toBe("none");
    expect(metrics.detailsDisplay).not.toBe("none");
    expect(metrics.summaryHeight, "折叠目录 summary 热区").toBeGreaterThanOrEqual(43.5);

    // 展开后每节目录链接也是 44px 热区
    await page.locator(".toc-collapsed > summary").click();
    await expect(page.locator(".toc-collapsed")).toHaveAttribute("open", "");
    await expect(page.locator(".toc-collapsed a").first()).toBeVisible();
    const tocLinkHeights = await page
      .locator(".toc-collapsed a")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
    expect(tocLinkHeights.length).toBeGreaterThan(0);
    for (const height of tocLinkHeights) {
      expect(height).toBeGreaterThanOrEqual(43.5);
    }
  });

  test("移动端可点链接热区 ≥44px（目录 / 标签 / 上下篇 / 延伸阅读 / raw）", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform", { waitUntil: "networkidle" });
    // 折叠目录默认关闭：先展开，才能量到目录链接的真实热区。
    await page.locator(".toc-collapsed > summary").click();
    await expect(page.locator(".toc-collapsed")).toHaveAttribute("open", "");
    await expect(page.locator(".toc-collapsed a").first()).toBeVisible();
    const heights = await page.evaluate(() => {
      const groups: Record<string, string> = {
        折叠目录: ".toc-collapsed a",
        上下篇: ".post-nav a",
        延伸阅读: ".related a",
        原始Markdown: ".article-raw",
      };
      const out: Array<{ group: string; min: number }> = [];
      for (const [group, selector] of Object.entries(groups)) {
        const boxes = [...document.querySelectorAll(selector)].map(
          (el) => el.getBoundingClientRect().height,
        );
        if (boxes.length) out.push({ group, min: Math.min(...boxes) });
      }
      return out;
    });
    expect(heights.length).toBeGreaterThanOrEqual(4);
    for (const { group, min } of heights) {
      expect(min, `${group} 热区只有 ${min}px`).toBeGreaterThanOrEqual(43.5);
    }

    // 题头标签用伪元素外扩热区：视觉 chip 保持小，::after 承担 44px 点击层。
    const tag = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(".article-tags .tag-chip");
      if (!el) return null;
      const after = getComputedStyle(el, "::after");
      return {
        chipH: el.getBoundingClientRect().height,
        hitMinHeight: Number.parseFloat(after.minHeight),
        hitTop: after.top,
        hitBottom: after.bottom,
      };
    });
    expect(tag).not.toBeNull();
    expect(tag!.chipH).toBeLessThan(30);
    expect(tag!.hitMinHeight).toBeGreaterThanOrEqual(43.5);
    // 热区是上下外扩，不是把可见 chip 撑高。
    expect(tag!.hitTop.startsWith("-")).toBe(true);
    expect(tag!.hitBottom.startsWith("-")).toBe(true);
  });

  test("窄屏表格不压窄：32rem 下限 + 容器横滚 + 页面不溢出", async ({ page }) => {
    await page.goto("/pages/article/articles/0063.css-only-lqip-paper-dual-a9", {
      waitUntil: "networkidle",
    });
    const table = await page.evaluate(() => {
      const el = document.querySelector(".read-body table");
      if (!el) throw new Error("正文缺少 table");
      const scroll = el.closest(".read-scroll");
      if (!scroll) throw new Error("表格未包 .read-scroll");
      return {
        minWidth: getComputedStyle(el).minWidth,
        tableWidth: Math.round(el.getBoundingClientRect().width),
        scrollViewport: Math.round(scroll.clientWidth),
        scrollable: scroll.scrollWidth > scroll.clientWidth,
        pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });

    // 必须是 max() 下限（min() 会被 100% 吃掉，表格仍被压窄）。
    // 注意：构建期 CSS 会把 32rem 编译成 512px，故按 px 值断言（等价表示）。
    expect(table.minWidth).toContain("max(");
    expect(table.minWidth).toContain("512px");
    // 表格宽度大于容器可视宽 ⇒ 需要横滚；而不是被压到容器宽
    expect(table.tableWidth).toBeGreaterThan(table.scrollViewport);
    expect(table.scrollable, "表格没有产生横向滚动").toBe(true);
    // 横滚发生在容器内，页面本身不得横向溢出
    expect(table.pageOverflow, "页面出现横向溢出").toBe(false);
  });

  test("窄屏 h1 不被压成孤字（keep-all 不在窄屏启用）", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform", { waitUntil: "networkidle" });
    const metrics = await page.evaluate(() => {
      const h1 = document.querySelector<HTMLElement>(".article-head h1")!;
      const style = getComputedStyle(h1);
      // 逐字取行号，统计每行字数（判断是否有孤字行）
      const range = document.createRange();
      const node = h1.firstChild!;
      const rows = new Map<number, number>();
      for (let i = 0; i < (h1.textContent ?? "").length; i += 1) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const key = Math.round(range.getBoundingClientRect().top);
        rows.set(key, (rows.get(key) ?? 0) + 1);
      }
      return {
        wordBreak: style.wordBreak,
        lines: rows.size,
        charsPerLine: [...rows.values()],
      };
    });

    // 窄屏放开 CJK 断行（keep-all 会把末行压成一两个字）。
    // 标题自然放进一行也有效；重点是断行时末行不可成为孤字。
    expect(metrics.wordBreak).toBe("normal");
    expect(metrics.lines).toBeGreaterThanOrEqual(1);
    // 每行至少 3 个字：杜绝「…设计初 / 稿」这类孤字行
    for (const chars of metrics.charsPerLine) {
      expect(chars, `某行只有 ${chars} 个字（孤字）`).toBeGreaterThanOrEqual(3);
    }
  });
});

test.describe("SSG no-JS 友好（禁用 JS）", () => {
  test.use({ javaScriptEnabled: false });

  test("禁用 JS 后首页仍有事件流、day 分组与文章入口", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator(".stream-home")).toHaveCount(1);
    expect(await page.locator(".stream-feed .event-entry").count()).toBeGreaterThan(0);
    expect(await page.locator(".day-group[data-date]").count()).toBeGreaterThan(0);
    // 同一 sidebar 里有两个 article-shelf：最新文章与事件月刊必须分别可用。
    expect(
      await page
        .locator(".stream-sidebar .article-shelf:not(.monthly-issues) .shelf-entry")
        .count(),
      "最新文章静态书架为空",
    ).toBeGreaterThan(0);
    expect(
      await page.locator(".stream-sidebar .article-shelf.monthly-issues .shelf-entry").count(),
      "事件月刊静态书架为空",
    ).toBeGreaterThan(0);
  });

  test("禁用 JS 后事件月刊静态页从首页直达", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");
    const issue = page
      .locator(".stream-sidebar .article-shelf.monthly-issues .shelf-entry a[href]")
      .first();
    const href = await issue.getAttribute("href");
    expect(href, "首页没有月刊入口").toMatch(/^\/events\/month\/\d{4}-(0[1-9]|1[0-2])$/);

    const response = await page.goto(href!);
    expect(response?.status(), `${href} 不可访问`).toBe(200);
    await expect(page.locator(".article-page")).toHaveCount(1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://gaubee.com${href}`,
    );
    expect(
      await page.locator(".read-body > h2[data-event-id]").count(),
      "月刊没有任何成员章节",
    ).toBeGreaterThan(0);
    expect(
      await page.locator('.read-body a[href^="/pages/article/events/"]').count(),
      "月刊章节缺少原文 canonical 链接",
    ).toBeGreaterThan(0);
    expect(await page.locator(".toc a").count(), "月刊目录没有静态锚点").toBeGreaterThan(0);
  });

  test("禁用 JS 后 /events 与 /articles 独立索引仍有列表", async ({ page }) => {
    await page.goto("/events");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator(".index-page")).toHaveCount(1);
    expect(
      await page.locator('.index-list a[href^="/pages/article/events/"]').count(),
      "/events 静态列表为空",
    ).toBeGreaterThan(0);

    await page.goto("/articles");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator(".index-page")).toHaveCount(1);
    expect(
      await page.locator('.index-list a[href^="/pages/article/articles/"]').count(),
      "/articles 静态列表为空",
    ).toBeGreaterThan(0);
  });

  test("禁用 JS 后 /events/source/archive 仍有列表与真实分页", async ({ page }) => {
    await page.goto("/events/source/archive");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator(".index-page")).toHaveCount(1);
    expect(
      await page.locator('.index-list a[href^="/pages/article/events/"]').count(),
      "archive 来源静态列表为空",
    ).toBeGreaterThan(0);

    // 过滤与分页都是真实静态链接，no-JS 仍可继续下一页。
    await expect(page.locator(".pagination-status")).toContainText("第 1 /");
    const next = page.locator(".pagination-next[href]");
    await expect(next).toHaveCount(1);
    expect(await next.getAttribute("href")).toBe("/events/source/archive/page/2");

    await page.goto("/events/source/archive/page/2");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator(".index-page")).toHaveCount(1);
    await expect(page.locator(".pagination-status")).toContainText("第 2 /");
    expect(
      await page.locator('.index-list a[href^="/pages/article/events/"]').count(),
      "archive 来源第 2 页静态列表为空",
    ).toBeGreaterThan(0);
  });

  test("禁用 JS 后文章页仍显示正文与目录", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("AI 生命体");
    const bodyText = await page.locator(".read-body").textContent();
    expect(bodyText?.length).toBeGreaterThan(500);
    // 目录链接是静态 HTML，不需要 JS
    expect(await page.locator(".toc a").count()).toBeGreaterThan(0);
  });

  test("禁用 JS 后 /pages 仍有时间流", async ({ page }) => {
    await page.goto("/pages");
    await page.waitForLoadState("domcontentloaded");
    expect(await page.locator(".feed-item").count()).toBeGreaterThan(5);
  });
});

test.describe("阅读层性能契约（B+C 无 hydration）", () => {
  test("文章页不加载客户端 hydration JS，也不加载 SPA 样式", async ({ page }) => {
    const jsRequests: string[] = [];
    const cssRequests: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (url.includes("/_app/immutable/") && url.endsWith(".js")) jsRequests.push(url);
      if (url.includes("/_app/immutable/") && url.endsWith(".css")) cssRequests.push(url);
    });

    await page.goto("/pages/article/events/01947.x-daily-2026-12-01.html", {
      waitUntil: "networkidle",
    });

    expect(jsRequests).toEqual([]);
    // 阅读页只加载自己的样式：reading 层（含 MiSans @font-face）+
    // 有归档事件时额外一份 x-archive.css。SPA 的 app.css 绝不能出现。
    expect(cssRequests.length).toBeLessThanOrEqual(2);
    const spaAppCss = cssRequests.filter((url) => /\/assets\/app\./.test(url));
    expect(spaAppCss).toEqual([]);

    // 启动屏由 app.html 的阅读站兜底脚本退场
    await expect(page.locator("#gaubee-boot")).toHaveCount(0);
  });

  test("reader island 增强正文媒体", async ({ page }) => {
    await page.goto("/pages/article/events/01947.x-daily-2026-12-01.html", {
      waitUntil: "networkidle",
    });

    const prose = page.locator("[data-reader-media]");
    await expect(prose).toHaveAttribute("data-reader-enhanced", "1");
    await expect(prose).toHaveClass(/pswp-clickable/);
    expect(await prose.locator("video").count()).toBeGreaterThan(0);
  });

  /**
   * 复核 P1-1：microlighter 的语法文件是运行时按语言名动态导入的
   * （`/reader/grammars/<lang>.js`）。构建脚本若没把它们产出到 static/reader，
   * 请求会落到 SPA fallback 的 HTML，模块脚本因 MIME 被拒 → 控制台报错、
   * 代码高亮静默失效。
   */
  test("代码块语法文件可加载：无 404 / 无 MIME 错误，且高亮真的生效", async ({ page }) => {
    const problems: string[] = [];
    const readerRequests: Array<{ url: string; status: number; contentType: string }> = [];

    page.on("response", (response) => {
      const url = response.url();
      if (!url.includes("/reader/")) return;
      readerRequests.push({
        url: url.split("/reader/")[1] ?? url,
        status: response.status(),
        contentType: response.headers()["content-type"] ?? "",
      });
    });
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });

    await page.goto("/pages/article/events/01947.x-daily-2026-12-01.html", {
      waitUntil: "networkidle",
    });
    // 等 island 完成语法加载与高亮（动态 import + tokenizer 需要几个 tick）
    await page.waitForTimeout(2500);

    // 1. 语法文件被真实请求且是 JS（不是 SPA fallback 的 HTML）
    const grammar = readerRequests.find((request) => request.url.includes("grammars/"));
    expect(grammar, "未请求任何 grammar 文件").toBeTruthy();
    expect(grammar!.status).toBe(200);
    expect(grammar!.contentType).toContain("javascript");

    // 2. 没有任何 /reader/* 请求是非 200 或被当成 HTML 返回
    for (const request of readerRequests) {
      expect(request.status, `${request.url} 状态异常`).toBe(200);
      expect(request.contentType, `${request.url} MIME 异常（模块脚本被拒）`).not.toContain(
        "text/html",
      );
    }

    // 3. 控制台没有 MIME / 模块加载错误
    expect(problems.filter((text) => /MIME|module script|Failed to load/i.test(text))).toEqual([]);

    // 4. 着色规则存在（::highlight 生效的必要条件）且 token 范围已注册
    const highlightState = await page.evaluate(() => {
      const registry = CSS.highlights as unknown as {
        keys: () => Iterable<string>;
        get: (name: string) => { size: number } | undefined;
      };
      if (!registry) return null;
      const names = [...registry.keys()];
      const code = document.querySelector("pre > code");
      const tokenCount = code
        ? [...registry.keys()].reduce((sum, name) => sum + (registry.get(name)?.size ?? 0), 0)
        : 0;
      return { names, tokenCount };
    });
    expect(highlightState, "CSS Custom Highlights 不可用").not.toBeNull();
    expect(highlightState!.tokenCount, "没有任何 token 高亮范围").toBeGreaterThan(0);
  });

  /**
   * 复核 P2-4：island 构建出的 reader-island.css（PhotoSwipe 主体样式）
   * 此前全仓无引用，灯箱能打开但完全没样式。
   */
  /**
   * 复核 P2-1：代码块配色必须跟随**站点** `.dark`，而不是 OS color-scheme。
   * 旧实现用 `color-scheme: light dark` + `light-dark()`，站点夜间 + OS 日间时
   * 代码块仍是浅底（实测 rgb(246,248,250)），与纸面打架。
   */
  test("代码块配色跟随站点主题（不跟随 OS color-scheme）", async ({ page }) => {
    // 站点显式日间、OS 显式夜间 —— 这是旧实现会出错的组合
    const context = page.context();
    await context.clearCookies();
    await page.goto("/pages/article/articles/0054.css-view-transitions-1", {
      waitUntil: "networkidle",
    });

    const read = async (siteDark: boolean) => {
      await page.evaluate((dark) => {
        localStorage.setItem("mode-watcher-mode", dark ? "dark" : "light");
        document.documentElement.classList.toggle("dark", dark);
      }, siteDark);
      return page.evaluate(() => {
        const pre = document.querySelector(".read-body pre");
        if (!pre) throw new Error("正文缺少 pre");
        const token = pre.querySelector(".shiki span") ?? pre.querySelector("span");
        return {
          siteDark: document.documentElement.classList.contains("dark"),
          bg: getComputedStyle(pre).backgroundColor,
          varBg: getComputedStyle(pre).getPropertyValue("--syntax-background").trim(),
          tokenBg: token ? getComputedStyle(token).backgroundColor : "(no token)",
        };
      });
    };

    /** 收集代码块内所有 token 的「实际」前景色（去重）。 */
    const tokenColors = () =>
      page.evaluate(() => {
        const spans = [...document.querySelectorAll(".read-body pre span")];
        const colors = new Set<string>();
        for (const span of spans) {
          const text = (span.textContent ?? "").trim();
          if (!text) continue;
          colors.add(getComputedStyle(span).color);
        }
        return [...colors];
      });

    /** "rgb(r, g, b)" → 三个通道值；用平均亮度判断深浅，避免边界相等误判 */
    const luminance = (rgb: string) => {
      const channels = rgb
        .match(/[0-9]+/g)!
        .map(Number)
        .slice(0, 3);
      return channels.reduce((sum, value) => sum + value, 0) / channels.length;
    };

    /** 主题变量是 hex（#f6f8fa），getComputedStyle 返回 rgb() —— 归一后比对。 */
    const hexToRgb = (hex: string) => {
      const parts = hex.replace("#", "");
      const nums =
        parts.length === 3
          ? [...parts].map((c) => parseInt(c + c, 16))
          : [0, 2, 4].map((i) => parseInt(parts.slice(i, i + 2), 16));
      return `rgb(${nums.join(", ")})`;
    };

    const tokens = { light: [] as string[], dark: [] as string[] };
    const light = await read(false);
    tokens.light = await tokenColors();
    expect(light.siteDark).toBe(false);
    // 亮色：阅读层代码纸底 #f4efe6（不是 GitHub 的冷白 #f6f8fa）
    expect(light.bg).toBe("rgb(244, 239, 230)");
    // token 前景必须真的分色（防「有高亮规则但全退回默认色」）
    expect(tokens.light.length, "代码块 token 没有分色").toBeGreaterThanOrEqual(3);
    expect(tokens.light).toContain("rgb(140, 31, 20)");
    expect(tokens.light).not.toContain("rgb(13, 17, 23)");
    expect(luminance(light.bg)).toBeGreaterThanOrEqual(200);
    // 视觉终检 P1-1：token 背景必须透明（否则米色纸上出现白底片）
    expect(/rgba\(0, 0, 0, 0\)|transparent/.test(light.tokenBg), `token bg=${light.tokenBg}`).toBe(
      true,
    );
    // pre 底色必须真的等于主题变量（证明 `[data-syntax-theme]` 选择器方向正确）
    expect(light.varBg.length).toBeGreaterThan(0);
    expect(light.bg).toBe(hexToRgb(light.varBg));

    const dark = await read(true);
    tokens.dark = await tokenColors();
    expect(dark.siteDark).toBe(true);
    // 暗色：暖黑纸 #1b1815（不是 GitHub 的冷蓝 #0d1117）
    expect(dark.bg).toBe("rgb(27, 24, 21)");
    expect(tokens.dark.length, "暗色 token 没有分色").toBeGreaterThanOrEqual(3);
    expect(tokens.dark).toContain("rgb(217, 144, 112)");
    expect(luminance(dark.bg)).toBeLessThan(60);
    expect(dark.bg).not.toBe(light.bg);
    // token 仍然透明（否则整块落到 GitHub 的 #0D1117 冷蓝）
    expect(/rgba\(0, 0, 0, 0\)|transparent/.test(dark.tokenBg), `token bg=${dark.tokenBg}`).toBe(
      true,
    );
    expect(dark.bg).toBe(hexToRgb(dark.varBg));
  });

  test("PhotoSwipe 灯箱样式已引用且灯箱可打开", async ({ page }) => {
    // 0026 有 8 张正文图片（0060 没有图，点不到灯箱）
    await page.goto("/pages/article/articles/0026.PIXI-implements-thick-dotted-line-drawing", {
      waitUntil: "networkidle",
    });
    await page.waitForTimeout(1200);

    // 1. 样式表已声明且真实可下载
    const cssLink = page.locator('link[rel="stylesheet"][href="/reader/reader-island.css"]');
    await expect(cssLink).toHaveCount(1);
    const response = await page.request.get("/reader/reader-island.css");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"] ?? "").toContain("text/css");

    // 2. 样式真的进了 CSSOM（含 PhotoSwipe 根类）
    const hasPswpRule = await page.evaluate(() => {
      for (const sheet of document.styleSheets) {
        if (!sheet.href?.includes("reader-island.css")) continue;
        try {
          return [...sheet.cssRules].some((rule) => rule.cssText.includes(".pswp"));
        } catch {
          return false;
        }
      }
      return false;
    });
    expect(hasPswpRule, "reader-island.css 未生效或缺少 .pswp 规则").toBe(true);

    // 3. 点击图片能打开灯箱且带样式（.pswp 容器出现且可见）
    const img = page.locator("[data-reader-media] img").first();
    await img.scrollIntoViewIfNeeded();
    await img.click();
    await page.waitForTimeout(1200);
    const pswp = page.locator(".pswp");
    await expect(pswp).toHaveCount(1);
    await expect(pswp).toBeVisible();
    const bg = await pswp.evaluate((el) => getComputedStyle(el).getPropertyValue("--pswp-bg"));
    expect(bg.trim().length).toBeGreaterThan(0);
  });

  test("工具站（/app）仍加载 SPA 样式与脚本", async ({ page }) => {
    const jsRequests: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (url.includes("/_app/immutable/") && url.endsWith(".js")) jsRequests.push(url);
    });
    await page.goto("/app", { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    // SPA 需要 hydration script；阅读站不需要
    expect(jsRequests.length).toBeGreaterThan(0);
    // SPA 桌面渲染
    await expect(page.locator(".app-layout")).toHaveCount(1);
  });
});

test.describe("Service Worker 离线加速", () => {
  test("离线后 /pages 仍可访问（SW 缓存）", async ({ page, context }) => {
    // 第一次在线访问：触发 SW 注册 + install 预缓存
    await page.goto("/pages", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: "全部内容" })).toHaveCount(1);

    // 等待 SW 注册并激活
    await page.waitForFunction(
      async () => {
        if (!("serviceWorker" in navigator)) return false;
        const reg = await navigator.serviceWorker.ready;
        return !!reg;
      },
      undefined,
      { timeout: 8000 },
    );

    // 第二次访问：确保响应进入 SW 缓存
    await page.reload({ waitUntil: "networkidle" });

    // 模拟离线，再访问（应命中 SW 缓存）
    await context.setOffline(true);
    try {
      const response = await page.goto("/pages", {
        waitUntil: "domcontentloaded",
      });
      // SW 缓存应返回 200（非离线的 503 兜底）
      expect(response?.status()).toBe(200);
      const hasContent = await page
        .locator("h1, .feed-item")
        .first()
        .isVisible()
        .catch(() => false);
      expect(hasContent).toBe(true);
    } finally {
      await context.setOffline(false);
    }
  });
});

/**
 * Milestone B（2026-12-08）：首开体积与按需搜索。
 *
 * 三条不变量：
 * 1. 首开不为搜索付字节——头版/文章页不请求 `/search-index/*`，也不请求
 *    `/reader/search.js`（那个脚本只由 /pages/search 加载）。
 * 2. 搜索页提交后才发 `POST /api/search`；服务不可用时给出可读文案 + 浏览入口，
 *    而不是空壳。
 * 3. 首开预算：头版 HTML ≤50KB raw、CSS ≤25KB gzip、首屏脚本 ≤5KB；
 *    文章页不加载 app.css（A1 已锁定，这里补「不为搜索付字节」）。
 */
test.describe("Milestone B 首开体积与按需搜索", () => {
  test("头版/文章页不加载任何搜索索引，也不加载搜索脚本", async ({ page }) => {
    const requested: string[] = [];
    page.on("request", (request) => requested.push(request.url()));

    await page.goto("/", { waitUntil: "networkidle" });
    await page.goto("/pages/article/articles/0060.ai-lifeform", { waitUntil: "networkidle" });

    const searchIndexHits = requested.filter((url) => url.includes("/search-index/"));
    expect(searchIndexHits, `首开不应下载搜索索引：${searchIndexHits.join(", ")}`).toEqual([]);

    const searchScriptHits = requested.filter((url) => new URL(url).pathname === "/search.js");
    expect(searchScriptHits, "搜索脚本只由 /pages/search 加载").toEqual([]);
  });

  test("头版 HTML 与阅读样式落在首开预算内", async ({ page }) => {
    // HTML raw ≤ 50KB（任务书预算）
    const html = await page.request.get("/");
    expect(html.status()).toBe(200);
    const htmlBytes = (await html.body()).length;
    expect(htmlBytes, `头版 HTML ${htmlBytes} 字节`).toBeLessThanOrEqual(50 * 1024);

    // 头版只加载一条 reading 样式（不加载 SPA 的 app.css）
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const cssHrefs = await page.evaluate(() =>
      [...document.querySelectorAll('link[rel="stylesheet"]')].map(
        (link) => (link as HTMLLinkElement).getAttribute("href") ?? "",
      ),
    );
    expect(cssHrefs.length, "阅读页只应加载一条 reading 样式").toBe(1);
    const cssUrl = cssHrefs[0];
    expect(cssUrl, "阅读页必须加载 reading 层 CSS").toContain("/_app/immutable/assets/");

    // 阅读 CSS：gzip ≤ 25KB（任务书预算）。preview（vite/sirv）不做传输压缩，
    // 这里按服务器构建期产物的口径在本地 gzip 原始 CSS 再测量（static-server
    // 直接发送 .br/.gz 伴生文件，线上更小）。
    const css = await page.request.get(cssUrl);
    const cssBody = await css.body();
    const gzBytes = gzipSync(cssBody, { level: 9 }).length;
    expect(gzBytes, `阅读 CSS gzip ${gzBytes} / raw ${cssBody.length}`).toBeLessThanOrEqual(
      25 * 1024,
    );

    // 首屏脚本：reading.js gzip ≤ 5KB（搜索/搜索驱动只由搜索页加载，见下一条用例）
    const js = await page.request.get("/reading.js");
    expect(js.status()).toBe(200);
    const jsGz = gzipSync(await js.body(), { level: 9 }).length;
    expect(jsGz, `reading.js gzip ${jsGz}`).toBeLessThanOrEqual(5 * 1024);
  });

  test("搜索页：提交前不发检索请求，提交后走 /api/search 并有可读降级", async ({ page }) => {
    const apiCalls: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/search")) apiCalls.push(request.url());
    });

    await page.goto("/pages/search", { waitUntil: "networkidle" });
    // 进入页面本身不应触发检索（只有 ?q= 才自动检索）
    expect(apiCalls, "空搜索页不应自动发检索请求").toEqual([]);

    // 页面有完整表单与浏览入口（无 JS 也能读）
    await expect(page.locator("[data-search-form]")).toHaveCount(1);
    await expect(page.locator("[data-search-input]")).toHaveCount(1);
    await expect(page.locator(".search-browse .side-list li")).toHaveCount(3);

    // 提交后：脚本调 /api/search（服务端可能不可用 —— 两种结果都必须有可读状态）
    await page.locator("[data-search-input]").fill("浏览器");
    await page.locator("[data-search-submit]").click();

    await page.waitForFunction(
      () => {
        const status = document.querySelector("[data-search-status]");
        if (!status) return false;
        const state = (status as HTMLElement).dataset.searchState;
        return state === "results" || state === "empty" || state === "error";
      },
      undefined,
      { timeout: 8000 },
    );

    expect(apiCalls.length, "提交后必须发出检索请求").toBeGreaterThan(0);
    const state = await page.locator("[data-search-status]").getAttribute("data-search-state");
    // 服务可用 → results/empty；不可用 → error（都必须带可读文案）
    expect(["results", "empty", "error"]).toContain(state);
    const message = (await page.locator("[data-search-message]").textContent()) ?? "";
    expect(message.trim().length, "状态区必须有可读文案").toBeGreaterThan(0);
    // 出错时仍保留浏览入口（降级不掉链子；侧栏「全部内容」一项）
    await expect(page.locator(".search-browse .side-list a[href='/pages']")).toHaveCount(1);
  });

  test("搜索页 URL 带 ?q= 时自动检索（无 JS 提交后再进入也能接住）", async ({ page }) => {
    const apiCalls: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/search")) apiCalls.push(request.url());
    });
    await page.goto("/pages/search?q=%E6%B5%8F%E8%A7%88%E5%99%A8", { waitUntil: "networkidle" });
    await page.waitForFunction(
      () => {
        const status = document.querySelector("[data-search-status]");
        if (!status) return false;
        const state = (status as HTMLElement).dataset.searchState;
        return state === "results" || state === "empty" || state === "error";
      },
      undefined,
      { timeout: 8000 },
    );
    expect(apiCalls.length).toBeGreaterThan(0);
    // 输入框回填了查询串（用户能看到「在搜什么」）
    const value = await page.locator("[data-search-input]").inputValue();
    expect(value).toBe("浏览器");
  });

  test("搜索页：成功响应渲染结果、改写阅读站链接、摘要按纯文本处理", async ({ page }) => {
    // 本地没有 search-server 时用路由拦截锁定客户端渲染契约。
    await page.route("**/api/search", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          results: [
            {
              id: "src/content/articles/0001.demo.md",
              appId: "articles",
              appName: "文章",
              title: "浏览器渲染管线",
              excerpt: "摘要 <b>不应成为标签</b>",
              href: "/article/articles/0001.demo",
              date: Date.UTC(2025, 0, 2),
              score: 1.2,
            },
          ],
          total: 1,
          tookMs: 7,
          engine: "hybrid",
          degraded: false,
        }),
      });
    });

    await page.goto("/pages/search?q=%E6%B5%8F%E8%A7%88%E5%99%A8", { waitUntil: "networkidle" });

    const rows = page.locator(".search-result");
    await expect(rows).toHaveCount(1);
    const link = rows.first().locator("h3 a");
    await expect(link).toHaveText("浏览器渲染管线");
    expect(await link.getAttribute("href"), "索引 /article/ 应改写为 /pages/article/").toBe(
      "/pages/article/articles/0001.demo",
    );

    // excerpt 由 textContent 写入：字面 <b> 不成为元素（防 XSS/排版破坏）
    const excerpt = rows.first().locator(".search-result-excerpt");
    await expect(excerpt).toHaveText("摘要 <b>不应成为标签</b>");
    expect(await excerpt.locator("b").count()).toBe(0);

    await expect(page.locator("[data-search-status]")).toHaveAttribute(
      "data-search-state",
      "results",
    );
    await expect(page.locator("[data-search-message]")).toContainText("共 1 条结果");
  });

  test("P1-2：服务端 2.6s 才降级返回 degraded 时，客户端不能提前 abort", async ({ page }) => {
    // 回归点：客户端超时曾是 2.5s，早于服务端 embedding 3s 降级阈值，
    // degraded 分支永远不可达、冷启动也更容易直接报错。现在客户端 5s。
    await page.route("**/api/search", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2600));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          results: [
            {
              id: "src/content/articles/0001.demo.md",
              appId: "articles",
              appName: "文章",
              title: "降级结果",
              excerpt: "向量超时后回退 FTS",
              href: "/article/articles/0001.demo",
              date: Date.UTC(2025, 0, 2),
              score: 0.4,
            },
          ],
          total: 1,
          tookMs: 2600,
          engine: "fts",
          degraded: true,
        }),
      });
    });

    await page.goto("/pages/search?q=%E9%99%8D%E7%BA%A7", { waitUntil: "networkidle" });
    await page.waitForFunction(
      () => {
        const status = document.querySelector("[data-search-status]");
        return (status as HTMLElement | null)?.dataset.searchState === "results";
      },
      undefined,
      { timeout: 9000 },
    );

    // 必须拿到 results（不是 error）：2.6s 的响应在 5s 超时内
    await expect(page.locator(".search-result")).toHaveCount(1);
    const message = (await page.locator("[data-search-message]").textContent()) ?? "";
    expect(message, "degraded 标记必须透出给用户").toContain("降级");
    expect(message).toContain("共 1 条结果");
  });

  test("P2：非 /article/ 的 href 不被当成站内文章链接（防 javascript://）", async ({ page }) => {
    await page.route("**/api/search", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          results: [
            {
              id: "a",
              appId: "articles",
              appName: "文章",
              title: "恶意 href",
              excerpt: "href 被污染",
              href: "javascript://alert(1)",
              date: Date.UTC(2025, 0, 2),
              score: 1,
            },
            {
              id: "b",
              appId: "articles",
              appName: "文章",
              title: "协议相对外链",
              excerpt: "//evil.example",
              href: "//evil.example/x",
              date: Date.UTC(2025, 0, 1),
              score: 0.9,
            },
          ],
          total: 2,
          tookMs: 3,
          engine: "hybrid",
          degraded: false,
        }),
      });
    });

    await page.goto("/pages/search?q=href", { waitUntil: "networkidle" });
    await expect(page.locator(".search-result")).toHaveCount(2);

    const hrefs = await page
      .locator(".search-result h3 a")
      .evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLAnchorElement).getAttribute("href")),
      );
    for (const href of hrefs) {
      expect(href, `不可信 href 必须回落到浏览入口：${href}`).toBe("/pages");
    }
  });
});

/**
 * Milestone B：图片变体与传输压缩的产物契约。
 *
 * 不依赖真实 CDN/服务器：直接对 preview 产物断言（render.ts 只有在清单命中时
 * 才输出 `<picture>`，所以「有 picture」即证明整条管线跑通）。
 */
test.describe("Milestone B 图片变体与预压缩产物", () => {
  test("带变体的正文图输出 AVIF/WebP srcset 与真实宽高", async ({ page }) => {
    // 0017 有 5 张 3951×3243 的大图 —— 最先被变体管线命中的样本
    await page.goto("/pages/article/articles/0017.The-Study-of-Folklore", {
      waitUntil: "networkidle",
    });
    const pictures = page.locator(".read-body picture");
    expect(await pictures.count()).toBeGreaterThanOrEqual(1);

    const first = pictures.first();
    const avif = first.locator('source[type="image/avif"]');
    const webp = first.locator('source[type="image/webp"]');
    await expect(avif).toHaveCount(1);
    await expect(webp).toHaveCount(1);

    const avifSrcset = await avif.getAttribute("srcset");
    expect(avifSrcset).toContain("360w");
    expect(avifSrcset).toContain("720w");
    const sizes = await avif.getAttribute("sizes");
    expect(sizes?.length).toBeGreaterThan(0);

    // 兜底 img 仍是原图 + 真实宽高（防 CLS）；文档首图 eager（LCP），后续 lazy
    const img = first.locator("img");
    const src = await img.getAttribute("src");
    expect(src).toContain("/assets/article-0017/");
    const width = await img.getAttribute("width");
    expect(Number(width)).toBeGreaterThan(1000);
    expect(await img.getAttribute("loading")).toBe("eager");
    expect(await img.getAttribute("fetchpriority")).toBe("high");
    expect(await img.getAttribute("decoding")).toBe("async");
    if ((await pictures.count()) > 1) {
      const secondLoading = await pictures.nth(1).locator("img").getAttribute("loading");
      expect(secondLoading, "第二张图起 lazy").toBe("lazy");
    }

    // 变体真的可下载（不是 404 的 srcset 候选）
    const avifUrl = avifSrcset!.split(",")[0].trim().split(" ")[0];
    const response = await page.request.get(avifUrl);
    expect(response.status(), `${avifUrl} 应可下载`).toBe(200);
    expect(response.headers()["content-type"] ?? "").toContain("image/avif");
  });

  test("P1-1：小于版心的小图直出原图，渲染宽度不被拉成 640px", async ({ page }) => {
    // 0026 有两张 417×241 / 607×454 的小图（后者曾被生成 360 档）。
    // 修复前它们进 <picture> + sizes="640px"，渲染宽度被拉到 640（放大 53%）。
    await page.goto("/pages/article/articles/0026.PIXI-implements-thick-dotted-line-drawing", {
      waitUntil: "networkidle",
    });

    // 小图不得进 <picture>
    const smallPictureSrc = await page
      .locator(".read-body picture img")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("src") ?? ""));
    expect(smallPictureSrc.length, "0026 的图都窄于版心，不应有 picture").toBe(0);

    // 渲染宽度 = 自然宽度（不放大、不收窄）
    const rows = await page.evaluate(() => {
      const imgs = [...document.querySelectorAll<HTMLImageElement>(".read-body figure img")];
      return imgs.map((img) => ({
        file: (img.getAttribute("src") ?? "").split("/").pop() ?? "",
        natural: img.naturalWidth,
        rendered: Math.round(img.getBoundingClientRect().width * 10) / 10,
      }));
    });
    expect(rows.length).toBeGreaterThan(0);
    const byFile = new Map(rows.map((row) => [row.file, row]));
    const expected = [
      // 修复前：point-to-segment 被渲染成 640，circle-to-line 也被渲染成 640
      { file: "point-to-segment.png", natural: 417 },
      { file: "circle-to-line.png", natural: 607 },
    ];
    for (const item of expected) {
      const row = byFile.get(item.file);
      expect(row, `缺少 ${item.file}`).toBeTruthy();
      expect(row!.natural, `${item.file} 自然宽度`).toBe(item.natural);
      expect(
        row!.rendered,
        `${item.file} 渲染宽度应≈${item.natural}px（不能被 sizes=640 拉大）：实测 ${row!.rendered}`,
      ).toBeGreaterThan(item.natural - 4);
      expect(
        row!.rendered,
        `${item.file} 渲染宽度不应超过自然宽度（不能上采样）：实测 ${row!.rendered}`,
      ).toBeLessThanOrEqual(item.natural + 4);
    }
  });

  test("P1-1：大于版心的大图仍走 <picture>，且渲染宽度被版心收住", async ({ page }) => {
    await page.goto("/pages/article/articles/0017.The-Study-of-Folklore", {
      waitUntil: "networkidle",
    });
    const pictureCount = await page.locator(".read-body picture").count();
    expect(pictureCount, "0017 是 3951×3243 的大图，必须走变体管线").toBeGreaterThanOrEqual(1);
    const rendered = await page
      .locator(".read-body picture img")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
    for (const width of rendered) {
      expect(width, "大图渲染宽度应被版心 640px 收住").toBeLessThanOrEqual(641);
    }
  });

  test("P1（协调者）：源图 ≥640 但只有 360 档时直出原图，不把 360 位图拉大", async ({ page }) => {
    // 三张真实清单形态：671/696/677 宽，变体管线「不放大」只给了 360 档。
    // 修复前它们在 <picture> 里被拉到 640px（360 位图放大 1.78 倍，反而更糊）。
    const cases = [
      {
        path: "/pages/article/articles/0018.Talk-about-single-page-applications-for-SEO",
        file: "img-2.jpg",
        natural: 671,
      },
      {
        path: "/pages/article/articles/0023.npm-install-Custom-argv-parsing",
        file: "package-json-vars.png",
        natural: 696,
      },
      {
        path: "/pages/article/articles/0028.Best-practices-between-single-page-application-routing-system-and-link-jumping-and-page-rendering",
        file: "show-loading.png",
        natural: 677,
      },
    ];
    for (const item of cases) {
      await page.goto(item.path, { waitUntil: "networkidle" });
      const image = page.locator(`.read-body figure img[src$="${item.file}"]`);
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
        .toBe(item.natural);
      const row = await page.evaluate((file) => {
        const img = [...document.querySelectorAll<HTMLImageElement>(".read-body figure img")].find(
          (node) => (node.getAttribute("src") ?? "").endsWith(file),
        );
        if (!img) return null;
        return {
          natural: img.naturalWidth,
          rendered: Math.round(img.getBoundingClientRect().width * 10) / 10,
          inPicture: !!img.closest("picture"),
          // 未滚入视口的 lazy 图片 currentSrc 可为空；src 才是 picture 外原图的实际回退地址。
          loaded: (img.getAttribute("src") || "").split("/").pop() ?? "",
        };
      }, item.file);
      expect(row, `缺少 ${item.file}`).toBeTruthy();
      expect(row!.inPicture, `${item.file} 不得进 picture`).toBe(false);
      expect(row!.loaded, `${item.file} 应直出原图`).toBe(item.file);
      expect(row!.natural, `${item.file} 自然宽度`).toBe(item.natural);
      // 原图 671/696/677 > 版心 640 → 渲染被 max-width 收到 640（这才是正确收窄）
      expect(row!.rendered, `${item.file} 渲染宽度`).toBeLessThanOrEqual(641);
      expect(row!.rendered, `${item.file} 不能退化成更小`).toBeGreaterThan(600);
    }
  });

  test("服务端对 HTML 与索引分片给出协商/长缓存策略", async ({ page }) => {
    const html = await page.request.get("/");
    const htmlCache = html.headers()["cache-control"] ?? "";
    // preview（vite）不实现我们的缓存矩阵，这条只在 static-server 下有意义；
    // 这里锁定「至少不是长缓存」——HTML 绝不能被 immutable/长 max-age 钉住。
    expect(htmlCache).not.toContain("immutable");
    const maxAge = htmlCache.match(/max-age=(\d+)/);
    if (maxAge) {
      expect(Number(maxAge[1]), `HTML max-age=${maxAge[1]} 不应超过 1 小时`).toBeLessThanOrEqual(
        3600,
      );
    }
  });

  test("视觉复核 P1-2：搜索页 390px 触控目标 ≥44px（返回/浏览/结果标题）", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route("**/api/search", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          results: [
            {
              id: "a",
              appId: "articles",
              appName: "文章",
              title: "浏览器渲染管线的三次排队",
              excerpt: "样式、布局、绘制不是三件事。",
              href: "/article/articles/x",
              date: Date.UTC(2025, 0, 2),
              score: 1,
            },
          ],
          total: 1,
          tookMs: 5,
          engine: "hybrid",
          degraded: false,
        }),
      });
    });
    await page.goto("/pages/search?q=x", { waitUntil: "networkidle" });
    await page.waitForFunction(
      () =>
        document.querySelector("[data-search-status]")?.getAttribute("data-search-state") ===
        "results",
      undefined,
      { timeout: 8000 },
    );

    const boxes = await page.evaluate(() => {
      const size = (el: Element) => {
        const rect = el.getBoundingClientRect();
        return { w: Math.round(rect.width), h: Math.round(rect.height) };
      };
      const back = document.querySelector(".search-kicker > a");
      const browse = [...document.querySelectorAll(".search-browse .side-list a")];
      const titles = [...document.querySelectorAll(".search-result h3 a")];
      return {
        back: back ? size(back) : null,
        browse: browse.map((a) => ({ label: a.textContent?.trim().slice(0, 4) ?? "", ...size(a) })),
        titles: titles.map((a) => size(a)),
      };
    });

    expect(boxes.back, "返回头版链接").toBeTruthy();
    expect(boxes.back!.h, `返回头版高 ${boxes.back!.h}`).toBeGreaterThanOrEqual(44);
    expect(boxes.browse.length, "三个浏览入口").toBe(3);
    for (const item of boxes.browse) {
      expect(item.h, `浏览入口「${item.label}」高 ${item.h}`).toBeGreaterThanOrEqual(44);
      expect(item.w, `浏览入口「${item.label}」宽 ${item.w} 应整行可点`).toBeGreaterThan(200);
    }
    expect(boxes.titles.length, "结果标题").toBeGreaterThanOrEqual(1);
    for (const item of boxes.titles) {
      expect(item.h, `结果标题高 ${item.h}`).toBeGreaterThanOrEqual(44);
      expect(item.w, `结果标题宽 ${item.w} 应整行可点`).toBeGreaterThan(200);
    }
  });

  test("视觉复核 P2：搜索页列宽 ≤760px（不铺满 1220px 纸面）", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/pages/search", { waitUntil: "networkidle" });
    const widths = await page.evaluate(() => {
      const pick = (sel: string) => {
        const el = document.querySelector(sel);
        return el ? Math.round(el.getBoundingClientRect().width) : null;
      };
      return {
        form: pick(".search-form"),
        status: pick(".search-status"),
        browse: pick(".search-browse"),
        kicker: pick(".search-kicker"),
      };
    });
    for (const [key, value] of Object.entries(widths)) {
      expect(value, `${key} 宽度`).not.toBeNull();
      expect(value!, `${key} 宽度 ${value} 应 ≤760px`).toBeLessThanOrEqual(760);
      // 也要真的收到位（不是被别的规则覆盖成 0 或原生宽度）
      expect(value!, `${key} 宽度 ${value} 应为 760px 上限`).toBeGreaterThanOrEqual(700);
    }
  });
});
