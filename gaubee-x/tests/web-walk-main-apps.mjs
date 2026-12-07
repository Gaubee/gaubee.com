// v0.1.24 线上 Web 走查：解锁首页 → 视频下载空链接校验 → GitHub 统一工作区
// → 文件 tab。锁屏登录态用 localStorage 的 `nsh:com.gaubee.x:` 前缀注入。
import { chromium } from "playwright";

const URL = process.env.WEB_URL ?? "https://x.gaubee.com/";
const OUT = process.env.OUT ?? "tests/screens/v0124";
const TOKEN = process.env.GAUBEE_X_TOKEN ?? "";

const failures = [];
const check = (name, ok) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${name}`);
  if (!ok) failures.push(name);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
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
await page.waitForTimeout(15000);
await page.screenshot({ path: `${OUT}/web-01-home.png` });
let body = await page.textContent("body").catch(() => "");
check("已解锁首页", !(body ?? "").includes("用 GitHub 解锁"));
check(
  "首页显示搜索入口",
  (await page.locator('input[placeholder*="搜索"]').count()) > 0 ||
    (body ?? "").includes("视频下载"),
);

await page.locator('[data-testid="x-video-download"]').click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/web-02-video-idle.png` });
body = await page.textContent("body").catch(() => "");
check("视频页有空链接状态", (body ?? "").includes("视频链接"));
check("视频页说明来源", (body ?? "").includes("支持 X 与 YouTube"));

await page.locator('[data-testid="video-parse"]').click();
await page.waitForTimeout(500);
body = await page.textContent("body").catch(() => "");
check("空链接被拦截", (body ?? "").includes("请输入链接"));
check("空链接不显示无效重试", !(body ?? "").includes("重试"));
await page.screenshot({ path: `${OUT}/web-03-video-error.png` });

await page.locator('[data-testid="back"]').click();
await page.waitForTimeout(1000);
await page.locator('[data-testid="github"]').click();
await page.waitForFunction(() => document.body.innerText.includes("已加载"), null, {
  timeout: 60000,
});
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/web-04-github-repos.png` });
body = await page.textContent("body").catch(() => "");
check("GitHub 未选仓库时首 tab 是「仓库」", (body ?? "").includes("仓库"));
check("GitHub 工作区有文件 tab", (body ?? "").includes("文件"));
check("GitHub 工作区有 Issues tab", (body ?? "").includes("Issues"));
check("GitHub 仓库列表已加载", (body ?? "").includes("已加载"));
check("没有登录失败提示", !(body ?? "").includes("登录已失效"));

if ((body ?? "").includes("Gaubee/gaubee.com")) {
  await page.getByText("Gaubee/gaubee.com").first().click();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${OUT}/web-05-github-overview.png` });
  body = await page.textContent("body").catch(() => "");
  check("选中仓库后显示概览操作", (body ?? "").includes("概览") && (body ?? "").includes("最近提交"));
  await page.locator('[data-testid="github-tab-files"]').click();
  await page.waitForTimeout(5000);
  await page.screenshot({ path: `${OUT}/web-06-github-files.png` });
  body = await page.textContent("body").catch(() => "");
  check("文件 tab 已进入目录", (body ?? "").includes("README") || (body ?? "").includes("src") || (body ?? "").includes("项"));
} else {
  check("真实仓库 Gaubee/gaubee.com 可见", false);
}

await browser.close();
if (errors.length) console.log("console errors:", errors.slice(0, 8).join("\n"));
if (failures.length) {
  console.error(`FAILED: ${failures.join("；")}`);
  process.exit(1);
}
console.log("web v0.1.24 walk 通过");
