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
- [ ] 重新构建、运行 SW/SSG 测试、提交推送、CI 与生产验证（`/sw.js` v10 已上线、新会话无旧缓存的首页包含海岸入口）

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
