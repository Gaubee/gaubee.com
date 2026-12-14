# Tasks: event-first-reading-index

## 数据与纯逻辑

- [x] 1.1 `src/lib/reading/types.ts`：ReadingEntry / IndexEntry / EventKind / DayGroup
- [x] 1.2 `date.ts`：时区稳定 dateKey、UTC 格式化、星期、范围、加减
- [x] 1.3 `event-kind.ts`：x-daily / github-daily / x-archive / weekly / monthly / note
      分类与来源静态路径段
- [x] 1.4 `sort.ts`：日期降序 + 分类权重 + 序号 + stem 的全序
- [x] 1.5 `stream.ts`：最近 7 天 / 最多 14 条窗口、回退、按日分组
- [x] 1.6 `filter.ts`：collection / kind / tag AND 主题过滤
- [x] 1.7 `summary.ts` 可信原文摘要，剔除脚本/样式/X 归档结构块；
      `filter.ts` 的 `displayTags` 剔除结构标签后再截断
- [x] 1.8 `series.ts`：同源系列相邻条目
- [x] 1.9 `links.ts`：/events、/events/source/:source、/articles 分页路径
- [x] 1.10 单测：`src/lib/reading/*.test.ts`（8 个文件）
- [x] 1.11 验证：`pnpm exec vitest run --project server src/lib/reading`
      （53 项通过；连同 excerpt 新断言共 73 项通过。嵌套工作树触发的父级生成 tsconfig
      缺失已补齐，未修改项目配置；四时区 sanity 一致。最终聚焦验证覆盖 14 个文件、
      138 项全部通过，含预取、SW、图标、归档与 23 项交互/VT 行为测试。）

## 页面与路由

- [x] 2.1 `src/lib/server/reading-index.ts`：索引/分页/来源计数/首页数据
- [x] 2.2 首页 `/` 改为事件日期流 + 低位长文精选
- [x] 2.3 `/events` + `/events/page/N`
- [x] 2.4 `/events/source/:source` + 分页（真实静态路径，no-JS）
- [x] 2.5 `/articles` + `/articles/page/N`
- [x] 2.6 共享组件 SourcePill / EventEntry / EventStream / ArticleShelf /
      Pagination / IndexPage
- [x] 2.7 详情页 prev/next 改为同源系列 + 稳定排序
- [x] 2.8 样式代理接线：新 class 契约与组件事实对齐（同一工作树完成；
      reading.css 重写、轻页头、详情页去报纸装饰、阅读量度与交互状态）
- [x] 2.9 详情页顶部「返回事件/文章」真实链接（`data-reading-back`，reading.js 增强）
- [x] 2.10 sitemap 收录 /events、/articles、来源过滤与分页
- [x] 2.11 主线串行运行 build / check / focused unit：check 0 error（3 个既有 warning），
      完整 build 与最终增量构建成功；focused 14 文件/138 项通过。full unit 775/779 通过，
      4 个断言失败与 1 个 window 缺失拒绝已在独立干净基线复现；另一次 browser session
      timeout 单独记录，不计作通过。

## 追加阅读质感与交互（2026-12-14 Owner 反馈）

- [x] 4.1 报纸编辑层级与系统宋体标题，balance / pretty / strict line-break 等文字排版。
- [x] 4.2 普通、已访问、正文链接统一主题色；Lucide SVG 取代界面字体符号。
- [x] 4.3 图标与模板样式归公共阅读 CSS，首页 1 条样式、详情最多 2 条 `_app` CSS。
- [x] 4.4 阅读页首绘隐藏 LOGO 启动屏、页头稳定；真正工具 SPA 保留启动流程。
- [x] 4.5 ProgressiveBlur 三档阶梯与小型工具 frost，减少透明度 / 强制色 / 打印降级。
- [x] 4.6 有界公开文档意图预取（并发 2、最多 8）、慢网络/省流量/隐藏页守卫；SW v9 识别新主索引。
- [x] 4.7 归档年/月锚点、桌面 sticky 目录、移动原生 details、滚动位置高亮与最后短月边界。
- [x] 4.8 同步 head 双向 shared-title VT，精确 canonical 配对、finished/BFCache 清理、旧浏览器降级。
- [x] 4.9 Chrome 159 真实双向 VT 与预取 smoke：共享伪元素存在、header 无动画、临时名清理、hover 发请求且去重。
- [x] 4.10 最新内容基线最终冻结产物的 95 条 E2E：默认动效下 95/95 通过，含归档最后短月边界。
- [x] 4.13 发布复核修复：文章索引 sitemap lastmod 按 collection 取值；日报管道回填说明从摘要剔除，并有回归测试。
- [x] 4.11 桌面明暗首页/事件/归档导航及移动长文首屏、正文/代码/表格无页面溢出真实走查。
- [x] 4.12 移动长文滚动截图差异已跨引擎对照：Playwright Chromium 149 与 Chrome 159 在同一文章、viewport/scrollY 的 4 张图中均显示连续正文，纯黑像素 0%、最长纯背景横带 56px，无页面级横溢。IAB 单张空白合成帧跨引擎未复现，定位为浏览器截图/重绘工具异常，不是站点可复现问题；移动表格保留容器内横滑，需真实触摸可读第三列。

## 兼容与约束

- [x] 3.1 文章 href 保持 `/pages/article/<collection>/<stem>`
- [x] 3.2 `/pages`、归档、标签、raw markdown 不改
- [x] 3.3 不修改内容文件与私有内容
- [x] 3.4 数据代理未修改 ArticleHeader/Footer/Aside/Masthead/布局/CSS/static JS；
      这些由样式/交互代理在同一工作树按各自文件所有权接入
- [x] 3.5 所有新索引页面 prerender；无动态 SSR
- [x] 3.6 样式/交互接线：公共锚点 `ReaderSection` / `collectionHref` 收敛到 shared.ts；
      详情页唯一 h1 的 `view-transition-name: reading-title` 只在 reading.css 定义，
      x-archive.css 移除重复 block；`data-article-toc` / `data-read-progress` 钩子保留
- [x] 3.7 渐进迁移边界已写入 proposal §E：静态阅读路由事件优先，
      gaubeeOS `event-app` SPA 模型不变，不宣称双路统一完成
