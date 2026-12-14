import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { gzipSync } from "node:zlib";

import { describe, expect, it, vi } from "vitest";

/**
 * static/reading-prefetch.js 的行为测试（纯 Node + vm，不启动浏览器）。
 *
 * 覆盖：白名单允许 / 拒绝、去重、8 URL 预算、并发 2、saveData/2g/slow-2g、
 * 页面隐藏、hover 停留取消、focus/pointerdown 即时、不 preventDefault /
 * 不碰 history、空闲只取同系列 next/prev、init 幂等、网络 API 缺省安全、
 * 以及 2KiB gzip 预算。
 */
const scriptUrl = new URL("../../../static/reading-prefetch.js", import.meta.url);
const source = readFileSync(fileURLToPath(scriptUrl), "utf8");

type Handler = (event: FakeEvent) => void;

interface FakeEvent {
  type: string;
  target: unknown;
  relatedTarget: unknown;
  pointerType?: string;
  button: number;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
}

class FakeTarget {
  #handlers = new Map<string, { fn: Handler; once: boolean }[]>();
  listenerCount = 0;

  addEventListener(type: string, fn: Handler, options?: boolean | { once?: boolean }) {
    const once = typeof options === "object" && options !== null && options.once === true;
    const list = this.#handlers.get(type) ?? [];
    list.push({ fn, once });
    this.#handlers.set(type, list);
    this.listenerCount += 1;
  }

  dispatchEvent(event: FakeEvent): boolean {
    const list = [...(this.#handlers.get(event.type) ?? [])];
    for (const entry of list) {
      entry.fn(event);
      if (entry.once) {
        const current = this.#handlers.get(event.type) ?? [];
        const index = current.indexOf(entry);
        if (index >= 0) current.splice(index, 1);
      }
    }
    return !event.defaultPrevented;
  }
}

class FakeElement extends FakeTarget {
  readonly tagName: string;
  href = "";
  target = "";
  rel = "";
  attributes: Record<string, string> = {};
  children: FakeElement[] = [];
  parentNode: FakeElement | null = null;
  relList = { supports: (_value: string) => true };
  settled = false;

  constructor(tagName: string, prefetchSupported = true) {
    super();
    this.tagName = tagName.toUpperCase();
    if (this.tagName === "LINK") {
      this.relList = { supports: (value: string) => prefetchSupported && value === "prefetch" };
    }
  }

  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
    if (name === "href") this.href = value;
    if (name === "target") this.target = value;
    if (name === "rel") this.rel = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }

  hasAttribute(name: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.attributes, name);
  }

  appendChild(child: FakeElement) {
    child.parentNode = this;
    this.children.push(child);
  }

  contains(node: unknown): boolean {
    let current = node as FakeElement | null;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  closest(selector: string): FakeElement | null {
    if (selector !== "a[href]") return null;
    let current: FakeElement | null = this;
    while (current) {
      if (current.tagName === "A" && current.href) return current;
      current = current.parentNode;
    }
    return null;
  }
}

class FakeDocument extends FakeElement {
  readyState = "loading";
  visibilityState = "visible";
  head = new FakeElement("head");
  documentElement = new FakeElement("html");
  idleLinks: FakeElement[] = [];
  createdTags: string[] = [];
  readonly #prefetchSupported: boolean;

  constructor(prefetchSupported: boolean) {
    super("#document");
    this.#prefetchSupported = prefetchSupported;
  }

  createElement(tagName: string): FakeElement {
    this.createdTags.push(tagName.toUpperCase());
    return new FakeElement(tagName, this.#prefetchSupported);
  }

  querySelectorAll(selector: string): FakeElement[] {
    return selector.includes("post-nav") ? [...this.idleLinks] : [];
  }
}

function createClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();

  return {
    setTimeout(fn: () => void, ms = 0) {
      const id = nextId;
      nextId += 1;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(id: number) {
      timers.delete(id);
    },
    advance(ms: number) {
      now += ms;
      for (let guard = 0; guard < 50; guard += 1) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= now)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) return;
        timers.delete(due[0]);
        due[1].fn();
      }
    },
  };
}

interface HarnessOptions {
  pathname?: string;
  visibility?: "visible" | "hidden";
  connection?: { saveData?: boolean; effectiveType?: string } | null;
  prefetchSupported?: boolean;
  withNavigator?: boolean;
  idleLinks?: string[];
}

function createHarness(options: HarnessOptions = {}) {
  const clock = createClock();
  const document = new FakeDocument(options.prefetchSupported ?? true);
  document.visibilityState = options.visibility ?? "visible";

  for (const href of options.idleLinks ?? []) {
    const link = new FakeElement("a");
    link.href = href;
    document.idleLinks.push(link);
  }

  const window = new FakeTarget();
  const origin = "https://gaubee.com";
  const pathname = options.pathname ?? "/pages/archive";
  const location = { href: `${origin}${pathname}`, origin, pathname };

  const fetchSpy = vi.fn();
  const pushState = vi.fn();
  const replaceState = vi.fn();
  const back = vi.fn();
  const connection: { saveData?: boolean; effectiveType?: string } = {
    ...(options.connection ?? {}),
  };

  const sandbox: Record<string, unknown> = {
    window,
    document,
    location,
    URL,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    fetch: fetchSpy,
    history: { pushState, replaceState, back },
  };
  if (options.withNavigator !== false) {
    sandbox.navigator = { connection };
  }

  const context = createContext(sandbox);
  runInContext(source, context, { filename: "reading-prefetch.js" });

  function fire(target: FakeTarget, type: string, init: Partial<FakeEvent> = {}): FakeEvent {
    const event: FakeEvent = {
      type,
      target,
      relatedTarget: null,
      button: 0,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...init,
    };
    target.dispatchEvent(event);
    return event;
  }

  function anchor(href: string): FakeElement {
    const link = new FakeElement("a");
    link.href = href;
    return link;
  }

  function intent(
    href: string,
    type: "pointerdown" | "focusin" = "pointerdown",
    init: Partial<FakeEvent> = {},
  ): FakeEvent {
    return fire(document, type, { target: anchor(href), ...init });
  }

  function prefetched(): FakeElement[] {
    return document.head.children.filter((child) => child.tagName === "LINK");
  }

  function hrefs(): string[] {
    return prefetched().map((link) => link.getAttribute("href") ?? "");
  }

  function drainLoads() {
    for (let guard = 0; guard < 50; guard += 1) {
      const pending = prefetched().filter((link) => !link.settled);
      if (pending.length === 0) return;
      for (const link of pending) {
        link.settled = true;
        fire(link, "load");
      }
    }
  }

  return {
    document,
    window,
    clock,
    origin,
    connection,
    fetchSpy,
    pushState,
    replaceState,
    back,
    fire,
    anchor,
    intent,
    prefetched,
    hrefs,
    drainLoads,
    element(tagName: string) {
      return new FakeElement(tagName);
    },
    rerun() {
      runInContext(source, context, { filename: "reading-prefetch.js" });
    },
  };
}

const ALLOWED = [
  "/pages/article/articles/0060.ai",
  "/pages/article/events/01963.x-daily-2026-12-08",
  "/events",
  "/events/page/2",
  "/events/source/notes",
  "/events/source/x",
  "/events/source/github",
  "/events/source/weekly",
  "/events/source/monthly",
  "/events/source/archive",
  "/events/source/x/page/2",
  "/articles",
  "/articles/page/3",
  "/pages",
  "/pages/page/2",
  "/pages/archive",
  "/pages/about",
  "/pages/search",
  "/pages/tags",
  "/pages/tags/python",
];

const DENIED = [
  "https://example.com/events",
  "//example.com/events",
  "javascript:alert(1)",
  "mailto:hi@example.com",
  "/auth/github",
  "/api/geo",
  "/app/github",
  "/download/file",
  "/raw/file",
  "/pages/raw/articles/0060.ai.md",
  "/events?page=2",
  "/events#latest",
  "/pages/search?q=hello",
  "/pages/search#results",
  "#latest",
  "/",
  "/pages/article/only-one-segment",
  "/pages/article/a/b/c",
  "/pages/article/notes/x",
  "/pages/article/foo/bar",
  "/events/nope",
  "/events/source/unknown",
  "/events/source/all",
  "/events/source/articles",
  "/pages/secret",
];

describe("阅读预取：路径白名单", () => {
  it("公开阅读文档都发 document prefetch", () => {
    for (const href of ALLOWED) {
      const harness = createHarness({ pathname: "/" });
      harness.intent(href);
      const links = harness.prefetched();
      expect(links, href).toHaveLength(1);
      expect(links[0].getAttribute("rel")).toBe("prefetch");
      expect(links[0].getAttribute("as")).toBe("document");
      expect(links[0].getAttribute("href")).toBe(`https://gaubee.com${href}`);
    }
  });

  it("拒绝外部、工具、raw、查询/锚点与非白名单路径", () => {
    for (const href of DENIED) {
      const harness = createHarness({ pathname: "/pages/archive" });
      harness.intent(href);
      expect(harness.hrefs(), href).toEqual([]);
    }
  });

  it("当前文档及其 .html / /index / 尾斜线别名绝不预取", () => {
    const harness = createHarness({ pathname: "/events" });
    for (const href of ["/events", "/events/", "/events/index.html", "https://gaubee.com/events"]) {
      harness.intent(href);
    }
    expect(harness.prefetched()).toHaveLength(0);
  });

  it("静态别名归一成同一规范 URL", () => {
    const harness = createHarness({ pathname: "/" });
    harness.intent("/pages/article/articles/0060.ai.html");
    harness.intent("/pages/article/articles/0060.ai");
    harness.intent("/articles/index.html");
    harness.intent("/articles/");
    expect(harness.hrefs()).toEqual([
      "https://gaubee.com/pages/article/articles/0060.ai",
      "https://gaubee.com/articles",
    ]);
  });
});

describe("阅读预取：去重与预算", () => {
  it("同一 URL 的重复意图只入队一次（含别名）", () => {
    const harness = createHarness({ pathname: "/" });
    const href = "/pages/article/articles/0060.ai";
    harness.intent(href);
    harness.intent(href);
    harness.fire(harness.document, "focusin", { target: harness.anchor(href) });
    harness.fire(harness.document, "pointerover", {
      target: harness.anchor(href),
      pointerType: "mouse",
    });
    harness.clock.advance(80);
    harness.intent(`${href}.html`);
    expect(harness.prefetched()).toHaveLength(1);
    expect(harness.hrefs()).toEqual([`https://gaubee.com${href}`]);
  });

  it("总预算最多 8 个 URL，之后不再入队", () => {
    const harness = createHarness({ pathname: "/" });
    const urls = [
      "/events",
      "/events/page/2",
      "/events/source/x",
      "/events/source/x/page/2",
      "/articles",
      "/articles/page/2",
      "/pages",
      "/pages/page/2",
      "/pages/archive",
      "/pages/about",
      "/pages/search",
      "/pages/tags",
    ];
    for (const href of urls) {
      harness.intent(href);
      harness.drainLoads();
    }
    expect(harness.prefetched()).toHaveLength(8);
    harness.intent("/pages/tags/python");
    harness.drainLoads();
    expect(harness.prefetched()).toHaveLength(8);
  });

  it("并发最多 2 条，失败不重试", () => {
    const harness = createHarness({ pathname: "/" });
    const urls = [
      "/events",
      "/events/page/2",
      "/articles",
      "/articles/page/2",
      "/pages",
      "/pages/page/2",
      "/pages/archive",
      "/pages/about",
    ];
    for (const href of urls) harness.intent(href);
    expect(harness.prefetched()).toHaveLength(2);

    const [first, second] = harness.prefetched();
    harness.fire(first, "load");
    expect(harness.prefetched()).toHaveLength(3);
    harness.fire(second, "error");
    expect(harness.prefetched()).toHaveLength(4);

    const failedHref = second.getAttribute("href");
    harness.intent(second.getAttribute("href") ?? "");
    expect(harness.hrefs().filter((href) => href === failedHref)).toHaveLength(1);
    expect(harness.prefetched()).toHaveLength(4);
  });
});

describe("阅读预取：网络与页面状态", () => {
  it("saveData / 2g / slow-2g 拒绝，3g 放行", () => {
    for (const connection of [
      { saveData: true },
      { effectiveType: "2g" },
      { effectiveType: "slow-2g" },
    ]) {
      const harness = createHarness({ pathname: "/", connection });
      harness.intent("/events");
      expect(harness.prefetched(), JSON.stringify(connection)).toHaveLength(0);
    }

    const allowed = createHarness({ pathname: "/", connection: { effectiveType: "3g" } });
    allowed.intent("/events");
    expect(allowed.prefetched()).toHaveLength(1);
  });

  it("navigator / connection 缺失时按正常网络处理", () => {
    const noNavigator = createHarness({ pathname: "/", withNavigator: false });
    noNavigator.intent("/events");
    expect(noNavigator.prefetched()).toHaveLength(1);

    const noConnection = createHarness({ pathname: "/" });
    noConnection.intent("/articles");
    expect(noConnection.prefetched()).toHaveLength(1);
  });

  it("页面隐藏时不工作，恢复可见后恢复", () => {
    const harness = createHarness({ pathname: "/", visibility: "hidden" });
    harness.intent("/events");
    expect(harness.prefetched()).toHaveLength(0);

    harness.document.visibilityState = "visible";
    harness.intent("/events");
    expect(harness.prefetched()).toHaveLength(1);
  });

  it("hover 停留期间页面隐藏则不预取", () => {
    const harness = createHarness({ pathname: "/" });
    harness.fire(harness.document, "pointerover", {
      target: harness.anchor("/events"),
      pointerType: "mouse",
    });
    harness.document.visibilityState = "hidden";
    harness.clock.advance(80);
    expect(harness.prefetched()).toHaveLength(0);
  });

  it("排队后 hidden / saveData 不再续发", () => {
    const urls = [
      "/events",
      "/events/page/2",
      "/articles",
      "/articles/page/2",
      "/pages",
      "/pages/page/2",
      "/pages/archive",
      "/pages/about",
    ];

    const hidden = createHarness({ pathname: "/" });
    for (const href of urls) hidden.intent(href);
    expect(hidden.prefetched()).toHaveLength(2);
    hidden.document.visibilityState = "hidden";
    hidden.fire(hidden.document, "visibilitychange");
    hidden.fire(hidden.prefetched()[0], "load");
    hidden.fire(hidden.prefetched()[1], "error");
    expect(hidden.prefetched()).toHaveLength(2);

    const saveData = createHarness({ pathname: "/", connection: { effectiveType: "3g" } });
    for (const href of urls) saveData.intent(href);
    expect(saveData.prefetched()).toHaveLength(2);
    saveData.connection.saveData = true;
    saveData.fire(saveData.prefetched()[0], "load");
    saveData.fire(saveData.prefetched()[1], "error");
    expect(saveData.prefetched()).toHaveLength(2);
  });

  it("浏览器不支持 prefetch 时保持静默", () => {
    const harness = createHarness({ pathname: "/", prefetchSupported: false });
    harness.intent("/events");
    harness.fire(harness.document, "focusin", { target: harness.anchor("/articles") });
    harness.fire(harness.window, "load");
    harness.clock.advance(1200);
    expect(harness.prefetched()).toHaveLength(0);
    expect(harness.fetchSpy).not.toHaveBeenCalled();
  });
});

describe("阅读预取：意图", () => {
  it("hover 精指针需停留 80ms，离开则取消", () => {
    const harness = createHarness({ pathname: "/" });
    const link = harness.anchor("/events");
    harness.fire(harness.document, "pointerover", { target: link, pointerType: "mouse" });
    harness.clock.advance(79);
    expect(harness.prefetched()).toHaveLength(0);

    harness.fire(harness.document, "pointerout", { target: link });
    harness.clock.advance(1);
    expect(harness.prefetched()).toHaveLength(0);

    harness.fire(harness.document, "pointerover", { target: link, pointerType: "mouse" });
    harness.clock.advance(80);
    expect(harness.prefetched()).toHaveLength(1);
  });

  it("pointercancel 取消停留；链接内部移动不取消", () => {
    const harness = createHarness({ pathname: "/" });
    const link = harness.anchor("/events");
    harness.fire(harness.document, "pointerover", { target: link, pointerType: "mouse" });
    harness.fire(harness.document, "pointercancel", { target: link });
    harness.clock.advance(80);
    expect(harness.prefetched()).toHaveLength(0);

    const child = harness.element("span");
    link.appendChild(child);
    harness.fire(harness.document, "pointerover", { target: link, pointerType: "mouse" });
    harness.fire(harness.document, "pointerout", { target: link, relatedTarget: child });
    harness.clock.advance(80);
    expect(harness.prefetched()).toHaveLength(1);
  });

  it("触摸/粗指针不进入 hover 停留", () => {
    const harness = createHarness({ pathname: "/" });
    harness.fire(harness.document, "pointerover", {
      target: harness.anchor("/events"),
      pointerType: "touch",
    });
    harness.clock.advance(200);
    expect(harness.prefetched()).toHaveLength(0);
  });

  it("键盘 focus 即时预取", () => {
    const harness = createHarness({ pathname: "/" });
    harness.fire(harness.document, "focusin", { target: harness.anchor("/events") });
    expect(harness.prefetched()).toHaveLength(1);
  });

  it("pointerdown 即时预取，且不 preventDefault / 不改 history", () => {
    const harness = createHarness({ pathname: "/" });
    const event = harness.intent("/events");
    expect(event.defaultPrevented).toBe(false);
    expect(harness.prefetched()).toHaveLength(1);
    expect(harness.pushState).not.toHaveBeenCalled();
    expect(harness.replaceState).not.toHaveBeenCalled();
    expect(harness.back).not.toHaveBeenCalled();
    expect(harness.fetchSpy).not.toHaveBeenCalled();
  });

  it("pointerdown 只认主键且无修饰键", () => {
    const harness = createHarness({ pathname: "/" });
    harness.intent("/events", "pointerdown", { button: 1 });
    harness.intent("/articles", "pointerdown", { ctrlKey: true });
    harness.intent("/pages", "pointerdown", { metaKey: true });
    harness.intent("/events/page/2", "pointerdown", { shiftKey: true });
    harness.intent("/articles/page/2", "pointerdown", { altKey: true });
    expect(harness.prefetched()).toHaveLength(0);

    harness.intent("/events", "pointerdown");
    expect(harness.prefetched()).toHaveLength(1);
  });

  it("拒绝 download / 非 _self target / rel=external 的链接", () => {
    const harness = createHarness({ pathname: "/" });
    const download = harness.anchor("/events");
    download.setAttribute("download", "");
    harness.fire(harness.document, "pointerdown", { target: download });

    const blank = harness.anchor("/articles");
    blank.setAttribute("target", "_blank");
    harness.fire(harness.document, "pointerdown", { target: blank });

    const external = harness.anchor("/pages/archive");
    external.setAttribute("rel", "external noopener");
    harness.fire(harness.document, "pointerdown", { target: external });

    expect(harness.prefetched()).toHaveLength(0);

    const self = harness.anchor("/pages");
    self.setAttribute("target", "_self");
    harness.fire(harness.document, "pointerdown", { target: self });
    expect(harness.prefetched()).toHaveLength(1);
  });

  it("非链接目标安全忽略", () => {
    const harness = createHarness({ pathname: "/" });
    harness.fire(harness.document, "pointerdown", { target: harness.element("span") });
    expect(harness.prefetched()).toHaveLength(0);
  });

  it("只创建 link，不 fetch 正文也不创建图片", () => {
    const harness = createHarness({ pathname: "/" });
    harness.intent("/events");
    harness.fire(harness.document, "focusin", { target: harness.anchor("/articles") });
    expect(harness.fetchSpy).not.toHaveBeenCalled();
    expect(harness.document.createdTags.every((tag) => tag === "LINK")).toBe(true);
  });
});

describe("阅读预取：空闲同系列", () => {
  it("load 后空闲只预取 next/prev 两项，不扫全页", () => {
    const harness = createHarness({
      pathname: "/pages/article/articles/current",
      idleLinks: [
        "https://gaubee.com/pages/article/articles/prev",
        "https://gaubee.com/pages/article/articles/next",
        "https://gaubee.com/pages/article/articles/older",
      ],
    });
    harness.fire(harness.window, "load");
    harness.clock.advance(1200);
    expect(harness.hrefs()).toEqual([
      "https://gaubee.com/pages/article/articles/prev",
      "https://gaubee.com/pages/article/articles/next",
    ]);
  });

  it("空闲预取只做一次", () => {
    const harness = createHarness({
      pathname: "/pages/article/articles/current",
      idleLinks: ["https://gaubee.com/pages/article/articles/next"],
    });
    harness.fire(harness.window, "load");
    harness.clock.advance(1200);
    expect(harness.prefetched()).toHaveLength(1);
    harness.fire(harness.window, "load");
    harness.clock.advance(1200);
    expect(harness.prefetched()).toHaveLength(1);
  });

  it("页面隐藏时空闲预取不工作", () => {
    const harness = createHarness({
      pathname: "/pages/article/articles/current",
      visibility: "hidden",
      idleLinks: ["https://gaubee.com/pages/article/articles/next"],
    });
    harness.fire(harness.window, "load");
    harness.clock.advance(1200);
    expect(harness.prefetched()).toHaveLength(0);
  });
});

describe("阅读预取：脚本契约", () => {
  it("init 幂等：二次执行不重复注册监听", () => {
    const harness = createHarness({ pathname: "/" });
    const documentListeners = harness.document.listenerCount;
    const windowListeners = harness.window.listenerCount;
    harness.rerun();
    expect(harness.document.listenerCount).toBe(documentListeners);
    expect(harness.window.listenerCount).toBe(windowListeners);
    harness.intent("/events");
    expect(harness.prefetched()).toHaveLength(1);
  });

  it("gzip 体积不超过 2KiB", () => {
    expect(gzipSync(source, { level: 9 }).byteLength).toBeLessThanOrEqual(2048);
  });
});
