# Change: 事件优先日期流与独立事件/文章索引

## Why

2026-12 报纸式头版把「最新长文」放在头条，但站点真正高频更新的是 events
（1481 条，其中 X/GitHub 日报与 X 归档占绝大多数）。读者打开首页应先看到
「最近发生了什么」，长文作为低位精选；同时需要不依赖 JS、可被搜索引擎发现的
独立 /events 与 /articles 主索引。

前轮诊断确认 events 不是同质的「日报」：

- X 日报（`x-daily-*`）
- GitHub 日报（`github-daily-*`）
- X 历史归档（`x-archive-*`）
- 周报（`signals-weekly-*`）
- 月报（`signals-monthly-*`）
- 不属于以上报告系列的短评 `note`

周报/月报必须独立，不能归入日报；X 归档也不是日报。私有内容（body 中提及的
私有仓/私有提交）保持原样，不进入任何新的发布过滤逻辑。

## What Changes

### A. 共享纯逻辑 `src/lib/reading/`

- 时区稳定日期：只取 ISO 的 `YYYY-MM-DD`，格式化/星期/窗口计算一律 UTC，
  禁止本地时区 getter，避免构建机时区导致跨日。
- 事件分类：文件名优先、title/tags 兜底；周报/月报独立。
- 稳定排序：日期降序 → 同日分类权重 → 文件名序号降序 → stem 码点降序。
- 日期流窗口：最近 7 个自然日（含锚点）、最多 14 条；锚点默认最新内容日；
  窗口为空时回退最新 N 条，避免断更后首页空掉。
- 主题过滤：collection / 事件分类 / 标签 AND 组合。
- 可信摘要：只清洗原文或 frontmatter preview，不生成导读；剔除脚本/样式/
  X 归档原文段、计数条、报告管道说明等结构标签。
- 同源系列：详情页上一篇/下一篇只在同一系列内跳转。
- 分页/路径算术：/events、/events/source/:source、/articles 的真实静态路径。

### B. 路由与页面

- `/` 改为事件优先日期流：`stream-home / stream-intro / stream-layout /
stream-feed / day-group / day-heading / event-entry / stream-sidebar /
article-shelf / shelf-entry / source-pill`。长文只出现在侧栏低位精选。
- 新增 `/events` 与 `/events/page/N`（全部事件，40/页）。
- 新增 `/events/source/:source` 与分页（x / github / weekly / monthly /
  notes / archive）；全部为 `prerender = true` 的真实静态路径，no-JS 可用，
  不使用动态 SSR。
- 新增 `/articles` 与 `/articles/page/N`（20/页）。
- 文章详情 href 继续 `/pages/article/<collection>/<stem>`；`/pages` 全部内容、
  归档、标签、raw markdown 等旧链接保持可访问。
- 详情页 `+page.server.ts` 的 prev/next 改为同源系列 + 稳定排序。

### C. 非目标

- 不迁移文章 canonical，不改 `/pages` 分页 URL。
- 数据代理不直接改 ArticleHeader / ArticleFooter / ArticleAside / Masthead /
  阅读布局 / CSS / static JS；这些文件由样式与交互代理在同一工作树按各自所有权接入
  （见 D）。
- 不新增运行时依赖，不引入客户端 hydration。
- 不改内容文件，不做私有内容过滤/重写。

### D. 样式与交互接线（样式/交互代理补记，2026-12-14）

- `src/lib/styles/reading.css` 重写为现代报纸编辑系统：暖白纸面、近黑正文、朱红强调，
  通过刊头/日期层级、宋体标题、受控版心、细规则线与留白建立刊物气质；删除厚外框、
  假版次/SECTION/全文完等多余拟物符号和首字下沉，而非抹掉纸媒的编辑秩序。
- 轻页头：桌面 72px 单行；移动两行 56 + 48 = 104px（≤130px）。导航固定为
  事件 / 文章 / 归档 / 关于 + 搜索入口；详情页按 collection 高亮事件或文章。
- 首页事件流按数据代理契约接线：`stream-home / stream-intro(-kicker/-lede/-links) /
stream-layout / stream-feed / day-group / day-heading / event-list / event-entry /
event-meta / event-title / event-excerpt / event-open / event-tags / source-pill /
stream-sidebar / article-shelf / shelf-entry / source-count / stream-more`。
- `/events`、`/articles` 索引接线：`index-page / index-intro / index-filters /
source-pill / index-list / index-empty / pagination`。
- 详情页去掉重复刊头、版次、SECTION、全文完与编辑器入口；标题保持大字号，
  正文 17–18px / 1.8、约 34–38 汉字量度、左对齐、取消强制首行缩进与首字下沉。
- 目录 ≥3 节才渲染（`data-article-toc` 钩子保留）；尾注按同系列显示
  更早/更新文章或事件；侧栏重复的统计与前后篇移除。
- 原生跨文档 VT：同步 head 脚本 `reading-transitions.js` 负责精确列表↔详情标题配对，
  唯一 h1 使用公共 `reading-title`，页头独立 `reader-header` 不动画，内容短淡变；
  详情↔详情不强行配对标题，finished / BFCache 清理临时命名。减少动态与已复现冻结的
  Chromium 149 及更旧版本安全降级；降级样式在 DOM ready 后保持最终级联优先级。
- 预取独立 `reading-prefetch.js`：公开阅读文档白名单、意图触发、并发 2/最多 8 项、
  省流量/慢网络/隐藏页降级。归档专用 `reading-archive.js` 仅处理年/月目录高亮。
- 规范 Lucide SVG 直接 SSG 输出，图标间距归公共 CSS，不为图标新增样式请求。
- ProgressiveBlur 在叠层边缘用 2/5/10px 遮罩阶梯；小型搜索/外观工具采用原生 frost，
  不引入 React/WebGL LiquidGlass 依赖，不模糊正文。
- 阅读页 meta `gaubee-reader` 确保启动屏从首次绘制隐藏，LOGO 不随每次导航重登场；
  真正的 gaubeeOS 工具 SPA 保留启动屏。
- 阅读 CSS 维持 ≤25KiB gzip；reading.js ≤5KiB，prefetch/VT 各 ≤2KiB，归档脚本 ≤1KiB。

### E. 渐进迁移边界（诚实记录）

- 本次只把**静态阅读路由**（`/`、`/events`、`/articles`、`/pages/**`）切到
  事件优先模型。根 OpenSpec 的 `event-app` 仍是 **gaubeeOS SPA 模型**，
  未与静态阅读站合并成双路统一；不宣称双路统一完成。
- 首页目录/日期流的事实来源是 events 主源 + 按自然日分组；文章只作低位精选。
- 文章详情 URL 继续 `/pages/article/<collection>/<stem>`；旧 `/pages` 全量流、
  归档、标签、搜索、raw markdown 全部保留。
- 主线以受限内存和单并发串行验证：`pnpm check` 0 errors（3 个既有 warning），
  14 个 focused server test files / 138 tests 通过；标准完整 build 成功。
- 全量 unit 的 4 条既有断言失败与 1 个 `window is not defined` 拒绝已在干净
  `78793b41` baseline worktree 原样复现；不归因本次改版，也未把全量 suite 报成通过。
- 默认动效最终 95 条 E2E 全部通过；Chrome 159 实测双向共享标题伪元素和页头零动画，
  finished 后临时名清理，预取请求/去重通过。移动长文第二屏视觉补验仍在进行，不提前标记。

## Impact

- 新增：`src/lib/reading/**`（纯逻辑 + 单测）、`src/lib/server/reading-index.ts`、
  `src/lib/components/pages/{EventEntry,EventStream,ArticleShelf,Pagination,IndexPage,SourcePill}.svelte`、
  `src/routes/(reader)/events/**`、`src/routes/(reader)/articles/**`。
- 修改：`src/routes/(reader)/+page.server.ts`、`+page.svelte`、
  `src/routes/(reader)/pages/article/[collection]/[stem]/+page.server.ts`、
  `src/routes/(reader)/pages/article/[collection]/[stem]/+page.svelte`（返回索引条）、
  `src/routes/sitemap.xml/+server.ts`（收录新索引与来源分页）。
- 样式/交互代理修改：`src/lib/styles/reading.css`（重写）、
  `src/lib/styles/x-archive.css`（移除重复 view-transition）、
  `src/lib/components/reading/{Masthead,ArticleHeader,ArticleFooter,ArticleAside,MastheadFooter,ThemeToggle,Toc}.svelte`、
  `shared.ts`、`src/routes/(reader)/+layout.svelte`、`static/reading.js`。
- 不变：内容管道、搜索索引、Worker、部署链路、`/pages` 既有页面、
  gaubeeOS `event-app` SPA 模型。
