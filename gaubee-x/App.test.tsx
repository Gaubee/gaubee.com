// The Rust root tested from TypeScript: `nsh test` runs this file in a
// headless runner it builds with the crate, and `open(".")` starts the root
// (`nsh.json` "root"). Most tests live in `tests/*.rs` (`cargo test`); this
// file keeps `nsh test` green and covers the same shell from the TS side.
import { expect, open, test } from "nsh/test";

test("首页列出应用", async () => {
  const app = await open(".");
  await app.waitFor("收藏速查");
  expect(app.texts()).toContain("X 视频下载");
  expect(app.texts()).toContain("YouTube 下载");
});

test("收藏速查面板打开", async () => {
  const app = await open(".");
  await app.press("id:stars-search");
  await app.waitFor("加载收藏");
  expect(app.texts()).toContain("全部");
  expect(app.texts()).toContain("点「加载收藏」拉取公开星标数据");
});
