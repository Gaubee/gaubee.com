#!/usr/bin/env bash
# 视觉巡检：真实 macOS 平台打开应用，逐屏截图到 tests/screens/。
# 需要图形会话；这是「外观」的唯一自动化证据（无头引擎不渲染）。
#
#   ./scripts/visual-walk.sh
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p tests/screens

nsh test nsh.json --target macos <<'STEPS'
await app.screenshot("tests/screens/00-home.png")

await app.press("id:x-video-download")
await app.screenshot("tests/screens/01-x-video-download.png")
await app.press("id:video-parse")
await app.waitFor("链接无法识别")
await app.screenshot("tests/screens/01b-x-video-error.png")
await app.press("id:back")

await app.press("id:stars-search")
await app.press("加载收藏")
await app.waitFor("text:/已加载/")
await app.screenshot("tests/screens/02-stars-search.png")
await app.press("id:back")

await app.press("id:star-at")
await app.type("输入收藏序号（如 1836）或仓库名", "1")
await app.waitFor("text:/^#1 /")
await app.screenshot("tests/screens/03-star-at.png")
await app.press("id:back")

await app.press("id:stale-check")
await app.waitFor("text:/已归档/")
await app.screenshot("tests/screens/04-stale-check.png")
await app.press("id:back")

await app.press("id:star-browse")
await app.press("加载分类")
await app.waitFor("text:/全部分类/")
await app.screenshot("tests/screens/05-star-browse.png")
await app.press("id:back")

await app.press("id:star-timeline")
await app.waitFor("text:/最近 120 天/")
await app.screenshot("tests/screens/06-star-timeline.png")
await app.press("id:back")

await app.press("id:stars-drift")
await app.waitFor("主题")
await app.screenshot("tests/screens/07-stars-drift.png")
await app.press("id:back")

await app.press("id:deps-why")
await app.press("加载依赖数据")
await app.waitFor("text:/个公开项目/")
await app.type("输入包名，如 svelte、zod、@codemirror/view", "svelte")
await app.screenshot("tests/screens/08-deps-why.png")
await app.press("id:back")

await app.press("id:deps-digest")
await app.press("加载变更快照")
await app.screenshot("tests/screens/09-deps-digest.png")
await app.press("id:back")

await app.press("id:x-search")
await app.press("加载 X 动态")
await app.waitFor("text:/条动态/")
await app.type("搜索 X 动态正文与译文，空格分隔多关键词", "svelte")
await app.screenshot("tests/screens/10-x-search.png")
await app.press("id:back")

await app.press("id:x-top-authors")
await app.screenshot("tests/screens/11-x-top-authors.png")
await app.press("id:back")

await app.press("id:star-x-cross")
await app.screenshot("tests/screens/12-star-x-cross.png")
await app.press("id:back")

await app.press("id:tech-adoption")
await app.press("加载技术图谱")
await app.waitFor("text:/个技术/")
await app.type("技术名或项目名，如 svelte", "svelte")
await app.screenshot("tests/screens/13-tech-adoption.png")
await app.press("id:back")

await app.press("id:llm-mem-fit")
await app.waitFor("text:/合计/")
await app.screenshot("tests/screens/14-llm-mem-fit.png")
await app.press("id:back")

await app.press("id:github")
await app.waitFor("text:/已加载 \\d+ 个仓库/", { timeout: 30000 })
await app.screenshot("tests/screens/15-github-repos.png")

await app.press("Gaubee/gaubee.com")
await app.waitFor("text:/已加载 \\d+ 条提交/", { timeout: 30000 })
await app.screenshot("tests/screens/16-github-overview.png")

await app.press("id:github-tab-files")
await app.waitFor("text:/项/", { timeout: 30000 })
await app.screenshot("tests/screens/17-github-files.png")

await app.press("id:github-tab-issues")
await app.waitFor("text:/已加载 /", { timeout: 30000 })
await app.screenshot("tests/screens/18-github-issues.png")

await app.press("id:github-tab-edit")
await app.screenshot("tests/screens/19-github-edit.png")
STEPS
