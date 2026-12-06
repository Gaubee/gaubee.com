// Web 端走查：确认设置页「本地包」显示 Web 不支持的事实文案（无假入口），
// 且不再渲染虚构的 `/packages` 路径。断言失败时以非零码退出。
// 锁屏需要登录态；NSH 的 Web 存储是 localStorage 的 `nsh:com.gaubee.x:` 前缀，
// 由 GAUBEE_X_TOKEN 注入（headless 浏览器默认无会话）。
import { chromium } from "playwright";

const URL = process.env.WEB_URL ?? "http://127.0.0.1:18099/index.html";
const OUT = process.env.OUT ?? "tests/screens";
const TOKEN = process.env.GAUBEE_X_TOKEN ?? "";
const SKIP_LOGIN = process.env.GAUBEE_X_SKIP_LOGIN === "1";

const failures = [];
const check = (name, ok) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${name}`);
  if (!ok) failures.push(name);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
if (TOKEN) {
  await page.addInitScript(
    ([token]) => localStorage.setItem("nsh:com.gaubee.x:gaubee_x_token", token),
    [TOKEN],
  );
}
await page.goto(URL, { waitUntil: "domcontentloaded" });
// 等首页渲染（锁屏或首页都算启动成功）。
await page.waitForTimeout(SKIP_LOGIN ? 4000 : 12000);
await page.screenshot({ path: `${OUT}/nshpkg-web-01-boot.png` });
const body = await page.textContent("body").catch(() => "");
const unlocked = !body?.includes("用 GitHub 解锁");
check("已解锁首页（否则无法走到设置页）", unlocked);
if (!unlocked) {
  console.error("未解锁：设置 WEB 端登录态（GAUBEE_X_TOKEN）再跑");
}
if (unlocked) {
  // 点 Dock 里的设置（最后一个按钮）。
  await page.click('[data-testid="dock-settings"]').catch(async () => {
    const box = await page.locator("text=视频下载").first().boundingBox();
    if (box) await page.mouse.click(box.x, box.y);
  });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/nshpkg-web-02-settings.png` });
  const settings = await page.textContent("body").catch(() => "");
  check("设置页有「本地包」分区", settings?.includes("本地包") ?? false);
  check(
    "设置页有 Web 不支持文案",
    settings?.includes("Web 暂不支持运行本地 nshpkg") ?? false,
  );
  // 路径行只在有真实目录时显示；Web 不应出现虚构的 `/packages`。
  check("没有虚构 /packages 路径", !(settings ?? "").includes("/packages"));
  // Web 没有包目录，所以计数恒为 0（也没有可点击的包行）。
  check("本地包计数为 0", settings?.includes("已发现 0 个 .nshpkg") ?? false);
}
await browser.close();
if (errors.length) console.log("console errors (expected: 本地页访问生产 auth 的 CORS):", errors.slice(0, 5).join("\n"));
if (failures.length) {
  console.error(`FAILED: ${failures.join("；")}`);
  process.exit(1);
}
console.log("web walk 通过");
