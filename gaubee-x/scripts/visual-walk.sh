#!/usr/bin/env bash
# 视觉巡检（0.11.1 TSX 根）：用 nsh test --target macos 逐屏截图到 tests/screens/。
# 需要图形会话；这是「外观」的唯一自动化证据（无头引擎不渲染）。
#
#   ./scripts/visual-walk.sh
# 临时生成走查 test 文件（结束自动删除，不污染仓库的 App.test.tsx）。
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p tests/screens
TMP="tests/visual-walk.tmp.test.tsx"
trap 'rm -f "$TMP"' EXIT

cat > "$TMP" <<'TEST'
import { open, test } from "nsh/test";

test("visual walk", async () => {
  const app = await open("../App.tsx", {
    width: 1180,
    height: 760,
  });
  await app.waitFor("text:/视频下载/", { timeout: 10000 });
  await app.screenshot("tests/screens/00-home.png");

  await app.press("id:x-video-download");
  await app.waitFor("粘贴链接开始解析");
  await app.screenshot("tests/screens/01-x-video-download.png");
  await app.press("id:video-parse");
  await app.waitFor("请输入链接");
  await app.screenshot("tests/screens/01b-x-video-error.png");
  await app.press("id:back");

  await app.press("id:stars-search");
  await app.waitFor("text:/收藏速查/");
  await app.screenshot("tests/screens/02-stars-search.png");
  await app.press("id:stars-tab-order");
  await app.type("id:stars-order-input", "1");
  await app.screenshot("tests/screens/03-star-at.png");
  await app.press("id:stars-tab-stale");
  await app.screenshot("tests/screens/04-stale-check.png");
  await app.press("id:stars-tab-browse");
  await app.screenshot("tests/screens/05-star-browse.png");
  await app.press("id:stars-tab-timeline");
  await app.screenshot("tests/screens/06-star-timeline.png");
  await app.press("id:stars-tab-drift");
  await app.screenshot("tests/screens/07-stars-drift.png");
  await app.press("id:stars-tab-flow");
  await app.screenshot("tests/screens/07b-stars-flow.png");
  await app.press("id:stars-tab-readme");
  await app.screenshot("tests/screens/07c-stars-readme.png");
  await app.press("id:back");

  await app.press("id:deps-why");
  await app.waitFor("text:/依赖图谱/");
  await app.screenshot("tests/screens/08-deps-why.png");
  await app.press("id:deps-tab-digest");
  await app.screenshot("tests/screens/09-deps-digest.png");
  await app.press("id:deps-tab-tech");
  await app.screenshot("tests/screens/09b-tech-adoption.png");
  await app.press("id:back");

  await app.press("id:x-search");
  await app.waitFor("text:/X 动态速查/");
  await app.screenshot("tests/screens/10-x-search.png");
  await app.press("id:x-tab-authors");
  await app.screenshot("tests/screens/11-x-top-authors.png");
  await app.press("id:x-tab-cross");
  await app.screenshot("tests/screens/12-star-x-cross.png");
  await app.press("id:back");

  await app.press("id:llm-mem-fit");
  await app.waitFor("text:/合计/");
  await app.screenshot("tests/screens/14-llm-mem-fit.png");
  await app.press("id:back");

  await app.press("id:terminal");
  await app.waitFor("text:/应用命令面板/");
  await app.screenshot("tests/screens/14b-terminal.png");
  await app.press("id:back");

  await app.press("id:settings");
  await app.waitFor("text:/本地包/");
  await app.screenshot("tests/screens/14c-settings.png");
  await app.press("id:back");

  await app.press("id:github");
  await app.waitFor("text:/GitHub 工作区/");
  await app.screenshot("tests/screens/15-github-repos.png");
});
TEST

GAUBEE_X_SKIP_LOGIN=1 HOME=/tmp nsh test --target macos "$TMP"
