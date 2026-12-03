import { expect, test } from "@playwright/test";

/**
 * SSG 阅读站 E2E 测试。
 * 验证 /pages/* 路由的 SEO、内容渲染、互链。
 * 关键：禁用 JS 后内容仍可见（no-JS 友好）。
 */

test.describe("SSG 阅读站", () => {
  test("首页 feed 渲染文章列表", async ({ page }) => {
    await page.goto("/pages", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "阅读" })).toBeVisible();
    // 应有多篇文章标题（h2）
    const articles = page.locator("article h2 a");
    expect(await articles.count()).toBeGreaterThan(10);
  });

  test("文章详情页含完整正文（SEO）", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform", {
      waitUntil: "networkidle",
    });
    // title 与 h1
    await expect(page).toHaveTitle(/AI 生命体/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("AI 生命体");
    // SEO meta
    const desc = await page.locator('meta[name="description"]').getAttribute("content");
    expect(desc?.length).toBeGreaterThan(50);
    // 正文段落（prose 区域）
    const prose = page.locator(".prose");
    const proseText = await prose.textContent();
    expect(proseText?.length).toBeGreaterThan(500);
  });

  test("互链：SSG 文章页有'在编辑器打开'链接", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform", {
      waitUntil: "networkidle",
    });
    // 文章 header 与页脚各有一个"在编辑器打开"链接，用 first 取 header 的
    const links = page.locator('a:has-text("在编辑器打开")');
    const count = await links.count();
    expect(count).toBeGreaterThanOrEqual(1);
    const href = await links.first().getAttribute("href");
    // 编辑器入口已迁到 /app/github-editor（原 /editor 路径已退役）。
    expect(href).toContain("/app/github-editor/");
    expect(href).toContain("0060.ai-lifeform");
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

  test("标签页列出带该标签的文章", async ({ page }) => {
    await page.goto("/pages/tags/article", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /标签：article/ })).toBeVisible();
    // 应有文章链接
    const links = page.locator('a[href*="/pages/article/"]');
    expect(await links.count()).toBeGreaterThan(0);
  });

  test("归档页按年月分组", async ({ page }) => {
    await page.goto("/pages/archive", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "归档" })).toBeVisible();
    // 应有月份分组标题（h2）
    const months = page.locator("section h2");
    expect(await months.count()).toBeGreaterThan(0);
  });
});

test.describe("SSG no-JS 友好（禁用 JS）", () => {
  test.use({ javaScriptEnabled: false });

  test("禁用 JS 后文章页仍显示正文", async ({ page }) => {
    await page.goto("/pages/article/articles/0060.ai-lifeform");
    await page.waitForLoadState("domcontentloaded");
    // SSG 预渲染的 HTML 应直接包含内容，无需 JS
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toContainText("AI 生命体", { timeout: 5000 });
    const proseText = await page.locator(".prose").textContent();
    expect(proseText?.length).toBeGreaterThan(500);
  });

  test("禁用 JS 后首页仍有文章列表", async ({ page }) => {
    await page.goto("/pages");
    await page.waitForLoadState("domcontentloaded");
    const articles = page.locator("article");
    expect(await articles.count()).toBeGreaterThan(5);
  });
});

test.describe("SSG B+C：无 hydration + reader island", () => {
  test("文章页不加载客户端 hydration JS", async ({ page }) => {
    const hydrationJs: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (url.includes("/_app/immutable/") && url.endsWith(".js")) hydrationJs.push(url);
    });

    await page.goto("/pages/article/events/01947.x-daily-2026-12-01.html", {
      waitUntil: "networkidle",
    });

    expect(hydrationJs).toEqual([]);
    // 启动屏由 app.html 的阅读站兜底脚本退场。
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
});

test.describe("Service Worker 离线加速", () => {
  test("离线后 /pages 仍可访问（SW 缓存）", async ({ page, context }) => {
    // 第一次在线访问：触发 SW 注册 + install 预缓存
    await page.goto("/pages", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "阅读" })).toBeVisible();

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
        .locator("h1, article")
        .first()
        .isVisible()
        .catch(() => false);
      expect(hasContent).toBe(true);
    } finally {
      await context.setOffline(false);
    }
  });
});
