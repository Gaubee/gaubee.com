/**
 * 归档阅读页 E2E（2026-12-14）。
 *
 * 正交意图：
 * 1. 归档是长滚动阅读页：桌面 `nav.archive-toc` 必须提供年份/月份的真实锚点，
 *    点击后 hash 与滚动位置可用（滚动定位允许 ≤ header + 40px）。
 * 2. 移动端 `details.archive-mobile-toc` 必须可键盘、可触摸展开，且锚点完整。
 * 3. 读某月时目录以 `aria-current="location"` 标记当前月份（JS 可用时）；
 *    禁用 JS 后桌面/移动目录的 href 与目标节点仍完整。
 *
 * 只测公开阅读站 `/pages/archive`，不深入 SPA 旧 app；避免把工具壳行为混入本文件。
 */

import { expect, test, type Page } from "@playwright/test";

const ARCHIVE = "/pages/archive";

type TocEntry = {
  index: number;
  href: string;
  id: string;
  text: string;
};

/** 读取某个目录作用域里的真实 anchor（href^="#"），并解码 fragment。 */
async function readTocEntries(page: Page, scope = "nav.archive-toc"): Promise<TocEntry[]> {
  return page.locator(`${scope} a[href^="#"]`).evaluateAll((nodes) =>
    nodes.map((node, index) => {
      const href = node.getAttribute("href") ?? "";
      let id = href.startsWith("#") ? href.slice(1) : "";
      try {
        id = decodeURIComponent(id);
      } catch {
        /* 非法编码时保留原文 */
      }
      return { index, href, id, text: (node.textContent ?? "").trim() };
    }),
  );
}

async function expectTargets(page: Page, entries: TocEntry[]): Promise<void> {
  for (const entry of entries) {
    expect(entry.id, `目录链接 ${entry.href} 缺少 fragment`).not.toBe("");
    expect(
      await page.evaluate((id) => Boolean(document.getElementById(id)), entry.id),
      `锚点 ${entry.id} 不存在`,
    ).toBe(true);
  }
}

function isYearEntry(entry: TocEntry): boolean {
  return (
    /(?:^|[-_/])(?:19|20)\d{2}(?:$|[-_/])/.test(entry.id) || /\b(?:19|20)\d{2}\b/.test(entry.text)
  );
}

function isMonthEntry(entry: TocEntry): boolean {
  return /(?:^|[-_/])\d{1,2}(?:$|[-_/])/.test(entry.id) || /\d{1,2}\s*月/.test(entry.text);
}

function middleMonth(entries: TocEntry[]): TocEntry {
  const months = entries.filter(isMonthEntry);
  expect(months.length, "归档目录没有月份锚点").toBeGreaterThan(0);
  return months[Math.floor(months.length / 2)];
}

test.describe("归档阅读页：桌面目录", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("nav.archive-toc 同时提供年份/月份真实锚点", async ({ page }) => {
    await page.goto(ARCHIVE, { waitUntil: "networkidle" });

    await expect(page.locator("nav.archive-toc")).toHaveCount(1);
    const entries = await readTocEntries(page);
    expect(entries.length, "归档目录没有锚点链接").toBeGreaterThanOrEqual(2);
    await expectTargets(page, entries);

    expect(entries.filter(isYearEntry).length, "缺少年份锚点").toBeGreaterThan(0);
    expect(entries.filter(isMonthEntry).length, "缺少月份锚点").toBeGreaterThan(0);
  });

  test("点击月份锚点后 hash 与滚动位置正确", async ({ page }) => {
    await page.goto(ARCHIVE, { waitUntil: "networkidle" });

    const toc = page.locator("nav.archive-toc");
    const target = middleMonth(await readTocEntries(page));
    const headerHeight = await page.evaluate(
      () => document.querySelector("header")?.getBoundingClientRect().height ?? 0,
    );

    await toc.locator("a[href^='#']").nth(target.index).click();

    await expect
      .poll(
        () =>
          page.evaluate(() => {
            try {
              return decodeURIComponent(new URL(location.href).hash.slice(1));
            } catch {
              return "";
            }
          }),
        { timeout: 5000 },
      )
      .toBe(target.id);
    await expect
      .poll(
        () =>
          page.evaluate((id) => {
            const element = document.getElementById(id);
            return element ? element.getBoundingClientRect().top : Number.POSITIVE_INFINITY;
          }, target.id),
        { timeout: 5000 },
      )
      .toBeLessThanOrEqual(headerHeight + 40);
    expect(await page.evaluate(() => window.scrollY), "点击月份后页面没有滚动").toBeGreaterThan(0);
  });

  test("读某月时目录以 aria-current=location 标记当前月份", async ({ page }) => {
    await page.goto(ARCHIVE, { waitUntil: "networkidle" });

    const toc = page.locator("nav.archive-toc");
    const target = middleMonth(await readTocEntries(page));
    await toc.locator("a[href^='#']").nth(target.index).click();

    await expect
      .poll(
        () =>
          toc.locator('[aria-current="location"]').evaluateAll((nodes) =>
            nodes.map((node) => {
              const anchor = node.closest("a");
              return anchor?.getAttribute("href") ?? node.getAttribute("href") ?? "";
            }),
          ),
        { timeout: 5000 },
      )
      .toContain(target.href);
  });

  test("滚到归档底部时最后月份与所属年份同时标记 location", async ({ page }) => {
    await page.goto(ARCHIVE, { waitUntil: "networkidle" });

    const toc = page.locator("nav.archive-toc");
    const lastMonth = toc.locator('a[href^="#month-"]').last();
    await expect(lastMonth).toHaveCount(1);
    const refs = await lastMonth.evaluate((node) => {
      const yearLink = node.closest("li.archive-toc-year")?.querySelector('a[href^="#year-"]');
      return {
        month: node.getAttribute("href") ?? "",
        year: yearLink?.getAttribute("href") ?? "",
      };
    });
    expect(refs.month).toMatch(/^#month-/);
    expect(refs.year).toMatch(/^#year-/);

    await lastMonth.click();

    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const scrolling = document.scrollingElement ?? document.documentElement;
            return scrolling.scrollTop + window.innerHeight >= scrolling.scrollHeight - 2;
          }),
        { timeout: 5000 },
      )
      .toBe(true);

    await expect
      .poll(
        async () => {
          const active = await toc
            .locator('a[aria-current="location"]')
            .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href") ?? ""));
          return {
            month: active.filter((href) => href === refs.month).length,
            year: active.filter((href) => href === refs.year).length,
          };
        },
        { timeout: 5000 },
      )
      .toEqual({ month: 1, year: 1 });
  });

  test("月份 hash 直达时目录仍标记 location", async ({ page }) => {
    await page.goto(ARCHIVE, { waitUntil: "networkidle" });

    const target = middleMonth(await readTocEntries(page));
    await page.goto(`${ARCHIVE}${target.href}`, { waitUntil: "networkidle" });

    await expect
      .poll(
        () =>
          page
            .locator("nav.archive-toc")
            .locator('[aria-current="location"]')
            .evaluateAll((nodes) =>
              nodes.map((node) => {
                const anchor = node.closest("a");
                return anchor?.getAttribute("href") ?? node.getAttribute("href") ?? "";
              }),
            ),
        { timeout: 5000 },
      )
      .toContain(target.href);
  });
});

test.describe("归档阅读页：移动目录", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("details.archive-mobile-toc 可键盘展开并保留真实锚点", async ({ page }) => {
    await page.goto(ARCHIVE, { waitUntil: "networkidle" });

    const details = page.locator("details.archive-mobile-toc");
    await expect(details).toHaveCount(1);
    const summary = details.locator("summary");
    await expect(summary).toBeVisible();

    if (await details.evaluate((node) => (node as HTMLDetailsElement).open)) {
      await summary.focus();
      await page.keyboard.press("Enter");
      await expect(details).not.toHaveAttribute("open", "");
    }
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(details).toHaveAttribute("open", "");

    const entries = await readTocEntries(page, "details.archive-mobile-toc");
    expect(entries.length, "移动目录没有锚点链接").toBeGreaterThan(1);
    await expectTargets(page, entries);
    await expect(details.locator("a[href^='#']").first()).toBeVisible();
  });

  test("details.archive-mobile-toc 可触摸展开", async ({ page }) => {
    await page.goto(ARCHIVE, { waitUntil: "networkidle" });

    const details = page.locator("details.archive-mobile-toc");
    await expect(details).toHaveCount(1);
    const summary = details.locator("summary");
    await expect(summary).toBeVisible();

    if (await details.evaluate((node) => (node as HTMLDetailsElement).open)) {
      await summary.tap();
      await expect(details).not.toHaveAttribute("open", "");
    }
    await summary.tap();
    await expect(details).toHaveAttribute("open", "");
    await expect(details.locator("a[href^='#']").first()).toBeVisible();
  });
});

test.describe("归档阅读页：no-JS", () => {
  test.use({ javaScriptEnabled: false });

  test("桌面与移动目录锚点仍完整", async ({ page }) => {
    await page.goto(ARCHIVE, { waitUntil: "domcontentloaded" });

    await expect(page.locator("nav.archive-toc")).toHaveCount(1);
    await expect(page.locator("details.archive-mobile-toc")).toHaveCount(1);

    const desktop = await readTocEntries(page);
    const mobile = await readTocEntries(page, "details.archive-mobile-toc");
    expect(desktop.length, "桌面目录没有锚点链接").toBeGreaterThan(1);
    expect(mobile.length, "移动目录没有锚点链接").toBeGreaterThan(1);
    await expectTargets(page, desktop);
    await expectTargets(page, mobile);

    expect(desktop.filter(isYearEntry).length, "无 JS 时缺少年份锚点").toBeGreaterThan(0);
    expect(desktop.filter(isMonthEntry).length, "无 JS 时缺少月份锚点").toBeGreaterThan(0);
  });
});
