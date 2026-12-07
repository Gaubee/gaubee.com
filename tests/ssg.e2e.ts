import { expect, test } from "@playwright/test";

/**
 * SSG 阅读站（报纸式）E2E 测试。
 *
 * 正交意图：
 * 1. 原始需求（2026-12-08，Milestone A）：根 `/` 是静态报纸头版，
 *    长文不再被 1469 条短评埋没；/pages 保留全部内容时间流。
 * 2. 锁定 SEO 契约：title / description / canonical / OG 完整，
 *    文章 URL（/pages/article/<collection>/<stem>）不变。
 * 3. 锁定 no-JS 友好：禁用 JS 后正文与头版列表仍完整（SSG 直出）。
 * 4. 锁定阅读层性能契约：生产环境不加载 hydration JS / 不加载 SPA 的 app.css。
 */

test.describe("报纸头版（根路径 /）", () => {
  test("头版渲染头条长文 + 短评简报 + 侧栏", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });

    // 版名（视觉隐藏的 h1）与刊名
    await expect(page.getByRole("heading", { level: 1, name: /头版/ })).toHaveCount(1);
    await expect(page.locator(".mast-name")).toContainText("Gaubee");

    // 头条长文：来自 articles 集合
    const lead = page.locator(".lead-story");
    await expect(lead).toHaveCount(1);
    const leadHref = await lead.locator("h2 a").getAttribute("href");
    expect(leadHref).toContain("/pages/article/articles/");

    // 二三条：article 卡片
    expect(await page.locator(".story-card").count()).toBeGreaterThanOrEqual(1);

    // 短评简报：至少 5 条
    expect(await page.locator(".brief-item").count()).toBeGreaterThan(5);

    // 侧栏三个分区（近期文章 / 标签 / 归档）
    await expect(page.locator(".front-side .section-head")).toHaveCount(3);
  });

  test("头版不出现编辑器入口（工具已迁出公共阅读导航）", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator(".mast-sections")).not.toContainText("编辑器");
    await expect(page.locator(".paper-footer")).not.toContainText("在编辑器打开");
  });

  test("头版正文使用 MiSans 自托管字体并署名", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    // 页脚字体署名（MiSans 许可要求）
    await expect(page.locator(".paper-footer")).toContainText("MiSans");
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

  test("互链：文章页有'在编辑器打开'与 raw markdown 链接", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform", { waitUntil: "networkidle" });
    const editorLink = page.locator('a:has-text("在编辑器打开")');
    expect(await editorLink.count()).toBeGreaterThanOrEqual(1);
    const href = await editorLink.first().getAttribute("href");
    expect(href).toContain("/app/github-editor/");
    expect(href).toContain("0060.ai-lifeform");
    expect(await page.locator('a:has-text("查看原始 Markdown")').count()).toBeGreaterThanOrEqual(1);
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

test.describe("SSG no-JS 友好（禁用 JS）", () => {
  test.use({ javaScriptEnabled: false });

  test("禁用 JS 后头版仍有头条与简报", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator(".lead-story h2")).toHaveCount(1);
    expect(await page.locator(".brief-item").count()).toBeGreaterThan(5);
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
