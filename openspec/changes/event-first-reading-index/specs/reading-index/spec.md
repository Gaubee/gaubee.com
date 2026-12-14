# Spec: reading-index（事件优先日期流与独立索引）

## Requirements

### R1 事件分类

- 事件必须分为且仅分为：`note`（短评）、`weekly`（周报）、`monthly`（月报）、
  `github-daily`（GitHub 日报）、`x-daily`（X 日报）、`x-archive`（X 归档）。
- 文件名是优先依据：`x-daily-*`、`github-daily-*`、`x-archive-*`、
  `signals-weekly-*`、`signals-monthly-*`；title/tags 只作兜底。
- 周报/月报不得归入日报；`x-archive` 优先于 `x-daily` 匹配。
- 文章固定为 `article`，不参与事件分类。

### R2 日期稳定

- 日期 key 只取 ISO 字符串的 `YYYY-MM-DD`；格式化、星期、窗口加减使用 UTC。
- 禁止使用 `getFullYear()` / `getMonth()` / `getDate()` 等本地时区 getter
  决定日期分组或窗口边界。
- 无效日期排到列表末尾，不参与日期流分组。

### R3 稳定排序

- 全序：日期降序 → 同日分类权重（note < weekly < monthly <
  github-daily < x-daily < x-archive；文章最前）→ 文件名序号降序 → stem 码点降序。
- 排序不得修改输入数组；相同输入在任意构建环境产生相同顺序。

### R4 首页日期流

- `/` 主体展示事件，按自然日分组。
- 窗口：以最新内容日为锚点的最近 7 个自然日（含锚点当日），最多 14 条。
- 不得使用构建时刻作为锚点；窗口为空时允许回退到最新 N 条并在文案上标明。
- 长文只作为低位精选（侧栏 `article-shelf`），不得占据事件流主体。
- 页面必须 SSG 直出，no-JS 可完整阅读；生产不 hydration。

### R5 索引与来源过滤

- `/events`、`/articles` 是新的主索引；文章详情 href 保持
  `/pages/article/<collection>/<stem>`。
- 分页路径：`/events/page/N`、`/articles/page/N`；第 1 页不带 `page` 段。
- 事件来源过滤使用真实静态路径：`/events/source/:source`，分页
  `/events/source/:source/page/N`；`:source` ∈
  `notes|x|github|weekly|monthly|archive`。
- 所有索引页 `prerender = true`，由 `entries()` 枚举；禁止为参数新增动态 SSR。
- 过滤、分页导航必须是可抓取的 `<a href>`，no-JS 可用。
- `/events`、`/articles` 及来源/分页静态路径必须进入 sitemap。
- 详情页提供回同 collection 主索引的真实链接，并带 `data-reading-back`。
  只有当前为详情、没有 hash 且未发生过 hashchange、referrer 为同源同 collection
  静态索引且历史可后退时才使用 history.back；其它情况及 no-JS 均按 href 跳转。

### R6 摘要

- 摘要只来自原文或 frontmatter `preview`，不得由 AI 生成或补写。
- 必须剔除：HTML 注释/标签、脚本/样式/noscript、图片/表格结构、
  X 归档原文段/计数条/语言切换、报告管道自我说明行。
- 清洗后无可信正文时返回空串，页面不显示编造的导读。
- 列表条目的标签展示必须先剔除 `event/article/signals/x/github/x-archive/weekly/monthly`
  等结构标签，再按上限截断；只剩结构标签时不渲染标签行。

### R7 详情页相邻内容

- 上一篇/下一篇必须在同一来源系列内：文章 vs 文章；事件按 R1 的分类各自成系列。
- 系列内使用 R3 全序；同日期/同序号不得出现不确定顺序。
- 相关阅读保持标签重叠优先，同日/同分时使用 R3 稳定排序兜底。

### R8 兼容边界

- `/pages` 全部内容时间流、分页、归档、标签、raw markdown、canonical 不变。
- 内容文件与私有内容不改；不新增运行时依赖或客户端框架 hydration。
- 数据代理不直接改 ArticleHeader / ArticleFooter / ArticleAside / Masthead /
  阅读布局 / CSS / static JS；样式与交互代理在同一变更内按各自文件所有权接入。
- 跨代理共享契约（`ReaderSection`、`collectionHref`、`kindLabel`）收敛在
  `src/lib/components/reading/shared.ts`；详情页唯一 h1 的
  `view-transition-name: reading-title` 只在公共 `reading.css` 定义。

### R9 渐进迁移与验证边界

- 本次迁移只覆盖静态阅读路由（`/`、`/events`、`/articles`、`/pages/**`）；
  gaubeeOS 的 `event-app` SPA 模型保持不变，不得宣称静态阅读站与 SPA
  「双路统一」已完成。
- 首页事实来源是 events 主源 + 按自然日分组；文章只作低位精选。
- 构建/验证需串行并使用受限 Node heap 与 `VIPS_CONCURRENCY=1`，不得并发叠加多个 build。
- Check 和 focused unit 结果、baseline 对照、E2E / 视觉实测分别记录；既有全量单测失败
  只有在干净 baseline 复现后才可标为非回归，任何未实测的视觉路径不得提前勾选。

### R10 意图预取与即时反馈

- 预取仅覆盖同源公开阅读文档，不抓取工具、鉴权、API、下载、raw、查询态或当前文档。
- 对鼠标停留、键盘焦点、按下链接等明确意图渐进增强；去重、并发和总请求有界，
  省流量／慢网络／隐藏页面不进行投机请求。不得劫持导航或等待预取完成才响应点击。
- 阅读层保留 SSG / no hydration，预取脚本独立且 ≤2 KiB gzip，不提前加载搜索索引。

### R11 叠层、图标与品牌稳定

- ProgressiveBlur 只用于页头或目录边缘等重叠区域，渐变遮罩与多档模糊建立过渡，
  不模糊正文；装饰层 pointer-events:none，不遮挡焦点或可点击控件。
- 模糊按项目亮／暗 contrast、brightness 标准搭配；不支持效果、减少透明度、
  forced-colors 和打印时退回可读的纸面，不以 WebGL/React 依赖支撑基础阅读。
- 导航与操作使用规范 SVG 图标，图标 aria-hidden，语义由文字或明确 aria-label 提供；
  不修改正文原始标点、引用或作者内容。
- 阅读页从首次绘制起不显示 LOGO 启动屏，不等待媒体 load 后再退场；品牌与页头在
  导航中保持稳定，不参与缩放、飞行或重新登场。内容转场仅短暂、可降级的淡入。

### R12 重度阅读排版与长归档导航

- 保留报纸的编辑秩序：明确的刊头、日期与栏目层级、受控栏宽及细分隔，
  不以厚框、假版次或泛化圆角卡片代替排版。正文不可因多栏而分割阅读顺序。
- 标题使用 balance、正文 pretty/严格中文断行等渐进排版能力，并为不支持的浏览器
  保留自然断行；西文、代码、长链接、表格分别处理，不靠全局 break-all 或强制两端对齐。
- 阅读容器的普通／已访问链接均有明确的主题色或继承色，不出现漏样式的浏览器蓝色。
- 归档保留全量内容与旧 canonical，按 UTC 年/月生成稳定 `year-YYYY`、`month-YYYY-MM`
  锚点；桌面提供可滚动年/月目录，移动提供原生 details 目录，禁用 JS 仍能定位。
- 归档滚动高亮为渐进增强，当前年/月用 aria-current=location；锚点落点不得被页头遮挡。
- 共享标题转场必须覆盖列表→详情和详情→原列表，唯一命名并在快照结束/BFCache 清理；
  无关内容间不把标题强行匹配，品牌与页头保持固定参照。API 不支持或减少动态时降级。
- 验收需含真实浏览器的桌面与移动代表路径；异常截图/滚动帧须记录并调查，不因 DOM 断言
  或后续一次正常帧而直接忽略。

## Scenarios

### S1 首页窗口

给定最新事件日期为 2026-12-12 且 12-01～12-12 每日一条，
当构建首页时，日期流只包含 12-06～12-12 的 7 条，锚点为 12-12。

### S2 分类隔离

给定 2026-12-08 同时存在 `github-daily`、`x-daily`、`note`，
当读者在 X 日报详情页点「上一篇/下一篇」时，只会在 X 日报系列内移动。

### S3 来源过滤 no-JS

给定禁用 JavaScript 的浏览器，访问 `/events/source/weekly`，
页面仍显示周报列表与分页链接；分页链接指向
`/events/source/weekly/page/2`。

### S4 摘要可信

给定一条 X 归档事件包含 `x-arch-meta` 计数条、`x-arch-orig` 原文与
`x-arch-trans` 译文，索引摘要只出现译文正文，不出现原文、计数条或「原推文」。
