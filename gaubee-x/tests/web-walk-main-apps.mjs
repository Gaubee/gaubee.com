// Web 走查（0.11.1 静态包）：解锁首页 → 视频下载空链接校验 → 设置页本地包 Web 文案
// → GitHub 统一工作区 → 文件 tab。锁屏登录态用 localStorage 的 `nsh:com.gaubee.x:` 前缀注入。
// 本地包先起静态服务（如 npx serve 或任意 static server），再用 WEB_URL 指向它。
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const URL = process.env.WEB_URL ?? "https://x.gaubee.com/";
const OUT = process.env.OUT ?? "tests/screens/solid-glass";
const TOKEN = process.env.GAUBEE_X_TOKEN ?? "";
const SESSION = process.env.GAUBEE_X_SESSION ?? "";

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
    ([token, session]) => {
      localStorage.setItem("nsh:com.gaubee.x:gaubee_x_token", token);
      if (session) localStorage.setItem("nsh:com.gaubee.x:gaubee_x_auth", session);
    },
    [TOKEN, SESSION],
  );
}

await page.goto(URL, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(12000);
await page.screenshot({ path: `${OUT}/web-01-home.png` });
let body = await page.textContent("body").catch(() => "");
check("已解锁首页", !(body ?? "").includes("用 GitHub 解锁"));
check(
  "首页显示搜索入口",
  (await page.locator('input[placeholder*="搜索"]').count()) > 0 ||
    (body ?? "").includes("视频下载"),
);

const videoTile = page.locator('[data-testid="x-video-download"]').first();
if (await videoTile.count()) {
  await videoTile.click();
} else {
  await page.getByText("视频下载").first().click();
}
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
const settingsTile = page.locator('[data-testid="dock-settings"]').first();
if (await settingsTile.count()) {
  await settingsTile.click();
} else {
  await page.getByText("设置", { exact: true }).first().click();
}
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/web-03b-settings.png` });
body = await page.textContent("body").catch(() => "");
check("设置页有本地包分区", (body ?? "").includes("本地包"));
check("Web 本地包明确不支持文案", (body ?? "").includes("Web 暂不支持运行本地 nshpkg"));
check("Web 不出现虚构 /packages 路径", !(body ?? "").includes("/packages"));
check("Web 本地包计数为 0", (body ?? "").includes("已发现 0 个 .nshpkg"));

await page.locator('[data-testid="back"]').click();
await page.waitForTimeout(1000);
const githubTile = page.locator('[data-testid="github"]').first();
if (await githubTile.count()) {
  await githubTile.click();
} else {
  await page.getByText("GitHub", { exact: true }).first().click();
}
await page.waitForFunction(() => document.body.innerText.includes("GitHub 工作区"), null, {
  timeout: 30000,
});
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/web-04-github-repos.png` });
body = await page.textContent("body").catch(() => "");
check("GitHub 工作区打开", (body ?? "").includes("GitHub 工作区"));
check("GitHub 工作区有文件 tab", (body ?? "").includes("文件"));
check("GitHub 工作区有 Issues tab", (body ?? "").includes("Issues"));
check(
  "GitHub 仓库列表已加载或明确错误提示",
  (body ?? "").includes("已加载") ||
    (body ?? "").includes("请先登录 GitHub") ||
    (body ?? "").includes("HTTP 401") ||
    (body ?? "").includes("登录已失效"),
);
check("没有登录失败提示", !(body ?? "").includes("登录已失效"));

if ((body ?? "").includes("Gaubee/gaubee.com")) {
  await page.getByText("Gaubee/gaubee.com").first().click();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${OUT}/web-05-github-overview.png` });
  body = await page.textContent("body").catch(() => "");
  check(
    "选中仓库后显示概览操作",
    (body ?? "").includes("概览") && (body ?? "").includes("最近提交"),
  );
  await page.locator('[data-testid="github-tab-files"]').click();
  await page.waitForTimeout(5000);
  await page.screenshot({ path: `${OUT}/web-06-github-files.png` });
  body = await page.textContent("body").catch(() => "");
  check(
    "文件 tab 已进入目录",
    (body ?? "").includes("README") || (body ?? "").includes("src") || (body ?? "").includes("项"),
  );
} else {
  // 无真实 GitHub 登录态（本地夹具 token 401）时跳过真实仓库断言，只记录
  console.log("skip: 真实仓库 Gaubee/gaubee.com 需要 GAUBEE_X_TOKEN 真实凭证");
}

await browser.close();
// 本地静态包用测试 token，访问生产 auth 的 CORS/401 可预期；只把非网络类错误计为失败。
const nonNetwork = errors.filter((e) => !/CORS|ERR_FAILED|401|Failed to load resource/i.test(e));
if (errors.length) console.log("console network notices:", errors.slice(0, 6).join("\n"));
if (nonNetwork.length) failures.push("console/page errors: " + nonNetwork.slice(0, 3).join(" | "));
if (failures.length) {
  console.error(`FAILED: ${failures.join("；")}`);
  process.exit(1);
}
console.log("web walk 通过");
