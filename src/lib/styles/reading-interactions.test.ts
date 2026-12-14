import { readFile } from "node:fs/promises";
import { createContext, runInContext } from "node:vm";
import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

/**
 * 阅读站静态交互契约（2026-12-14）。
 *
 * 除源码/预算断言外，用 vm + 最小 DOM 桩真正触发 pageswap/pagereveal/click，
 * 验证：list↔detail 只给唯一标题框命名、辅助链接不命名、article→article
 * 不共享 h1、BFCache/ready/finished 清理、旧 Chromium/reduced-motion 降级。
 */
async function read(path: string): Promise<string> {
  return readFile(path, "utf-8");
}

type BackPolicy = (
  pathname: string,
  hash: string,
  referrer: string,
  historyLength: number,
  href: string,
  origin: string,
  hashChanged: boolean,
) => boolean;

function extractFunction(source: string, name: string): string {
  const match = source.match(new RegExp(`\\n  function ${name}\\([\\s\\S]*?\\n  \\}`));
  if (!match) throw new Error(`${name} 未找到`);
  return match[0];
}

/** 从 reading.js 抽出纯函数，避免为测试引入运行时导出。 */
function loadBackPolicy(source: string): BackPolicy {
  return new Function(`${extractFunction(source, "canRestoreBack")}; return canRestoreBack;`)();
}

function loadFragmentId(source: string): (href: string) => string {
  return new Function(`${extractFunction(source, "fragmentId")}; return fragmentId;`)();
}

type VtPolicy = (userAgent: string, reduce: boolean) => boolean;

function loadVtPolicy(source: string): VtPolicy {
  return new Function(`${extractFunction(source, "off")}; return off;`)();
}

// ---- 最小 DOM 桩 ---------------------------------------------------------
type Listener = (event: Record<string, unknown>) => void;

class FakeTarget {
  readonly handlers = new Map<string, Listener[]>();

  addEventListener(type: string, fn: Listener): void {
    const list = this.handlers.get(type) ?? [];
    list.push(fn);
    this.handlers.set(type, list);
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    const payload = {
      type,
      defaultPrevented: false,
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      ...event,
    };
    for (const fn of [...(this.handlers.get(type) ?? [])]) fn(payload);
  }
}

function classHit(el: FakeElement, name: string): boolean {
  return ` ${el.className} `.includes(` ${name} `);
}

function matches(el: FakeElement, selector: string): boolean {
  if (selector === "a[href]") return el.tagName === "A" && !!el.href;
  if (selector === "[data-reading-title]") return el.getAttribute("data-reading-title") !== null;
  if (selector === "li") return el.tagName === "LI";
  if (selector.startsWith(".")) return classHit(el, selector.slice(1));
  if (/^h[1-6]$/.test(selector)) return el.tagName === selector.toUpperCase();
  return false;
}

class FakeElement extends FakeTarget {
  readonly tagName: string;
  className = "";
  href = "";
  textContent = "";
  target = "";
  parentNode: FakeElement | null = null;
  readonly children: FakeElement[] = [];
  readonly style = { viewTransitionName: "" };
  readonly attrs = new Map<string, string>();

  constructor(tagName: string, className = "", href = "") {
    super();
    this.tagName = tagName.toUpperCase();
    this.className = className;
    this.href = href;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
    if (name === "href") this.href = value;
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  appendChild(child: FakeElement): FakeElement {
    if (child.parentNode) {
      const siblings = child.parentNode.children;
      const index = siblings.indexOf(child);
      if (index >= 0) siblings.splice(index, 1);
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild(child: FakeElement): FakeElement {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  closest(selector: string): FakeElement | null {
    let node: FakeElement | null = this;
    while (node) {
      if (matches(node, selector)) return node;
      node = node.parentNode;
    }
    return null;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (node: FakeElement) => {
      for (const child of node.children) {
        if (matches(child, selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
}

class FakeDocument extends FakeElement {
  readonly head = new FakeElement("head");
  readonly documentElement = new FakeElement("html");
  detailTitle: FakeElement | null = null;
  activeViewTransition: { skipTransition?: () => void } | null = null;

  constructor() {
    super("#document");
  }

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName);
  }

  querySelector(selector: string): FakeElement | null {
    if (selector === ".article-head h1") return this.detailTitle;
    return super.querySelector(selector);
  }

  querySelectorAll(selector: string): FakeElement[] {
    if (selector.startsWith('a[href*="')) {
      return super.querySelectorAll("a[href]");
    }
    return super.querySelectorAll(selector);
  }
}

class FakeWindow extends FakeTarget {
  __readingTransitions = 0;
  reduce: boolean;
  readonly mediaListeners: Array<() => void> = [];
  navigation: { activation?: Record<string, unknown> } | null = null;

  constructor(reduce: boolean) {
    super();
    this.reduce = reduce;
  }

  matchMedia(): {
    readonly matches: boolean;
    addEventListener(type: string, fn: () => void): void;
  } {
    const self = this;
    return {
      get matches() {
        return self.reduce;
      },
      addEventListener(_type: string, fn: () => void) {
        self.mediaListeners.push(fn);
      },
    };
  }

  setReduce(value: boolean): void {
    this.reduce = value;
    for (const fn of this.mediaListeners) fn();
  }
}

interface Harness {
  win: FakeWindow;
  doc: FakeDocument;
  title(href: string, label?: string): FakeElement;
}

function makeHarness(
  path: string,
  options: { reduce?: boolean; userAgent?: string } = {},
): Harness {
  const win = new FakeWindow(options.reduce ?? false);
  const doc = new FakeDocument();
  const url = new URL(path, "https://gaubee.com");
  const context = createContext({
    window: win,
    document: doc,
    location: { href: url.href, origin: url.origin, pathname: url.pathname },
    navigator: { userAgent: options.userAgent ?? "Chrome/159.0.0.0" },
    URL,
    decodeURIComponent,
    Promise,
  });
  runInContext(state.source, context, { filename: "reading-transitions.js" });
  return {
    win,
    doc,
    title(href: string, label = "标题"): FakeElement {
      const a = new FakeElement("a", "", href);
      a.textContent = label;
      a.setAttribute("data-reading-title", "");
      return a;
    },
  };
}

const state: { source: string } = { source: "" };

/** 列表文档：每条含标题 a[data-reading-title] + 「阅读全文」辅助链接。 */
function listDoc(
  harness: Harness,
  entries: { href: string; title?: string; shelf?: boolean }[],
): { li: FakeElement; title: FakeElement; open: FakeElement }[] {
  return entries.map((entry) => {
    const li = new FakeElement("li", entry.shelf ? "shelf-entry" : "event-entry");
    const title = harness.title(entry.href, entry.title ?? "标题");
    const open = new FakeElement("a", "event-open", entry.href);
    open.textContent = "阅读全文";
    li.appendChild(title);
    li.appendChild(open);
    harness.doc.appendChild(li);
    return { li, title, open };
  });
}

function detailDoc(harness: Harness): FakeElement {
  const head = new FakeElement("header", "article-head");
  const h1 = new FakeElement("h1");
  h1.textContent = "文章标题";
  h1.setAttribute("data-reading-title", "");
  head.appendChild(h1);
  harness.doc.appendChild(head);
  harness.doc.detailTitle = h1;
  return h1;
}

function click(harness: Harness, el: FakeElement): void {
  harness.doc.dispatch("click", { target: el });
}

function swap(harness: Harness, activation?: Record<string, unknown>): void {
  harness.win.dispatch("pageswap", {
    viewTransition: { ready: Promise.resolve(), finished: Promise.resolve() },
    activation,
  });
}

function reveal(harness: Harness, activation?: Record<string, unknown>): void {
  harness.win.dispatch("pagereveal", {
    viewTransition: { ready: Promise.resolve(), finished: Promise.resolve() },
    activation,
  });
}

function nav(to: string, from: string): Record<string, unknown> {
  return { entry: { url: to }, from: { url: from } };
}

function namedTitles(doc: FakeDocument): FakeElement[] {
  const names: FakeElement[] = [];
  const walk = (node: FakeElement) => {
    if (node.style.viewTransitionName === "reading-title") names.push(node);
    node.children.forEach(walk);
  };
  walk(doc);
  return names;
}

describe("阅读站静态交互契约", () => {
  it("首开脚本预算：reading.js ≤5KiB、transitions ≤2KiB gzip", async () => {
    const reading = await readFile("static/reading.js");
    const transitions = await readFile("static/reading-transitions.js");
    expect(gzipSync(reading, { level: 9 }).length).toBeLessThanOrEqual(5 * 1024);
    expect(gzipSync(transitions, { level: 9 }).length).toBeLessThanOrEqual(2 * 1024);
  });

  it("reading.js 只做渐进增强：返回窄条件历史、TOC 原生 hash、无 VT 状态", async () => {
    const js = await read("static/reading.js");
    expect(js).toContain("prefers-reduced-motion");
    expect(js).toContain('closest("a[data-reading-back]")');
    expect(js).toContain("window.history.back()");
    expect(js).toContain("hashchange");
    expect((js.match(/var hashChanged/g) ?? []).length).toBe(1);
    expect(js).not.toMatch(/\bscrollTo\s*\(/);
    expect(js).not.toMatch(/\bhistory\.pushState\s*\(/);
    expect(js).not.toMatch(/\bhistory\.replaceState\s*\(/);
    expect(js).not.toMatch(/location\.hash\s*=/);
    // 跨文档 VT 已整体迁移到 head 脚本
    expect(js).not.toContain("pageswap");
    expect(js).not.toContain("pagereveal");
    expect(js).not.toContain("viewTransitionName");
  });

  it("返回策略只在安全窄条件内 history.back", async () => {
    const canBack = loadBackPolicy(await read("static/reading.js"));
    const origin = "https://gaubee.com";
    const ev = "/pages/article/events/01963.x-daily";
    const art = "/pages/article/articles/0060.ai-lifeform";
    const ok = (
      pathname = ev,
      referrer = `${origin}/events/source/x`,
      opts: { hash?: string; len?: number; href?: string; hashChanged?: boolean } = {},
    ) =>
      canBack(
        pathname,
        opts.hash ?? "",
        referrer,
        opts.len ?? 2,
        opts.href ?? `${origin}/events`,
        origin,
        opts.hashChanged ?? false,
      );

    expect(ok()).toBe(true);
    expect(ok(ev, `${origin}/events/source/x/page/2`)).toBe(true);
    expect(ok(ev, `${origin}/events/page/2`)).toBe(true);
    expect(ok(ev, `${origin}/events.html`)).toBe(true);
    expect(ok(ev, `${origin}/events/source/x/`)).toBe(true);
    expect(ok(ev, `${origin}/events/source/x?q=1`)).toBe(true);
    expect(ok(ev, `${origin}/events/source/x.html`)).toBe(true);
    expect(ok(art, `${origin}/articles`, { href: `${origin}/articles` })).toBe(true);
    expect(ok(art, `${origin}/articles/page/3`, { href: `${origin}/articles` })).toBe(true);
    expect(ok("/pages/article/events/foo.html")).toBe(true);

    expect(ok(ev, `${origin}/events/source/x`, { hash: "#section" })).toBe(false);
    expect(ok(ev, `${origin}/events/source/x`, { hashChanged: true })).toBe(false);
    expect(ok(ev, `${origin}/pages/article/events/other`)).toBe(false);
    expect(ok(ev, `${origin}/articles`)).toBe(false);
    expect(ok(ev, "https://example.com/events/source/x")).toBe(false);
    expect(ok(ev, "")).toBe(false);
    expect(ok(ev, `${origin}/events/source/x`, { len: 1 })).toBe(false);
    expect(ok("/events", `${origin}/events`)).toBe(false);
    expect(ok(ev, `${origin}/events/source/x`, { href: `${origin}/articles` })).toBe(false);
    expect(ok(ev, `${origin}/events/source/x`, { href: "https://example.com/events" })).toBe(false);
    expect(ok(ev, `${origin}/pages`)).toBe(false);
    expect(ok(ev, `${origin}/events/foo`)).toBe(false);
    expect(ok(art, `${origin}/events/source/x`, { href: `${origin}/articles` })).toBe(false);
  });

  it("TOC 锚点保留原生 hash，只解码 fragment 修正滚动；init/pageshow 不自动滚", async () => {
    const js = await read("static/reading.js");
    const decode = loadFragmentId(js);

    expect(decode("#提交")).toBe("提交");
    expect(decode("#%E6%8F%90%E4%BA%A4")).toBe("提交");
    expect(decode("#a%20b")).toBe("a b");
    expect(decode("#100%")).toBe("100%");
    expect(decode("#")).toBe("");

    const clickFn = js.match(/\n  function onTocClick\([\s\S]*?\n  \}/)?.[0] ?? "";
    expect(clickFn).not.toBe("");
    expect(clickFn).toContain(".toc a[href^=");
    expect(clickFn).toContain(".toc-collapsed a[href^=");
    expect(clickFn).toContain("getElementById");
    expect(clickFn).toContain("scrollIntoView");
    expect(clickFn).toContain("requestAnimationFrame");
    expect(clickFn).toMatch(/block:\s*"start"/);
    expect(clickFn).toMatch(/behavior:\s*reduceMotion\.matches\s*\?\s*"auto"\s*:\s*"smooth"/);
    expect(clickFn).not.toContain("preventDefault");
    expect(clickFn).not.toContain("location.hash");
    expect(clickFn.indexOf("getElementById")).toBeLessThan(clickFn.indexOf("scrollIntoView"));
    expect((js.match(/scrollIntoView/g) ?? []).length).toBe(1);
    expect(js).toMatch(/hashchange[\s\S]{0,160}hashChanged = true/);
  });

  it("旧 Chromium / reduced-motion 关闭跨文档 VT，其余保持 auto", async () => {
    state.source = await read("static/reading-transitions.js");
    const shouldDisable = loadVtPolicy(state.source);
    const chrome = (v: number) =>
      `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`;

    expect(shouldDisable(chrome(149), false)).toBe(true);
    expect(shouldDisable(chrome(150), false)).toBe(false);
    expect(shouldDisable(chrome(159), false)).toBe(false);
    expect(shouldDisable(`${chrome(149)} Edg/149.0.0.0`, false)).toBe(true);
    expect(shouldDisable(`${chrome(149)} EdgA/149.0.0.0`, false)).toBe(true);
    expect(
      shouldDisable(
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chromium/149.0.0.0 Safari/537.36",
        false,
      ),
    ).toBe(true);
    expect(
      shouldDisable(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/149.0.0.0 Mobile/15E148 Safari/604.1",
        false,
      ),
    ).toBe(true);
    expect(
      shouldDisable(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        false,
      ),
    ).toBe(false);
    expect(shouldDisable("", false)).toBe(false);
    expect(shouldDisable(chrome(159), true)).toBe(true);
    expect(state.source).toContain("navigator.userAgent");
    expect(state.source).toContain("@view-transition{navigation:none}");
    expect(state.source).toContain("pageswap");
    expect(state.source).toContain("pagereveal");
    expect(state.source).toContain("[data-reading-title]");
    expect(state.source).not.toMatch(/localStorage|sessionStorage|history\.(?:push|replace)State/);
  });

  it("旧 Chromium 与 reduced-motion 在首个脚本执行时就注入 navigation:none", async () => {
    state.source = await read("static/reading-transitions.js");
    const old = makeHarness("/events", { userAgent: "Chrome/149.0.0.0" });
    const reduced = makeHarness("/events", { reduce: true });
    const modern = makeHarness("/events", { userAgent: "Chrome/159.0.0.0" });
    const styleText = (harness: Harness) =>
      harness.doc.head.children.map((el) => el.textContent).join("");
    expect(styleText(old)).toContain("@view-transition{navigation:none}");
    expect(styleText(reduced)).toContain("@view-transition{navigation:none}");
    expect(styleText(modern)).not.toContain("@view-transition");
  });

  it("DCL 时把 navigation:none 重新 append 到 head 末尾，压过晚加载的 CSS", async () => {
    state.source = await read("static/reading-transitions.js");
    const old = makeHarness("/events", { userAgent: "Chrome/149.0.0.0" });
    const injected = old.doc.head.children.find((el) =>
      el.textContent.includes("@view-transition{navigation:none}"),
    );
    expect(injected).toBeTruthy();
    const late = new FakeElement("style");
    late.textContent = "@view-transition{navigation:auto}";
    old.doc.head.appendChild(late);
    expect(old.doc.head.children[old.doc.head.children.length - 1]).toBe(late);

    old.doc.dispatch("DOMContentLoaded");
    expect(old.doc.head.children[old.doc.head.children.length - 1]).toBe(injected);
    expect(old.doc.head.children).toHaveLength(2);
  });

  it("disabled 时 pageswap/pagereveal 首行 skipTransition，不做命名或 h1 none", async () => {
    state.source = await read("static/reading-transitions.js");
    for (const options of [{ userAgent: "Chrome/149.0.0.0" }, { reduce: true }]) {
      const harness = makeHarness("/events", options);
      const [target] = listDoc(harness, [
        { href: "https://gaubee.com/pages/article/events/2026.one", title: "目标" },
      ]);
      let skipped = 0;
      harness.win.dispatch("pageswap", {
        viewTransition: { skipTransition: () => (skipped += 1) },
        activation: nav(
          "https://gaubee.com/pages/article/events/2026.one",
          "https://gaubee.com/events",
        ),
      });
      expect(skipped).toBe(1);
      expect(target.title.style.viewTransitionName).toBe("");

      let revealed = 0;
      harness.win.dispatch("pagereveal", {
        viewTransition: { skipTransition: () => (revealed += 1) },
        activation: nav(
          "https://gaubee.com/events",
          "https://gaubee.com/pages/article/events/2026.one",
        ),
      });
      expect(revealed).toBe(1);
      expect(namedTitles(harness.doc)).toHaveLength(0);
    }

    const detail = makeHarness("/pages/article/articles/2026.one", {
      userAgent: "Chrome/149.0.0.0",
    });
    const h1 = detailDoc(detail);
    let skipped = 0;
    detail.win.dispatch("pagereveal", {
      viewTransition: { skipTransition: () => (skipped += 1) },
      activation: nav(
        "https://gaubee.com/pages/article/articles/2026.one",
        "https://gaubee.com/pages/article/articles/2026.two",
      ),
    });
    expect(skipped).toBe(1);
    expect(h1.style.viewTransitionName).toBe("");
  });

  it("动态切到 reduced-motion 时补注入 none 并关闭在跑 transition", async () => {
    state.source = await read("static/reading-transitions.js");
    const harness = makeHarness("/events", { userAgent: "Chrome/159.0.0.0" });
    expect(
      harness.doc.head.children.some((el) => el.textContent.includes("@view-transition")),
    ).toBe(false);

    let skipped = 0;
    harness.doc.activeViewTransition = { skipTransition: () => (skipped += 1) };
    harness.win.setReduce(true);
    expect(skipped).toBe(1);
    expect(harness.doc.head.children[harness.doc.head.children.length - 1].textContent).toContain(
      "@view-transition{navigation:none}",
    );

    harness.win.setReduce(false);
    expect(
      harness.doc.head.children.some((el) => el.textContent.includes("@view-transition")),
    ).toBe(false);
  });

  it("正向 list→详情：activation 精确匹配；点「阅读全文」也命名同条目唯一标题", async () => {
    state.source = await read("static/reading-transitions.js");
    const harness = makeHarness("/events");
    const [target, other] = listDoc(harness, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "目标" },
      { href: "https://gaubee.com/pages/article/events/2026.two", title: "其他" },
    ]);
    click(harness, target.open);
    swap(
      harness,
      nav("https://gaubee.com/pages/article/events/2026.one.html", "https://gaubee.com/events"),
    );
    expect(target.title.style.viewTransitionName).toBe("reading-title");
    expect(target.open.style.viewTransitionName).toBe("");
    expect(other.title.style.viewTransitionName).toBe("");
    expect(namedTitles(harness.doc)).toHaveLength(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(namedTitles(harness.doc)).toHaveLength(0);
  });

  it("正向 fallback：无 activation 时用 clicked href；无点击则不命名", async () => {
    state.source = await read("static/reading-transitions.js");
    const harness = makeHarness("/events");
    const [target] = listDoc(harness, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "目标" },
    ]);
    click(harness, target.title);
    swap(harness);
    expect(target.title.style.viewTransitionName).toBe("reading-title");

    const empty = makeHarness("/events");
    listDoc(empty, [{ href: "https://gaubee.com/pages/article/events/2026.one" }]);
    swap(empty);
    expect(namedTitles(empty.doc)).toHaveLength(0);
  });

  it("非关联 list→list 不命名标题，交给 CSS 内容区/root 淡化", async () => {
    state.source = await read("static/reading-transitions.js");
    const harness = makeHarness("/events");
    listDoc(harness, [{ href: "https://gaubee.com/pages/article/events/2026.one" }]);
    swap(harness, nav("https://gaubee.com/articles", "https://gaubee.com/events"));
    expect(namedTitles(harness.doc)).toHaveLength(0);
  });

  it("反向 详情→list：用 from.url 找到唯一标题；ready/finished 清理，无重复名", async () => {
    state.source = await read("static/reading-transitions.js");
    const harness = makeHarness("/events");
    const [target] = listDoc(harness, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "目标" },
      { href: "https://gaubee.com/pages/article/events/2026.two", title: "其他" },
    ]);
    reveal(
      harness,
      nav("https://gaubee.com/events", "https://gaubee.com/pages/article/events/2026.one.html"),
    );
    expect(target.title.style.viewTransitionName).toBe("reading-title");
    expect(target.open.style.viewTransitionName).toBe("");
    expect(namedTitles(harness.doc)).toHaveLength(1);

    // 第二次 reveal 先清旧名，再命名新目标，永不出现两个 reading-title
    reveal(
      harness,
      nav("https://gaubee.com/events", "https://gaubee.com/pages/article/events/2026.two"),
    );
    expect(namedTitles(harness.doc)).toHaveLength(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(namedTitles(harness.doc)).toHaveLength(0);
  });

  it("反向无 event.activation 时用 window.navigation.activation", async () => {
    state.source = await read("static/reading-transitions.js");
    const harness = makeHarness("/events");
    const [target] = listDoc(harness, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "目标" },
    ]);
    harness.win.navigation = {
      activation: nav(
        "https://gaubee.com/events",
        "https://gaubee.com/pages/article/events/2026.one",
      ),
    };
    harness.win.dispatch("pagereveal", {
      viewTransition: { ready: Promise.resolve(), finished: Promise.resolve() },
    });
    expect(target.title.style.viewTransitionName).toBe("reading-title");
    await Promise.resolve();
    await Promise.resolve();
    expect(namedTitles(harness.doc)).toHaveLength(0);
  });

  it("destination 不得在 ready 时清名，finished 才清理", async () => {
    state.source = await read("static/reading-transitions.js");
    const harness = makeHarness("/events");
    const [target] = listDoc(harness, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "目标" },
    ]);
    let finish: () => void = () => {};
    const finished = new Promise<void>((resolve) => {
      finish = () => resolve();
    });
    harness.win.dispatch("pagereveal", {
      viewTransition: { ready: Promise.resolve(), finished },
      activation: nav(
        "https://gaubee.com/events",
        "https://gaubee.com/pages/article/events/2026.one",
      ),
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(target.title.style.viewTransitionName).toBe("reading-title");
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(target.title.style.viewTransitionName).toBe("");
  });

  it("外源同 path 不算同一 post；归档/标签/搜索等 reader 列表仍可反查", async () => {
    state.source = await read("static/reading-transitions.js");
    const external = makeHarness("/events");
    const [fake] = listDoc(external, [
      { href: "https://example.com/pages/article/events/2026.one", title: "外源" },
    ]);
    reveal(
      external,
      nav("https://gaubee.com/events", "https://example.com/pages/article/events/2026.one"),
    );
    expect(fake.title.style.viewTransitionName).toBe("");

    const archive = makeHarness("/pages/archive");
    const [archived] = listDoc(archive, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "归档目标" },
    ]);
    reveal(
      archive,
      nav("https://gaubee.com/pages/archive", "https://gaubee.com/pages/article/events/2026.one"),
    );
    expect(archived.title.style.viewTransitionName).toBe("reading-title");

    const archiveSource = makeHarness("/pages/article/events/2026.one");
    const archiveH1 = detailDoc(archiveSource);
    swap(
      archiveSource,
      nav("https://gaubee.com/pages/tags/工程", "https://gaubee.com/pages/article/events/2026.one"),
    );
    expect(archiveH1.style.viewTransitionName).toBe("");
  });

  it("反向多候选不猜：同一 post 有两个标题框时放弃命名", async () => {
    state.source = await read("static/reading-transitions.js");
    const harness = makeHarness("/events");
    const a = listDoc(harness, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "A" },
    ])[0];
    const b = listDoc(harness, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "B" },
    ])[0];
    reveal(
      harness,
      nav("https://gaubee.com/events", "https://gaubee.com/pages/article/events/2026.one"),
    );
    expect(a.title.style.viewTransitionName).toBe("");
    expect(b.title.style.viewTransitionName).toBe("");
    expect(namedTitles(harness.doc)).toHaveLength(0);
  });

  it("正向重复条目：优先 clicked 条目的标题，仅一个目标", async () => {
    state.source = await read("static/reading-transitions.js");
    const harness = makeHarness("/events");
    const a = listDoc(harness, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "A" },
    ])[0];
    const b = listDoc(harness, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "B" },
    ])[0];
    click(harness, b.open);
    swap(
      harness,
      nav("https://gaubee.com/pages/article/events/2026.one", "https://gaubee.com/events"),
    );
    expect(a.title.style.viewTransitionName).toBe("");
    expect(b.title.style.viewTransitionName).toBe("reading-title");
    expect(namedTitles(harness.doc)).toHaveLength(1);
  });

  it("article→article 不共享 h1，两侧都设为 none 并在 finished 后恢复", async () => {
    state.source = await read("static/reading-transitions.js");
    const source = makeHarness("/pages/article/articles/2026.one");
    const sourceH1 = detailDoc(source);
    swap(
      source,
      nav(
        "https://gaubee.com/pages/article/articles/2026.two",
        "https://gaubee.com/pages/article/articles/2026.one",
      ),
    );
    expect(sourceH1.style.viewTransitionName).toBe("none");
    expect(namedTitles(source.doc)).toHaveLength(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(sourceH1.style.viewTransitionName).toBe("");

    const dest = makeHarness("/pages/article/articles/2026.two");
    const destH1 = detailDoc(dest);
    reveal(
      dest,
      nav(
        "https://gaubee.com/pages/article/articles/2026.two",
        "https://gaubee.com/pages/article/articles/2026.one",
      ),
    );
    expect(destH1.style.viewTransitionName).toBe("none");
    expect(namedTitles(dest.doc)).toHaveLength(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(destH1.style.viewTransitionName).toBe("");
  });

  it("详情→list 保留源 h1 供共享；详情→非关联 route 关闭 h1", async () => {
    state.source = await read("static/reading-transitions.js");
    const toList = makeHarness("/pages/article/articles/2026.one");
    const listH1 = detailDoc(toList);
    swap(
      toList,
      nav("https://gaubee.com/articles", "https://gaubee.com/pages/article/articles/2026.one"),
    );
    expect(listH1.style.viewTransitionName).toBe("");

    const toAbout = makeHarness("/pages/article/articles/2026.one");
    const aboutH1 = detailDoc(toAbout);
    swap(
      toAbout,
      nav("https://gaubee.com/pages/about", "https://gaubee.com/pages/article/articles/2026.one"),
    );
    expect(aboutH1.style.viewTransitionName).toBe("none");
  });

  it("BFCache 恢复清理临时命名并恢复被隐藏的静态 h1", async () => {
    state.source = await read("static/reading-transitions.js");
    const harness = makeHarness("/events");
    const [target] = listDoc(harness, [
      { href: "https://gaubee.com/pages/article/events/2026.one", title: "目标" },
    ]);
    const never = new Promise<void>(() => {});
    harness.win.dispatch("pagereveal", {
      viewTransition: { ready: never, finished: never },
      activation: nav(
        "https://gaubee.com/events",
        "https://gaubee.com/pages/article/events/2026.one",
      ),
    });
    expect(target.title.style.viewTransitionName).toBe("reading-title");
    harness.win.dispatch("pageshow", { persisted: true });
    expect(target.title.style.viewTransitionName).toBe("");
    expect(namedTitles(harness.doc)).toHaveLength(0);

    const detail = makeHarness("/pages/article/articles/2026.one");
    const h1 = detailDoc(detail);
    detail.win.dispatch("pageswap", {
      viewTransition: { ready: never, finished: never },
      activation: nav(
        "https://gaubee.com/pages/article/articles/2026.two",
        "https://gaubee.com/pages/article/articles/2026.one",
      ),
    });
    expect(h1.style.viewTransitionName).toBe("none");
    detail.win.dispatch("pageshow", { persisted: true });
    expect(h1.style.viewTransitionName).toBe("");
  });

  it("X 原文/译文 radio 可聚焦且保留无 JS 的 CSS 切换", async () => {
    const css = await read("src/lib/styles/x-archive.css");
    const hidden = css.match(/\.x-arch-lang-input\s*\{[^}]*\}/);
    expect(hidden, "缺少 .x-arch-lang-input 规则").not.toBeNull();
    expect(hidden![0]).not.toContain("display: none");
    expect(hidden![0]).toMatch(/clip|clip-path/);
    expect(css).toContain(".x-arch-lang-input-orig:checked ~ .x-arch-orig");
    expect(css).toMatch(
      /\.x-arch-lang-input-(?:zh|orig):focus-visible\s*~\s*\.x-arch-head\s+\.x-arch-lang-/,
    );
  });

  it("VT opt-in / 详情 h1 命名在公共 reading.css，X 样式不重复定义", async () => {
    const reading = await read("src/lib/styles/reading.css");
    expect(reading).toContain("@view-transition");
    expect(reading).toContain("navigation: auto");
    expect(reading).toMatch(/\.article-head h1\s*\{[^}]*view-transition-name: reading-title/);
    // 稳定页头 / 内容区独立命名：页头不参与动画，非关联导航只淡内容
    expect(reading).toMatch(/\.site-head\s*\{[^}]*view-transition-name: reader-header/);
    expect(reading).toMatch(/\.site-main\s*\{[^}]*view-transition-name: reading-content/);
    // article→article 由脚本 inline none 覆盖；CSS 不能用 !important 锁死 h1
    expect(reading).not.toMatch(
      /\.article-head h1[^{]*\{[^}]*view-transition-name: none\s*!important/,
    );

    const xcss = await read("src/lib/styles/x-archive.css");
    expect(xcss).not.toContain("view-transition-name: reading-title");
    expect(xcss).not.toContain("navigation: none");
  });
});
