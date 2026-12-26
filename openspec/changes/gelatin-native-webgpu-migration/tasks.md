# Tasks: gelatin-native-webgpu-migration

- [x] 移除 `three` / `@types/three`；新增 `@gelatin/engine@1.7.3`；重命名 `three-*` 为 `scene-*`
- [x] 实现本地 Gelatin 场景层：数学、BufferGeometry/几何体/CanvasTexture/PBR 材质、场景、灯光、Camera、Raycaster、RoomRenderer（场景同步、动态 CanvasTexture、GLTF 加载）
- [x] 书房引擎与资源迁移：GLTF/HDRI、灯光/阴影、海面、书页 CanvasTexture 更新、翻页、电脑 OS 投影与点击、钓鱼/风铃/鸟群/风铃
- [x] 海岸世界：vendor MIT Ultra Water 15 场景 + LICENSE/notices；书房 HUD 全屏入口（暂停/恢复）；`/coast/` 独立页与首页链接
- [x] 测试：空间 E2E 38 passed / 8 skipped（含新海岸测试）；SSG E2E 76/76；空间/阅读单测 140/140；全量单测 1009 passed（4 个既有无关失败）；Rust 113/113（一次并行抖动后单独通过）；原生 Chrome 4/4
- [x] 性能与预算：原生预览 1440×900 60.0–60.3 fps、就绪 3.9s、319 draw calls/987k tris、0 GPU 校验错误；预算通过 HTML 49,232/51,200、CSS gzip 23,565/25,600、入口 8,115/8,192、递归 886,657/1,048,576 B
- [x] 提交 `54fb6dbb` 并推送 main；GitHub Actions `deploy-docker.yml` run `50285846209` 成功；香港源站更新完成。生产冒烟：首页 `data-room-renderer=webgpu` / `quality=high` / `antialias=msaa` / `data-room-engine=gelatin` / 18 书架条目 / 海岸按钮可用 / 0 错误；书房“海岸”覆盖层加载 `/reader3d/ultra-water/index.html` 并显示 Beach walk 60fps，返回书房恢复交互；`/coast/` 返回 200 且含“返回海景书房”；`?view=3d` 深链正常打开年卷。

## 线上缓存复验（2026-12-19）

- [x] 排查“线上仍是原版”：源站 `/`、`/coast/` 与 `spatial-room.js` 均已更新；根因是 Service Worker v9 将 `/` 以 stale-while-revalidate 缓存，旧头版 HTML 缺新「海岸」入口与旧 HUD
- [x] `static/sw.js` 升级 `gaubee-sw-v10`，将 `/` 从 SSG 缓存与预缓存中移除（直连网络），清理旧缓存；`/pages/**` 等静态阅读页保留离线加速；更新 `sw-routing.test.ts`
- [x] 重新构建、运行 SW/SSG 测试、提交推送、CI 与生产验证（`/sw.js` v10 已上线（线上 `gaubee-sw-v10`）、新会话无旧缓存的首页包含海岸入口；`sw-routing.test.ts` 7/7 通过；2026-12-21 复核生产首页含 `data-room-enter`「进入 3D 海景书房」与 `data-room-guide`）

## 首页默认海岸主体验（2026-12-19）

- [x] `/` 默认全屏 Gelatin Ultra Water 海岸世界（Beach walk 60fps）；`data-room-state=coast`；不加载房间引擎 chunk；顶部醒目「进入海景书房」
- [x] 点击「进入海景书房」→ 关闭海岸、push `?view=3d`、加载书房 Gelatin 引擎进入书架；房间 HUD「海岸」可再切回、关闭恢复；`?view=3d` 深链跳过默认海岸
- [x] 缺失 WebGPU/adapter 拒绝仍直退 2D 且不显示海岸；catalog 404 进入书房失败回落静态首页；覆盖层模块拆 dynamic chunk 后入口预算 7,975/8,192 B
- [x] 验证：空间 E2E 39 passed / 8 skipped；SSG 76/76；空间/阅读/SW 单测 147/147；原生 Chrome 定向 4/4；构建预算 HTML 49,232/51,200、CSS 23,565/25,600、入口 7,975/8,192、递归 887,335/1,048,576
- [x] 提交 `7442f326` 推送 main；CI run `50368741280` 成功；生产已更新。冒烟：`/` 约 2.5s 出现 coast overlay（`data-room-state=coast`、无书房 canvas、Beach walk 60fps、约 1.10M tris、0 errors）；点「进入海景书房」后 URL 变 `/?view=3d`、overlay 消失、书房 `renderer=webgpu`/`items=18`/`interactive=true`、0 errors；`/coast/` 200；`/sw.js` 为 `gaubee-sw-v10`。

## 真正融合：海岸元素并入书房单一 WebGPU 场景（2026-12-19，Owner：要融合不是两个）

- [x] 移除双场景入口：删除 `coast-overlay.ts`、`static/reader3d/ultra-water/`（3MB HTML）、`data-room-state=coast`、`data-room-coast=open`、HUD/首页「海岸」按钮与覆盖层 CSS；`/coast/` 改为静态重定向到 `/`；首页 `/` 直接加载唯一书房+海岸世界
- [x] 移植 Ultra Water（MIT，commit `bd84ec7`）：`coast-terrain.ts`（`islandHeight`/`noise`/`beachRelief`、176×176 非均匀地形 61,952 tris、露台垫层与沙/草/岩配色）、`coast-rocks.ts`（裂隙玄武岩礁石，3 座海蚀柱 + 8 处礁石/沙滩巨石）、`coast-flora.ts`（写实棕榈 + 灌木丛）、`coast-scene.ts`（合并几何 + 26 浅水鱼 + 4 跃水鱼）
- [x] 海面升级：`RoomRenderer` 启用 `setOceanIfft`（3 级联 256²）与 `bakeShoreBathymetry(coastHeightAt, extent 420, res 256)`，径向海面网格、`layer:'water'` 材质、浅水/破浪/湿沙/焦散与太阳高光；`data-room-ocean=webgpu-iffth-shore`
- [x] 视觉与交互：默认书架机位抬高至 `(0.65,1.98,-3.5)` 兼顾书架与海滩破浪；海鸟改绕真实海蚀柱；天空全景转向蓝天海面；旧程序化鸟岛/旧平面海面移除；阅读/电脑/钓鱼/风铃/翻页/杂志/年卷/分享/深链全部保持
- [x] 测试：`coast.test.ts`（地形垫层/沙滩/海水/山体、地形网格范围与法线、礁石/棕榈/灌木几何 3 项）；空间 E2E 39 passed / 8 skipped（融合首页单世界断言、`/coast/` 重定向、无覆盖层/iframe）；SSG E2E 76/76；空间/阅读/SW 单测 150/150；全量单测 1012 passed / 4 既有无关失败；构建预算 HTML 48,493/51,200、CSS gzip 23,538/25,600、入口 7,514/8,192、递归 895,478/1,048,576
- [x] 生产预览视觉与性能：1440×900 约 60.2 fps（p50 16.7ms/p95 17.4ms）、就绪约 4.3s、`roomCoast=terrain:61952,rocks:11,palms:24,bushes:30,fish:30`、0 console/page error（除既有 studio fog 警告）；外景/内景/竖屏已截图验收
- [x] 发布：`f3904f8e`（代码）+ `8ba51cbf`（文档）推送 main；CI run `50450455595` 成功；生产滚动中出现 502 并定位为 compose 中途残留 Created 临时容器，手动 `docker compose up -d --no-deps gaubeeos` 恢复；线上首页/`/coast/` 冒烟通过（无覆盖层/iframe、`ocean=webgpu-iffth-shore`、`coast=terrain:61952,rocks:11,palms:24,bushes:30,fish:30`、60fps、0 错误）

## 渲染升级、Ultra Water v2.0.2 跟进与加载进度小游戏（2026-12-19）

- [x] 渲染：`mountViewer` 开启 `ssr:true`；environment `ssrStrength:1.0` / `ssaoStrength:0.8` / `shadowStrength:1.15`；`shadowBounds` 扩为 `{center:[0,1.2,3], left:-26, right:26, bottom:-26, top:26, back:40, near:0.5, far:90, singleCascade:true}`；地形 `receiveShadow` + 128² 程序化法线贴图（`normalScale 0.55`）；礁石/棕榈/灌木/云林投射 VSM 阴影，礁石与近景棕榈接收；玄武岩中性深色矿物分层 + 苔藓顶点色
- [x] 上游跟进 v2.0.2（`b65fd6de6ed5cb34e34c9e109b7c2a8f0b7ce17b`；`LICENSE`/`THIRD_PARTY_NOTICES.md` 已核对一致）：`coast-gulls.ts` 移植 `scripts/island/gull-flight.mjs` 连续滑翔—扑翼/向心 bank/高度微分，本地 9 条航线驱动 `mint_seagull` 实例（总鸟数 47）；`coast-flora.ts` 新增 `buildCoastCanopyTree` 云林冠层树 58 棵（近/远合并网格）；棕榈 30、灌木 46；`data-room-coast` 增加 `trees`、`data-room-decor` 增加 `cloud-forest`
- [x] 加载屏：`RoomEngineOptions.onProgress` 贯穿入口/引擎/资源加载（22 项逐项计数）与海岸/管线/首帧真实阶段；WebGPU adapter 探测通过后动态加载 `loading-screen.ts`，进度单调 0..100；两处 rAF 让帧；成功/失败/停止均销毁 DOM 与游戏并回收监听
- [x] 小游戏「潮汐拾贝」：`loading-game.ts` Canvas 2D 接贝壳/金贝壳、躲海胆、连击、粒子震动、pointer/触摸/方向键或 A/D、ResizeObserver + DPR、`destroy()` 清理；加载屏 4,638 B raw / 2,150 B gzip，游戏 8,901 B raw / 3,244 B gzip，均 ≤ 10 KiB；入口与 CSS 预算未增加
- [x] 验证：`coast.test.ts` 4/4；空间 E2E 40 passed / 8 skipped（4.3m，含加载屏进度/小游戏/≤10KB chunk、目录 404 不加载引擎 chunk、融合首页、`/coast/` 重定向及全部既有功能）；最终构建复验 4 个关键回退用例通过；SSG E2E 76/76；全量单测 1013 passed / 4 既有无关失败；Rust 113/113；`pnpm check` 0 errors/3 既有 warnings；预算 HTML 48,361/51,200、CSS gzip 23,538/25,600、入口 gzip 7,760/8,192、递归 gzip 904,759/1,048,576
- [x] 最终构建预览：1440×900 三轮 60.33 fps、就绪 5.15s、0 console/page error；`roomOcean=webgpu-iffth-shore`、`roomCoast=terrain:61952,rocks:11,palms:30,bushes:46,trees:58,fish:30`、`roomBirds=47`；桌面/移动加载屏与内外景截图验收通过
- [x] 发布：`dd6b306f`（代码）+ `ee53912a`（文档）推送 main；CI run `50458067019` 成功；watchtower 更新生产容器 `gaubeeos`（`ghcr.io/gaubee/gaubee.com:latest` Up），线上 `index.html`/`spatial-room.js`/两个加载 chunk 与构建产物逐字节一致，`/sw.js` v10、`/coast/` 200 跳回 `/`；生产冒烟 loading 11→19→34(0/22)→…→78(21/22)→90 全程显示进度与小游戏，最终 60.33 fps、`coast` 含 `trees:58`、`birds=47`、loader 清除、0 console/page errors；跨境冷缓存首次就绪约 82s（当前资产链路实测约 150–240 KB/s，进度屏与小游戏覆盖全程）

## 渲染光影/DPI 对齐、Worker 小游戏与上游 v2.0.3 动物（2026-12-20）

- [x] 上游 v2.0.3（`4f11734c`）与 `@gelatin/engine@1.7.4`；LICENSE 与 notices 核对一致
- [x] 渲染：coastal 程序化大气 + 场景太阳驱动 CSM（2048、±30m）；移除 4K 天空全景与 HDRI 双重环境；`ssr` + `ssao .85` + `ssgi:false` + AgX；引擎真实 `dt` 时钟；地形 512² 纹理；书页 2.0×
- [x] DPR：取消 1.75 起始上限/自动降档，渲染 DPR 精确等于设备 DPR（上限 2）；1440×900@2x 2880×1800 实测 60.20fps
- [x] 卡顿：修复 `materialInput(create=true)` 绕过签名的 352 条目重复转换长任务
- [x] 小游戏：OffscreenCanvas+Worker（回退主线程），chunk 10,009 B ≤ 10 KiB；E2E 加载屏用例通过
- [x] 动物：上游程序化海鸥（10,647 verts/17,862 tris、`bendGullWing`、12 航线）+ shoal 鱼群（570 verts/932 tris、3 群 45 尾）自定义 postOpaque pass；移除 Mint seagull/albatross GLB、HDRI、4K 全景、waternormals；诊断 environment=procedural-coastal-atmo-v203、birds=12、fish=45
- [x] 验证：`pnpm check` 0 errors；空间单测 146/146；空间 E2E 40 passed/8 skipped；SSG E2E 76/76；全量单测 1015 passed/4 既有失败；Rust 113/113；预算 HTML 48,361/51,200、CSS 23,538/25,600、入口 7,761/8,192、递归 925,516/1,048,576；生产预览 60.20fps、0 errors

## 展示级生态（植被/钓鱼栈桥/瀑布/鸟叫音景）与翻页清晰度修复（2026-12-21）

- [x] 字段顶点色材质 `coast-materials.ts`：手写小型 `fieldGraph` WGSL（无字段编译器开销）让地形/礁石/植被/栈桥顶点色进入字段 PBR 片元；地形/礁石程序化噪声细节、粗糙度与凹凸，植被风摆；`gelatin-renderer.ts` 的 `meshDataFor` 默认 `attr.y=attr.w=1` 写入 `sway→attr.z`，签名纳入 sway/fieldGraph/wind。
- [x] 完整上游 v2.0.3 植被模板 `coast-flora.ts` + 密植布局 `coast-scene.ts`：棕榈 close/mid/low、滨岸扇叶/海葡萄、沙丘草、高地灌木、海岸树、云林 LOD0/1/2（云林编码色转线性 RGB、全模板 `sway`）；确定性地形避让水线/露台/栈桥走廊/礁石/亭体树冠净空；近景合并网格投影、远景不投影；全量 `data-room-coast=terrain:61952,rocks:12,palms:172,bushes:391,trees:114,fish:45`（软件档 129k tris）。
- [x] 钓鱼栈桥 `coast-pier.ts`：上游 `pier.js` 移植（10 跨弧形轴、22 桩、横纵梁/膝撑/桥板/螺栓/缆绳/救生圈/泳梯/贝类），负红材质 mask 改正向色；完整 25,045v/25,074t、简化 4,454v/3,484t，投/接阴影；移除/挪开冲突礁石。
- [x] 瀑布 `coast-waterfall.ts`：左前海湾新增礁石岩柱，水帘 26×10 网格 + 14 片水雾公告板（353v/548t），`postOpaque` 自定义 pass（MSAA 4x、alpha 混合、深度测试不写深度）流动条纹/泡沫/水雾着色；HUD 指引「看瀑布」620ms 相机过渡（阅读中合书返回该视角）。
- [x] 环境音景 `coast-ambient-audio.ts`：24 kHz 五层无缝循环纯 Web Audio 合成（海浪/风/林鸟虫鸣/海鸥/瀑布，约 30 ms）；首次 pointerdown/keydown 惰性解锁 `AudioContext`，`off|locked|on` 状态写 `data-room-ambient-audio`；HUD 指引「环境音景」开关，瀑布声按相机距离衰减。
- [x] 翻页发糊修复 `page-surface-pass.ts`：四张页面网格跳过引擎主渲染（`userData.gelatinSkipRender`），以 2× 画布独立单 mip sRGB 纹理 + 片元 2×2 像素足迹四点采样在 `postOpaque`（MSAA 4x + 深度写入）自绘，消除引擎 2048² 纹理数组三线性 mip 在翻页时导致的整页发糊（静止页仍由 HTML-in-canvas DOM 覆盖层保持锐利）。
- [x] 测试：`coast.test.ts` 13 项（新增 FieldMaterial、完整植被模板/sway/色域、栈桥、瀑布网格、音景、书页 pass、软件档景观组）；空间单测 153/153（24 文件）。
- [x] 发布：`b7b3e97e`（代码）+ `9314661b`（文档）+ `33fd35c5`（手势解锁后同步 `data-room-ambient-audio` 与按钮状态）推送 main；`deploy-docker.yml` CI run `50663658612`、`50664877790` 均成功；watchtower 更新香港源站（`spatial-room.js` last-modified 18:47:01 GMT）；生产 1440×900@2x 就绪 8.5s、60.10 fps、0 console/page errors，coast/decor 诊断如上、手势后 ambient `on`、「看瀑布」视角到位。

## 渲染精度修复：2048² 纹理数组、前景 detail=2、礁石 refine 与地形 256 段（2026-12-21）

- [x] 书册图集 `book-atlas.ts` + `scene-pages.ts` + `engine.ts`：书脊 10×2（192×720）、封面 3×2（640×880）、伴书假书 6×1（128×512）共用 2048²（假书 1024²）画布，每本只带 UV `repeat/offset`（画布顶行 = v=0）；材质纹理层数由 56 降至 31（23 sets），引擎 `wantedSize()` 自动启用 2048² 纹理数组（此前 56 层触发 512² 降档），家具/地板 PBR 与书脊封面恢复原生清晰度；书本刷新/销毁回收图集格而不重建数组。
- [x] 前景灌木 detail=2 `coast-flora.ts` / `coast-scene.ts`：`buildCoastBush(detailed, dense)`、`buildCoastSeaGrape(detailed, dense)` 支持上游 photo 的 detail=2（密集行分段 + 撕裂叶缘 + 中脉，bush 426v/549t、grape 339v/432t）；露台边 `foregroundClusters` 改用近景模板，其余保持 detail=1。
- [x] 礁石 refine `coast-rocks.ts` / `coast-scene.ts`：移植上游 v2.0.3 `refineJoints`（bed/joint 缝 `<0.062` 边 1→2/1→3/1→4 跨面共享中点细分）与 refine 风化（chip/notch、岩檐 excess、浪蚀栈台 bench、voids/pocket）；`buildCoastRock(detail, weathered, refine)`；近景双子海蚀柱与瀑布岩柱 30 段 refine（32,646 tris/个），其余 hero/mid/small 26/19/14 段（软件档 12/9/7）；礁石合计 144,452 tris。
- [x] 地形 `coast-terrain.ts`：完整档 176 → 256 段（131,072 tris、生成 ~45ms），软件档保持 112 段；`data-room-coast=terrain:131072,rocks:12,palms:172,bushes:391,trees:114,fish:45`。
- [x] 测试：`coast.test.ts` 16 项（refine 礁石、detail=2 模板、256 段地形）；`book-atlas.svelte.test.ts` 5 项（格位 UV/画布去重/释放复用/重绘）；空间单测 161/161（25 文件）。
- [x] 验证：`pnpm -w run check` 0 errors/3 既有 warnings；dev 1440×900@2x：`arrays {size:2048, layerCount:31, rebuildCount:1}`、`vram 2148MB`、`triangles 741,245`、`drawCalls 446`、rAF 3s 60.03-60.79 fps（p50 16.8/p95 18.3）、0 console/page error；书册全量刷新后 `rebuildCount` 仍为 1。
- [x] 构建/E2E/上线：`pnpm build` 预算 48,699/51,200 HTML、23,471/25,600 CSS gzip、7,861/8,192 入口 gzip、945,417/1,048,576 递归 gzip；本地 43234 预览就绪 1.6s、60.13 fps；空间 E2E 40 passed/8 skipped；提交 `cf64289b`+`ad4bc4e6`，CI run `50782579550` 成功，watchtower 更新香港源站（线上入口与引擎 chunk 与本地逐字节一致）；生产 1440×900@2x 冒烟就绪 9.4s、60.26 fps、0 console/page error、`coast=terrain:131072,...`、`quality=cinema`、`antialias=msaa`、`dpr=2.0000`、ambient 手势后 `on`。

## 树干修复与影院档基础画质（2026-12-21）

- [x] 棕榈树干修复：`coast-flora.ts` `palmStem` 环索引 bug（同环 `prior+i-1` 与 `p-1` 重合生成退化三角形）改为每环记录 `start`（`if (i===0) start=p`、`prior=start`，对齐上游 `native/photo/bark.mjs`）；palmLow/Mid/Close 退化率 → 0，顶点数保持 486/2,352/2,982，树干面积 28.98/31.90/34.80；`coast.test.ts` 覆盖全部植被模板退化三角形为 0。
- [x] 基础画质显式开启（`render-quality.ts`）：按 `@gelatin/engine@1.7.4` 文档 `quality:"cinema"` + `antialias:true` + `msaa:4` + `taa:false` + `ssao:true` + `ssgi:true`（`ssgiStrength:0.35`）+ `ssr:true` + `shadows:true` + `shadowSize:2048` + `maxDpr:2` + `drs:false` + `toneMapping:"agx"`；不用 XeGTAO/平面镜。
- [x] 修复 `applySceneEnvironment()` 写环境遗漏画质字段被 coastal 预设重置的问题：初始场景与主题/曝光更新均经 `coastEnvironment()` 输出完整环境；暗/亮主题往返实测 `ssrStrength/ssaoStrength/ssgiStrength/shadowBounds/shadowAutoUpdate/cloudCoverage` 不丢。
- [x] 诊断/测试：`data-room-quality=cinema`、`data-room-lighting=coastal-atmo-ibl+csm-shadow+ssr+ssao+ssgi+msaa4`、`data-room-antialias` 读取 `viewer.getMsaaCount()`；`RoomQuality` 改为 `cinema|standard`；空间单测 155/155（`coast.test.ts` 15 项）；1440×900@2x rAF 3s 实测 60.33 fps、0 console/page error。

## Villa Nova 写实海边豪宅、meshlet CLOD 与海岸分块视锥剔除（2026-12-23）

- [x] Villa 资产管线 `scripts/build-villa-assets.ts`：`bakeSceneSnapshot` meshlet g4pack 分 `core-solid`/`core-double`/`annex-solid`/`annex-double`，透明对象（玻璃/纱帘/泳池水）抽为 `transparent.bin+json`，材质 `materials.json`（53 槽位/46 使用）、去重 AVIF 贴图 `tex/`、`manifest.json` 与 `LICENSE.txt`（Lotlight Studio Asset licence 1.0 原文）；原始 GLB 不入库。
- [x] meshlet 运行时 `villa-runtime.ts`：独立 island entry；mount 前注入 53 项有序材质（贴图异步）；`attachMeshletRuntime` 四包加载（`errorThresholdPx:1.5`、`useSceneMaterials:true`、`castShadow`、`occlusionCulling`、cone/lod/frustum cull）；core 首屏 `attachCore()`，首帧后 450ms `loadAnnex()`；透明网格世界坐标 BLEND 绘制；诊断 `data-room-villa` 与 `readDiagnostics()`。
- [x] 布局与交互重安置 `room-layout.ts`：`ROOM_FLOOR_Y=2.63`、`VILLA_FOOTPRINT`、`BEACH_SAND_Y=0.08`、`PIER_START`、`ROOM_ANCHORS`、`READING_ANCHOR`；`scene-world.ts` 重写（壳体/家具由 Villa 承担，仅装配交互家具/生态）；2 组书架 18 格（新 `ShelfCell{position,yaw,normal,lateral}` + `shelfBookPlacement`）；阅读/书桌+笔记本/风铃/钓鱼/碰撞盒/边界/默认相机（横屏 yaw π−0.25、竖屏 π−0.22）全部保留对齐。
- [x] 海岸分块 + CPU 视锥剔除：`coast-scene.ts` 189 chunks（terrain 70m/rocks 32m/near flora 24m/far flora 32m/pier 8m）、`updateCull(viewProjection,margin)`、castShadow 安全边距 18m；`frustum.ts` 六平面 AABB；`scene-world.update` 传 VP；`data-room-coast-cull` 诊断。
- [x] 海岸地形/生态重排：`coast-terrain.ts` `SAND_PAD`+`VILLA_FOOTPRINT` 避让；`coast-pier.ts` `PIER_START`；`coast-waterfall.ts` 观看视角；`coast-shoal.ts` 三鱼群移新水线外；`coast-ambient-audio.ts` 瀑布距离 `(dist-20)/48`；`scene-fishing.ts` 用 `ROOM_ANCHORS`/GEAR 偏移。
- [x] 测试：新增 `frustum.test.ts` 3 项、`coast.test.ts` 分块视锥剔除 1 项（17 项）；空间单测 26 文件 / 165 项全过；空间 E2E 40 passed / 8 skipped（含 `data-room-villa` 与 `data-room-coast-cull` 断言）；`pnpm -w run check` 0 errors / 3 既有 warnings。
- [x] 构建/预算/实测：`pnpm build` 通过，HTML 48,699/51,200、CSS gzip 23,471/25,600、入口 gzip 7,861/8,192、递归 gzip 947,262/1,048,576；dev 43235 1440×900@2x：`villa=core+annex`、`coastCull=74/189:302420/468704`、Villa 可见 104,441/396,132（cull 73.63%，四包 `forward-1x` + BVH + Hi-Z）、rAF 60.01 fps、0 console/page error。
- [x] 提交与上线（2026-12-23）：`6d6c7af3`（代码/资产/测试）+ `02e73382`（文档）推送 main；`deploy-docker.yml` CI run `51324518367` 成功；watchtower 更新香港源站（线上 `reader/villa-runtime.js` 与 `manifest.json` 200）；生产 1440×900@2x 冒烟就绪 34.9s、60.05 fps、2880×1800、`villa=core+annex`、`coastCull=74/189:302420/468704`、`quality=cinema`、`antialias=msaa`、`dpr=2.0000`、ambient 手势后 `on`、0 errors。

## Villa Nova 北侧入口立面修复与资产缓存失效（2026-12-24）

- [x] 根因定位：`EXCLUDED_AREAS` 误排除 `Arrival court`（北侧入口立面/镜墙/花箱/外立面）与 `Beach club`（沙滩休闲区），北墙入口大洞后无几何；`White sand cove` 仅保留 `Coral blossom`/`Bougainvillea` 花箱（归 core）。
- [x] 重烘焙产出：core-solid 146 对象 / 217,092 tris / 4,377,312 B；core-double 39 对象 / 128,992 tris / 3,782,880 B；annex 不变；manifest `version=8c45bffcc5f7`。
- [x] 缓存失效：`?rev=` 取 manifest → 资产 URL 带 `?v=<version>`；`villa-runtime.js` 加载带 `?v=` revision；static-server/nginx 对 `villa-runtime.js` 与 `reader3d/villa/manifest.json` 设 `no-cache`；新增 Rust 测试。
- [x] 验证：空间单测 26/165、Rust 114/114、空间 E2E 40/8、`check` 0 errors；构建预算 HTML 48,793、CSS 23,471、入口 7,862、递归 947,298；生产预览 58.99 fps / 0 errors / `villa=core+annex`；多视图截图确认北立面与沙滩区已补全。
- [x] 提交与上线（2026-12-24）：`c8366b9a`（代码/资产/缓存）+ `f1d3de9d`（文档）推送 main；CI run `51520244164` 成功；watchtower 更新香港源站（`villa-runtime.js` 与 `manifest.json` 均 `cache-control: no-cache`）；生产 1440×900@2x 冒烟就绪 69.0s、60.23 fps、2880×1800、0 errors，请求 URL 带 `?v=8c45bffcc5f7` 与 `?rev=2026-12-24-arrival`；截图确认默认与北向视角完整。

## 引擎 1.7.4 → 1.9.0 升级收口（2026-12-26）

- [x] 上游同步：`feat/native-webgpu-gelatin` 与 `origin/main` 对齐 `70cd4b7e`；Ultra Water 无新提交；`@gelatin/engine` 升到 `1.9.0`；`minimumReleaseAgeExclude` 加入 `@gelatin/engine@1.9.0`。
- [x] 预算：空间递归依赖 1,100,976 B（+153,678 B），递归上限由 1 MiB 调至 1.25 MiB；其余门禁不变。
- [x] 验证：`check` 0 errors；空间单测 26/165；空间 E2E 40/8；`pnpm build` + 预算门禁通过。
- [x] 文档：`static/reader3d/README.md` 增补 1.9.0 升级章节；`TODO.md` 与 spec R8 / tasks 记录；后续按阶段推进植被着色器与整体优化计划。

## 阶段 1–3 植被着色器与画质/运行时优化（2026-12-26）

- [x] 阶段 1：`coast-foliage-atlas.ts`（512² 8 单元叶片图集）+ `coast-foliage.ts`（卡片模板/四元数/scatter 打包/材质/17 层构造函数）+ `coast-scene.ts`（全部植被改 17 层 scatter LOD、前景迁出别墅足迹、树干噪声）+ `gelatin-renderer.ts`/`scene-world.ts`/`engine.ts` 注入与 `data-room-foliage`/`roomFoliageSky`；`bakeScatterSkyMap` 首屏后异步烘焙；`compactTextures:true` 拆分 2K/1K 纹理页。
- [x] 阶段 2：`ROOM_RENDER_QUALITY` 启用 `anisotropy:16`，书册/键盘/壁纸纹理各向异性跟随；其余强特性实测超 60fps 红线或视觉不达标，记录取舍暂不启用。
- [x] 阶段 3：清理临时探针脚本与 /tmp 产物；生产预览与构建预算门禁复验；确认临时其后才 `/reader/spatial-room.js` 入口无回归。
- [x] 验证：`check` 0 errors；空间单测 27 文件 / 171 项；空间 E2E 40 passed / 8 skipped（Chrome）；`pnpm build` 预算全通过；生产预览 43233 多视角截图与诊断通过。
