# Tasks: spatial-room-experience-release

## 1. 翻页与排版（Owner 2026-12-16）

- [x] inline-start/inline-end 点击分区：横屏左右页、竖屏当前页 50/50、画布/覆盖层；拖选、链接、拖动不误翻
- [x] 纸叶脊线原点保弧长曲面（`page-leaf.ts`）、非对称节奏、双向 pivot 与正/反物理面映射，反向翻页动画落地
- [x] `page-leaf.test.ts`（9）与双向点击/反向翻页 E2E
- [x] 书籍三档密度重做：桌面 20/27（投影约 15.6 CSS px、约 30 行 × 30 字，约 900–1000 字/页）、平板 23/31、手机 36/46（390×844 实测 17.66 px ≥17）；收紧页边距/页眉页脚/段距；版面密度与 3 列杂志单测

## 2. 4 开杂志与文章年卷（Owner 追加）

- [x] 杂志 4 开 1440×2000 版心 3 列流式排版（`createMagazineLayoutSettings` + `layoutColumns`），单页阅读隐藏书籍封面/右页/书叶并使用深色封套；动态画布/覆盖层尺寸与原生 HTML-in-Canvas 渲染
- [x] 滚轮/触摸纵向拖动驱动相机沿列移动；列底继续滚动平滑移到下一列顶部（3 列后下一张第 1 列顶），反向同理；HUD 整页前进后退；诊断 `room-book-format/room-magazine-column/scroll`
- [x] `layoutBook` 三列/密度单测、`4开 magazine` E2E（滚动列 1→2 顶、3→换页）、手机投影 ≥17 px
- [x] 文章一年一本：`yearly-articles.ts`、`/articles/year/YYYY` SSG 年卷页、catalog `annuals`、3D 书架年卷、文章 canonical 解析到年卷章节、sitemap 收录；events 保持月刊（一月一本）；单测 2 + catalog 测试

## 3. 鸟与鸟岛

- [x] 程序化玄武岩双子鸟岛 + 远礁（高度场、程序岩纹、植被/鸟粪/沙滩、浪花环、灌木实例）
- [x] InstancedMesh 海鸟群（绕岛 26 + 近景 10 + 屋顶停栖 2 = 38 只；确定性轨道/侧倾/扑翼/滑翔）
- [x] 融入 ThreeWorld 更新与释放；软件档降低细分/植被并使用 Lambert；`data-room-birds/bird-islands/decor` 诊断

## 4. 钓鱼模拟

- [x] `fishing.ts` 状态机（idle/casting/waiting/bite/reeling/caught/escaped）、可注入 RNG、鱼种/尺寸/重量、等待/咬钩/重抛/逃脱/收竿；单测 4
- [x] 露台静态渔具（双竿架、两根鱼竿、渔具箱、水桶、抄网）按材质合并 draw call + 活动鱼竿/贝塞尔鱼线/浮漂/涟漪/渔获跃出动画
- [x] 引擎 `startFishing/toggleFishing/strikeFishing/cancelFishing`、后台独立推进、阅读条与快捷栏状态按钮（钓鱼/收竿/咬钩·提竿/收线中/已钓到/鱼跑了）、相机进入/恢复、`data-room-fishing*`
- [x] E2E：书架开始钓鱼→开书保持 reading→等待咬钩→提竿收获→收竿；诊断

## 5. 风铃物理与声音

- [x] `wind-chime-physics.ts` 2D 摆/阵风/阻尼/撞锤-管体冲量/冷却单测 4；`wind-chime-audio.ts` 非谐波金属棒合成音 + 五声调音单测 2；无外部音频文件
- [x] 檐下 7 管黄铜风铃 + 撞锤/风帆/细绳（按材质合并 draw call），物理驱动撞锤摆动；点击场景风铃/「轻摇风铃」施加冲量；声音开关、首次手势解锁、暂停/销毁释放
- [x] E2E：碰撞计数增长、声音开关 `on/off/on`，无控制台错误

## 6. 2D↔3D 深链与分享

- [x] `room-link.ts`：`view=3d` 大小写兼容、`page` 1 起始、`buildRoomShareUrl` 始终带 `view=3d`；单测 4
- [x] 文章/月刊/年卷 2D 页「在 3D 海景书房中阅读」入口；`reader-island.ts` 轻量控制器（click pushState、直开 `view=3d` 自动进入、popstate、锁滚动/inert 2D、退出恢复、仅进入时动态加载 spatial-room.js，不引入静态共享 chunk）
- [x] `spatial-room` 文章 overlay 模式：动态宿主/HUD、catalog 解析文章→年卷章节/事件→月刊、按 `page` 定位；分享/钓鱼/风铃/2D 退出/原生 HTML 书页均可用
- [x] 3D HUD「分享」：Web Share 优先、剪贴板/execCommand 回退、状态 toast、`data-room-share-url`；文章 overlay 沿用文章路由，书架→年卷/月刊 canonical + `?view=3d`
- [x] E2E：2D 按钮进入、`?view=3d`/`?view=3D` 直达文章年卷与月刊（magazine）、年卷路由、分享 URL、2D 退出恢复；reader island 不破坏 SSG/no-JS/性能契约

## 7. 验证与发布

- [x] 最终完整 `spatial-room.e2e.ts` 34 passed / 8 opt-in skipped（6.3m，最终构建）
- [x] 类型检查 0 errors / 3 既有 warning；Rust static-server 113/113；空间/阅读/catalog 相关单测 28 files / 171 passed
- [x] 生产构建预算：首页 HTML 48,211/51,200 B；单 CSS gzip 23,538/25,600 B；空间入口 gzip 7,416/8,192 B；递归 260,515/524,288 B
- [x] 原生 Chrome 硬件路径定向 E2E 4/4（原生 HTML 活页、4 开杂志、双向翻页、深链分享）
- [x] SSG E2E 76/76（74 + 2 启动屏测试修正后重跑）；视觉收据目录 `tests/jules-scratch/spatial-room/three-hawaii-final-2026-12-17`
- [x] 硬件 M6 Metal 复测：1440×900 DPR1.75、38 鸟 / 3 岛、`antialias=msaa`、60.2 fps、0 page errors
- [x] 提交（`201bc311` 所在发布链）、推送分支、rebase origin/main、快进推送 main（`201bc311`），`deploy-docker.yml` run `49854794242` 成功推送 GHCR + Docker Hub，watchtower 自动更新香港源站
- [x] 线上冒烟（2026-12-17 01:18 CST）：`/articles/year/2026` 200（93,603 B 含 3D 入口）、`/pages/article/articles/0061.5g6g-apps?view=3d` 200 且 3D overlay 打开 `/articles/year/2025`（137 页、原生/兼容后端）、`/events/month/2026-12` 200、`/reader/catalog.json` 含 `annuals`、`/reader/spatial-room.js` 200 no-cache；真实 Chrome Metal 生产页面 38 鸟/3 岛/`msaa`、分享 URL `https://gaubee.com/pages/article/articles/0061.5g6g-apps?view=3d`、0 page errors
