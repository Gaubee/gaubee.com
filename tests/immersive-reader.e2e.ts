/**
 * 沉浸阅读改版 E2E（2026-12-14）。
 *
 * 正交意图：
 * 1. `/` 是事件流首页：首屏先读事件，文章退居独立低位入口。
 * 2. `/events`、`/articles` 是两条互不混入的独立索引，详情仍走 canonical
 *    `/pages/article/<collection>/<stem>`；返回路径不依赖来路 query。
 * 3. source filter 优先产出可分享的静态路径 `/events/source/<source>`；
 *    数据代理未提供 source 数据时该用例显式 skip。
 * 4. 移动端 390px：导航不横向溢出、同屏事件顺序与日期一致、触控目标 ≥44px。
 * 5. 文章详情保持可读量度，标题到正文之间不能出现大段空白。
 * 6. X 归档的原/译切换使用 native radio（视觉隐藏但可 Tab 聚焦），
 *    label 可访问名正确，键盘可切换。
 */

import { expect, test, type Page } from "@playwright/test";

const ORIGIN = "https://gaubee.com";
const EVENT_DETAIL = "/pages/article/events/01492.x-archive-2024-12-19";
const ARTICLE_DETAIL = "/pages/article/articles/0060.ai-lifeform";

function pathnameOf(href: string): string {
  return new URL(href, ORIGIN).pathname;
}

async function readLayout(page: Page) {
  return page.evaluate(() => {
    const nav = document.querySelector("header nav") ?? document.querySelector("nav");
    const links = nav
      ? [...nav.querySelectorAll("a")]
          .map((anchor) => {
            const rect = anchor.getBoundingClientRect();
            return {
              href: anchor.getAttribute("href") ?? "",
              left: rect.left,
              right: rect.right,
              width: rect.width,
              height: rect.height,
            };
          })
          .filter((item) => item.width > 0 && item.height > 0)
      : [];
    return {
      hasNav: Boolean(nav),
      links,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
}

test.describe("/events 与 /articles 独立索引", () => {
  test("两条索引互不混入，列表链接指向 canonical 详情", async ({ page }) => {
    await page.goto("/events", { waitUntil: "networkidle" });
    await expect(page.locator(".index-page")).toHaveCount(1);
    await expect(page.locator(".index-list")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    expect(
      await page.locator(".index-list a[href^='/pages/article/events/']").count(),
    ).toBeGreaterThan(0);
    expect(
      await page.locator(".index-list a[href^='/pages/article/articles/']").count(),
      "/events 混入了文章",
    ).toBe(0);

    await page.goto("/articles", { waitUntil: "networkidle" });
    await expect(page.locator(".index-page")).toHaveCount(1);
    await expect(page.locator(".index-list")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    expect(
      await page.locator(".index-list a[href^='/pages/article/articles/']").count(),
    ).toBeGreaterThan(0);
    expect(
      await page.locator(".index-list a[href^='/pages/article/events/']").count(),
      "/articles 混入了事件",
    ).toBe(0);
  });

  test("索引分页（存在时）使用真实站内 URL", async ({ page }) => {
    for (const path of ["/events", "/articles"]) {
      await page.goto(path, { waitUntil: "networkidle" });
      const pagination = page.locator(".pagination");
      if ((await pagination.count()) === 0) continue;

      const status = (await page.locator(".pagination-status").first().textContent())?.trim() ?? "";
      expect(status.length, `${path} 分页状态为空`).toBeGreaterThan(0);

      for (const selector of [".pagination-prev[href]", ".pagination-next[href]"]) {
        const link = page.locator(selector).first();
        if ((await link.count()) === 0) continue;
        const href = await link.getAttribute("href");
        expect(href, `${path} 分页 href 缺失`).toBeTruthy();
        expect(href!.startsWith("/"), `${path} 分页不是站内 URL：${href}`).toBe(true);
        expect(href, `${path} 分页只给了 hash：${href}`).not.toContain("#");
      }
      const next = page.locator(".pagination-next[href]");
      if ((await next.count()) > 0) {
        expect(await next.first().getAttribute("href"), `${path} 下一页路径`).toBe(
          `${path}/page/2`,
        );
      }
    }
  });

  test("source filter 是真实静态路径 /events/source/<source>（数据代理就绪时）", async ({
    page,
  }) => {
    await page.goto("/events", { waitUntil: "networkidle" });
    await expect(page.locator(".index-filters")).toHaveCount(1);

    const pills = page.locator(".index-filters .source-pill[data-source]");
    const count = await pills.count();
    if (count === 0) {
      test.skip(true, "数据代理尚未提供 source filter；契约就绪后必须补测");
    }

    const sources = await pills.evaluateAll((nodes) =>
      nodes.map((node) => ({
        source: (node.getAttribute("data-source") ?? "").trim(),
        href: node.getAttribute("href") ?? "",
      })),
    );
    expect(sources.length, "source filter 为空").toBeGreaterThan(0);

    for (const item of sources) {
      expect(item.source.length, "source-pill 缺少 data-source").toBeGreaterThan(0);
      expect(item.href, `source「${item.source}」没有真实 href`).toBeTruthy();
      const url = new URL(item.href, ORIGIN);
      // “全部”可以回 /events；具体 source 必须是可分享的静态路径，不能只靠 query。
      expect(
        url.pathname === "/events" || url.pathname.startsWith("/events/source/"),
        `source「${item.source}」URL 不是静态路径：${item.href}`,
      ).toBe(true);
      expect(url.search, `source「${item.source}」仍依赖 query：${item.href}`).toBe("");
    }

    const target =
      sources.find((item) => pathnameOf(item.href) === "/events/source/archive") ??
      sources.find((item) => pathnameOf(item.href).startsWith("/events/source/"));
    expect(target, "没有任何静态 source 路径").toBeTruthy();

    const targetPath = pathnameOf(target!.href);
    const response = await page.goto(targetPath, { waitUntil: "networkidle" });
    expect(response?.status(), `${targetPath} 不可访问`).toBe(200);
    await expect(page.locator(".index-page")).toHaveCount(1);
    expect(
      await page.locator(".index-list a, .index-empty").count(),
      `${targetPath} 既没有结果也没有空态`,
    ).toBeGreaterThan(0);
    expect(new URL(page.url()).pathname, "source filter URL 被动态改写").toBe(targetPath);
    await expect(
      page.locator(
        `.index-filters .source-pill[data-source="${target!.source}"][aria-current="page"]`,
      ),
      "来源过滤未标记当前来源",
    ).toHaveCount(1);
    const kinds = await page
      .locator(".index-list .event-entry[data-kind]")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-kind") ?? ""));
    expect(kinds.length).toBeGreaterThan(0);
    expect(
      kinds.every((kind) => kind === target!.source),
      "过滤结果混入其他来源",
    ).toBe(true);

    // 来源分页同样是可分享的静态路径：/events/source/:source/page/:n。
    const next = page.locator(".pagination-next[href]");
    await expect(next, `${targetPath} 缺少下一页`).toHaveCount(1);
    const nextHref = await next.getAttribute("href");
    expect(nextHref).toBe(`${targetPath}/page/2`);
    await page.goto(nextHref!, { waitUntil: "networkidle" });
    await expect(page.locator(".pagination-status")).toContainText("第 2 /");
    expect(
      await page.locator(".index-list .event-entry[data-kind]").count(),
      `${nextHref} 列表为空`,
    ).toBeGreaterThan(0);
  });

  test("来源筛选页使用 /events/source/github 真实路径，不复用标签页", async ({ page }) => {
    const path = "/events/source/github";
    const response = await page.goto(path, { waitUntil: "networkidle" });
    expect(response?.status(), `${path} 不可访问`).toBe(200);

    const github = page.locator('.index-filters a.source-pill[data-source="github-daily"]');
    await expect(github, "缺少 GitHub 来源筛选").toHaveCount(1);
    await expect(github).toHaveAttribute("href", path);
    await expect(github, "当前来源未标记").toHaveAttribute("aria-current", "page");
    expect(
      await page.locator('.index-filters a[href^="/pages/tags/"]').count(),
      "来源筛选混入标签页",
    ).toBe(0);
    expect(await page.locator('.index-filters a[href="/pages/tags/github"]').count()).toBe(0);
    expect(
      await page.locator('.index-list .event-entry[data-kind="github-daily"]').count(),
      "GitHub 来源列表为空",
    ).toBeGreaterThan(0);
    expect(new URL(page.url()).pathname, "source 路径被改写").toBe(path);
  });
});

test.describe("详情跳转与返回路径", () => {
  // 新首页在允许动效时由 3D 空间房间接管，canvas 会拦截静态事件链接的指针事件。
  // 本组只验收 canonical 跳转契约，用 reduced motion 走产品内建的语义回退路径。
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("从首页/索引进详情：canonical URL 不被来路参数污染", async ({ page }) => {
    const cases = [
      {
        list: "/",
        selector: ".stream-feed .event-entry .event-open",
        label: "首页事件流",
      },
      {
        list: "/events",
        selector: ".index-list a[href^='/pages/article/events/']",
        label: "/events",
      },
      {
        list: "/articles",
        selector: ".index-list a[href^='/pages/article/articles/']",
        label: "/articles",
      },
    ];

    for (const item of cases) {
      await page.goto(item.list, { waitUntil: "networkidle" });
      const link = page.locator(item.selector).first();
      await expect(link, `${item.label} 没有详情入口`).toHaveCount(1);
      const href = await link.getAttribute("href");
      expect(href, `${item.label} 详情 href 缺失`).toBeTruthy();
      expect(href!.startsWith("/pages/article/"), `${item.label} href 非 canonical：${href}`).toBe(
        true,
      );
      expect(new URL(href!, ORIGIN).search, `${item.label} 给详情追加了来路参数`).toBe("");

      await link.click();
      await page.waitForLoadState("domcontentloaded");

      const expectedPath = pathnameOf(href!);
      expect(new URL(page.url()).pathname, `${item.label} 跳转路径`).toBe(expectedPath);

      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(canonical, `${item.label} 详情 canonical 缺失`).toBeTruthy();
      expect(new URL(canonical!).pathname, `${item.label} canonical 路径`).toBe(expectedPath);
      expect(canonical).toBe(`${ORIGIN}${expectedPath}`);
    }
  });

  test("详情的返回链接与 breadcrumb 都指向同 collection 主索引", async ({ page }) => {
    for (const item of [
      { path: EVENT_DETAIL, index: "/events", label: "事件" },
      { path: ARTICLE_DETAIL, index: "/articles", label: "文章" },
    ]) {
      await page.goto(item.path, { waitUntil: "networkidle" });

      // 显式返回上一视图：href 是真实索引，reading.js 只做同源历史增强。
      const back = page.locator("nav.reading-back a[data-reading-back]");
      await expect(back, `${item.label}详情缺少 data-reading-back`).toHaveCount(1);
      await expect(back).toHaveAttribute("href", item.index);

      const breadcrumb = page
        .locator('nav[aria-label="面包屑"], nav[aria-label="Breadcrumb"]')
        .first();
      await expect(breadcrumb, `${item.label}详情缺少 breadcrumb`).toHaveCount(1);
      await expect(
        breadcrumb.locator(`a[href="${item.index}"]`),
        `${item.label}详情 breadcrumb 未回到 ${item.index}`,
      ).toHaveCount(1);
    }
  });

  test("独立索引有回首页的真实链接，旧索引页保留「返回」链接", async ({ page }) => {
    // 新索引的主索引入口在站点品牌（真实 / 链接），详情页则由 breadcrumb 回列表。
    for (const path of ["/events", "/articles"]) {
      await page.goto(path, { waitUntil: "networkidle" });
      await expect(
        page.locator('header a[href="/"]').first(),
        `${path} 缺少回首页的站点入口`,
      ).toHaveCount(1);
    }

    // 旧阅读页仍保留显式的「返回头版」入口（箭头由图标承载，不参与可访问名）。
    for (const path of ["/pages/archive", "/pages/tags", "/pages/search", "/pages/about"]) {
      await page.goto(path, { waitUntil: "networkidle" });
      const homeLinks = page.locator('main a[href="/"]');
      expect(await homeLinks.count(), `${path} 缺少回首页/上一层的真实链接`).toBeGreaterThan(0);
    }
  });
});

test.describe("移动端 390px", () => {
  // 验收的是静态语义布局（导航、事件顺序、触控热区）；关闭空间房间动效，
  // 避免 3D canvas 与 1px 语义裁剪接管首页静态内容。
  test.use({
    viewport: { width: 390, height: 844 },
    contextOptions: { reducedMotion: "reduce" },
  });

  test("首页导航不溢出，同屏事件顺序与日期倒序一致，触控 ≥44px", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });

    const layout = await readLayout(page);
    expect(layout.hasNav, "首页缺少导航").toBe(true);
    expect(layout.links.length, "首页导航没有可测链接").toBeGreaterThan(0);
    await expect(page.locator('nav[aria-label="站内导航"] a[href="/events"]')).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(layout.scrollWidth, "首页横向溢出").toBeLessThanOrEqual(layout.clientWidth + 1);
    for (const link of layout.links) {
      expect(link.left, `导航「${link.href}」越过左边`).toBeGreaterThanOrEqual(-1);
      expect(link.right, `导航「${link.href}」越过右边`).toBeLessThanOrEqual(390 + 1);
      expect(link.height, `导航「${link.href}」触控热区`).toBeGreaterThanOrEqual(43.5);
    }

    const metrics = await page.evaluate(() => {
      const entries = [...document.querySelectorAll<HTMLElement>(".stream-feed .event-entry")].map(
        (element, index) => {
          const rect = element.getBoundingClientRect();
          const group = element.closest<HTMLElement>(".day-group");
          const open = element.querySelector<HTMLElement>(".event-open");
          return {
            index,
            top: rect.top,
            bottom: rect.bottom,
            height: rect.height,
            date: group?.dataset.date ?? "",
            openHeight: open?.getBoundingClientRect().height ?? 0,
          };
        },
      );
      return { entries, viewport: window.innerHeight };
    });

    const visible = metrics.entries.filter(
      (entry) => entry.height > 0 && entry.bottom > 0 && entry.top < metrics.viewport,
    );
    expect(visible.length, "首屏没有可见事件，无法验证同屏顺序").toBeGreaterThanOrEqual(2);

    // 视觉顺序（按 top 排序）必须等于 DOM 顺序；日期必须从新到旧。
    expect(
      [...visible].sort((a, b) => a.top - b.top).map((entry) => entry.index),
      "同屏事件视觉顺序与 DOM 顺序不一致",
    ).toEqual(visible.map((entry) => entry.index));
    const dates = visible.map((entry) => entry.date);
    expect(dates, "同屏事件日期不是倒序").toEqual([...dates].sort().reverse());

    for (const entry of metrics.entries) {
      expect(entry.height, `事件条目高度 ${entry.height}px`).toBeGreaterThanOrEqual(43.5);
      expect(entry.openHeight, `事件打开热区高度 ${entry.openHeight}px`).toBeGreaterThanOrEqual(
        43.5,
      );
    }
  });

  test("/events 与 /articles 无横向溢出；source pill 触控 ≥44px", async ({ page }) => {
    for (const path of ["/events", "/articles"]) {
      await page.goto(path, { waitUntil: "networkidle" });
      const layout = await readLayout(page);
      expect(layout.hasNav, `${path} 缺少导航`).toBe(true);
      expect(layout.links.length, `${path} 导航没有可测链接`).toBeGreaterThan(0);
      expect(layout.scrollWidth, `${path} 横向溢出`).toBeLessThanOrEqual(layout.clientWidth + 1);
      for (const link of layout.links) {
        expect(link.right, `${path} 导航「${link.href}」越过右边`).toBeLessThanOrEqual(390 + 1);
        expect(link.height, `${path} 导航「${link.href}」触控热区`).toBeGreaterThanOrEqual(43.5);
      }
    }

    await page.goto("/events", { waitUntil: "networkidle" });
    const pillHeights = await page
      .locator("a.source-pill, button.source-pill")
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect().height).filter((height) => height > 0),
      );
    for (const height of pillHeights) {
      expect(height, `source pill 触控热区 ${height}px`).toBeGreaterThanOrEqual(43.5);
    }
  });
});

test.describe("文章详情阅读尺度", () => {
  test("1440px：正文保持阅读量度，标题到正文没有大段空白", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(ARTICLE_DETAIL, { waitUntil: "networkidle" });

    const metrics = await page.evaluate(() => {
      const h1 = document.querySelector<HTMLElement>("h1");
      const body = document.querySelector<HTMLElement>(".read-body");
      const first = body?.firstElementChild;
      if (!h1 || !body || !first) return null;
      const heading = h1.getBoundingClientRect();
      const container = body.getBoundingClientRect();
      const firstBlock = first.getBoundingClientRect();
      return {
        bodyWidth: container.width,
        gapToBody: container.top - heading.bottom,
        gapToFirstBlock: firstBlock.top - heading.bottom,
      };
    });

    expect(metrics, "页面缺少 h1 或 .read-body").not.toBeNull();
    expect(metrics!.bodyWidth, `正文宽 ${metrics!.bodyWidth}px 超出阅读量度`).toBeLessThanOrEqual(
      760,
    );
    expect(metrics!.bodyWidth, `正文宽 ${metrics!.bodyWidth}px 过窄`).toBeGreaterThanOrEqual(560);
    expect(metrics!.gapToBody, "标题到正文容器出现负间距").toBeGreaterThanOrEqual(-2);
    expect(
      metrics!.gapToBody,
      `标题到正文容器 ${metrics!.gapToBody}px 空白过大`,
    ).toBeLessThanOrEqual(320);
    expect(
      metrics!.gapToFirstBlock,
      `标题到正文首块 ${metrics!.gapToFirstBlock}px 空白过大`,
    ).toBeLessThanOrEqual(360);
  });

  test("390px：正文不被挤压，标题到正文距离收敛", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ARTICLE_DETAIL, { waitUntil: "networkidle" });

    const metrics = await page.evaluate(() => {
      const h1 = document.querySelector<HTMLElement>("h1");
      const body = document.querySelector<HTMLElement>(".read-body");
      const first = body?.firstElementChild;
      if (!h1 || !body || !first) return null;
      const heading = h1.getBoundingClientRect();
      const container = body.getBoundingClientRect();
      const firstBlock = first.getBoundingClientRect();
      return {
        bodyWidth: container.width,
        gapToFirstBlock: firstBlock.top - heading.bottom,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });

    expect(metrics, "页面缺少 h1 或 .read-body").not.toBeNull();
    expect(metrics!.scrollWidth, "文章页横向溢出").toBeLessThanOrEqual(metrics!.clientWidth + 1);
    expect(
      metrics!.bodyWidth,
      `移动端正文字宽 ${metrics!.bodyWidth}px 过窄`,
    ).toBeGreaterThanOrEqual(300);
    expect(metrics!.bodyWidth, `移动端正文字宽 ${metrics!.bodyWidth}px 溢出`).toBeLessThanOrEqual(
      390 - 16,
    );
    expect(
      metrics!.gapToFirstBlock,
      `移动端标题到正文 ${metrics!.gapToFirstBlock}px 空白过大`,
    ).toBeLessThanOrEqual(280);
  });
});

test.describe("X 原/译切换可访问性", () => {
  test("native radio 可 Tab 聚焦，label 可访问名正确，键盘可切换", async ({ page }) => {
    await page.goto(EVENT_DETAIL, { waitUntil: "networkidle" });

    const item = page.locator(".x-arch-item").first();
    const toggle = item.locator(".x-arch-lang-switch");
    await expect(toggle).toHaveCount(1);

    const role = await toggle.getAttribute("role");
    expect(role, "译/原切换组的 role 不正确").toMatch(/^(group|radiogroup)$/);

    const labels = toggle.locator("label");
    await expect(labels).toHaveCount(2);
    const labelNames = (await labels.allTextContents()).map((text) => text.trim());
    expect(labelNames, "label 可访问名必须是「译 / 原」").toEqual(["译", "原"]);

    const radios = item.locator('.x-arch-lang-input[type="radio"]');
    await expect(radios).toHaveCount(2);
    const inputState = await radios.evaluateAll((nodes) =>
      nodes.map((node) => {
        const style = getComputedStyle(node);
        return {
          display: style.display,
          visibility: style.visibility,
          tabIndex: (node as HTMLInputElement).tabIndex,
        };
      }),
    );
    for (const state of inputState) {
      expect(state.display, "radio 不能 display:none（会退出 Tab 序列）").not.toBe("none");
      expect(state.visibility, "radio 不能 visibility:hidden").not.toBe("hidden");
      expect(state.tabIndex, "radio 必须留在 Tab 序列").toBeGreaterThanOrEqual(0);
    }

    // aria-label 优先；没有 aria-label 时由关联 label 提供可访问名。
    await expect(page.getByRole("radio", { name: /显示译文|^译$/ })).toHaveCount(1);
    await expect(page.getByRole("radio", { name: /显示原文|^原$/ })).toHaveCount(1);

    const trans = item.locator(".x-arch-trans").first();
    const orig = item.locator(".x-arch-orig").first();
    await expect(trans).toBeVisible();
    await expect(orig).toBeHidden();

    // 从页面顶部按 Tab，必须真正到达切换组（不是只靠鼠标点 label）。
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    let reached = false;
    for (let index = 0; index < 60 && !reached; index += 1) {
      await page.keyboard.press("Tab");
      reached = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        return (
          Boolean(active?.closest(".x-arch-lang-switch")) ||
          Boolean(active?.classList.contains("x-arch-lang-input"))
        );
      });
    }
    expect(reached, "键盘 Tab 无法到达 X 译/原切换").toBe(true);

    const focusedIsOrig = await page.evaluate(() =>
      document.activeElement?.classList.contains("x-arch-lang-input-orig"),
    );
    if (focusedIsOrig) {
      await page.keyboard.press("Space");
    } else {
      // 聚焦在「译」时，方向键切到「原」并选中。
      await page.keyboard.press("ArrowRight");
    }
    await expect(orig).toBeVisible();
    await expect(trans).toBeHidden();

    await page.keyboard.press("ArrowLeft");
    await expect(trans).toBeVisible();
    await expect(orig).toBeHidden();
  });
});
