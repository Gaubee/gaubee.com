// Web 端走查：确认设置页「本地包」显示 Web 不支持的事实文案（无假入口）。
// 锁屏需要登录态；NSH 的 Web 存储是 localStorage 的 `nsh:com.gaubee.x:` 前缀，
// 由 GAUBEE_X_TOKEN 注入（headless 浏览器默认无会话）。
import { chromium } from "playwright";

const URL = process.env.WEB_URL ?? "http://127.0.0.1:18099/index.html";
const OUT = process.env.OUT ?? "tests/screens";
const TOKEN = process.env.GAUBEE_X_TOKEN ?? "";
const SKIP_LOGIN = process.env.GAUBEE_X_SKIP_LOGIN === "1";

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
console.log("unlocked:", unlocked);
if (unlocked) {
  // 点 Dock 里的设置（最后一个按钮）。
  await page.click('[data-testid="dock-settings"]').catch(async () => {
    const box = await page.locator("text=视频下载").first().boundingBox();
    if (box) await page.mouse.click(box.x, box.y);
  });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/nshpkg-web-02-settings.png` });
  const settings = await page.textContent("body").catch(() => "");
  console.log("has 本地包:", settings?.includes("本地包") ?? false);
  console.log("has Web 不支持文案:", settings?.includes("Web 暂不支持") ?? false);
}
await browser.close();
if (errors.length) console.log("errors:", errors.slice(0, 5).join("\n"));
