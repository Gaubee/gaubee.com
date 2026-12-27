# Spec: gelatin-native-webgpu-migration

## R1 书房零 Three.js / 原生 Gelatin WebGPU

- package.json、lockfile 与源码不再依赖或导入 `three` / `@types/three`；渲染全部经过 `@gelatin/engine` `mountViewer({preferredBackend:'webgpu',strictBackend:true,quality:'cinema',antialias:true,msaa:4,taa:false,ssao:true,ssgi:true,ssr:true,shadows:true,shadowSize:2048})`。
- 保持既有 `data-room-renderer="webgpu"`、`quality="cinema"`、`antialias="msaa"` 诊断、WebGPU 不可用直接 2D、无 WebGL 回退。
- 保持书架、取书/放回、3D 纸页 CanvasTexture、4 开 3 列杂志滚动镜头、年卷、双向翻页、HTML-in-Canvas/SVG 回退、OS 电脑（点击/写作/搜索/浏览器）、钓鱼、风铃物理、鸟群/鸟岛、A* 地标、主题与移动端布局功能；全部既有空间 E2E 通过。
- 硬件 M6 1440×900 60fps、0 GPU 校验错误、0 页面错误。

## R2 Ultra Water 海岸元素融合进书房单一场景（2026-12-19，取代覆盖层 / iframe）

- 单一 `@gelatin/engine` WebGPU 场景、单一画布、单一相机：书房露台直接坐落在 Ultra Water 真实海滩上，与海岸同场渲染；首页 `/` 支持 WebGPU 时直接加载这一世界。
- 不存在 `[data-coast-overlay]`、`.spatial-coast-frame`、`/reader3d/ultra-water/index.html`、`data-room-state="coast"` 或「海岸」切换按钮；`/coast/` 只保留为静态重定向到 `/` 的兼容入口。
- 从上游 MIT 源码移植进 `src/lib/spatial-room/`：
  - `coast-terrain.ts`：`islandHeight`/`fbm`/`ridged`/`valueNoise`/`beachRelief` 真实高度场；坐标映射到海滩站点（`COAST_SITE={x:-16,z:128}`），露台下方削平为沙面垫层；生成 176×176 非均匀网格（约 6.2 万三角形）与按高度/坡度混合的沙/草/火山岩顶点色；同一高度函数供岸线水深烘焙。
  - `coast-rocks.ts`：裂隙/层理玄武岩礁石几何（`buildCoastRock`）；场景包含 3 座 Mokulua 风格海蚀柱、近岸礁石与沙滩巨石。
  - `coast-flora.ts`：写实棕榈（弯曲树干/叶痕环/根部膝/羽状叶）与低矮热带灌木丛；近景棕榈与背景棕榈林分布在沙丘与山脚。
  - `coast-scene.ts`：地形、径向极坐标海面网格、合并礁石/棕榈/灌木（减少 draw call）、26 条浅水鱼群 + 4 条跃水鱼。
- 海面：`RoomRenderer` 在 `mountViewer` 后调用 `viewer.setOceanIfft({size:256,cascades:3,windSpeed:11.5,choppiness:1.5,swellStrength:0.62,waterLevel:-0.62,...})` 与 `viewer.bakeShoreBathymetry(coastHeightAt,{extent:420,resolution:256,waterLevel:-0.62,center:[0,34]})`；水面网格使用 `layer:'water'` 材质（ior 1.333），提供破浪/浅水色/湿沙/焦散/太阳高光。
- 诊断：`data-room-ocean="webgpu-iffth-shore"`、`data-room-coast="terrain:<tris>,rocks:<n>,palms:<n>,bushes:<n>,fish:<n>"`、`data-room-decor` 含 `fused-coast-study,ultra-water-terrain,iffth-ocean,basalt-sea-stacks,palms,understory,reef-fish`；`data-room-environment="ultra-water-coast-hdr-1k"`；`data-room-bird-islands="0"`（旧程序化鸟岛已移除，海鸟改绕真实海蚀柱与露台）。
- 默认书架视角抬高至 `(0.65,1.98,-3.5)`、pitch -0.13，使书架/书桌/阅读区与沙滩破浪、海蚀柱、棕榈、海鸟同时可见；书房阅读/电脑/钓鱼/风铃/翻页/杂志/年卷/主题/移动端能力保持不变。
- 许可证：MIT `LICENSE` 与上游 `THIRD_PARTY_NOTICES.md` 保留在 `src/lib/spatial-room/coast-upstream/`；`static/reader3d/README.md` 记录移植范围。
- 验证约束：空间入口 gzip 7,514 B < 8,192 B；递归依赖 895,478 B < 1 MiB；HTML 48,493 B < 51,200 B；单 CSS gzip 23,538 B < 25,600 B；生产预览 1440×900 约 60.2 fps、就绪约 4.3s、0 页面/控制台错误。

## R3 渲染升级、Ultra Water v2.0.2 与加载体验（2026-12-19）

- 上游基线从 `bd84ec7` 跟进至 v2.0.2（`b65fd6de6ed5cb34e34c9e109b7c2a8f0b7ce17b`）；`coast-upstream/LICENSE` 与 `THIRD_PARTY_NOTICES.md` 保持与上游字节一致。
- 渲染：`mountViewer` 开启 `ssr:true`；environment 配置 `ssrStrength:1.0`、`ssaoStrength:0.8`、`shadowStrength:1.15`；`shadowBounds` 改为 `{center:[0,1.2,3], left:-26, right:26, bottom:-26, top:26, back:40, near:0.5, far:90, singleCascade:true}` 覆盖书房与海岸；地形 `receiveShadow=true` 并附加 128² 程序化法线贴图（`normalScale 0.55`）；礁石、近/远景棕榈、灌木与云林 `castShadow=true`，礁石与近景棕榈接收阴影。
- 海岸内容：云林冠层树 `buildCoastCanopyTree(detailed)` 加入近景与远景两个合并网格，共 58 棵；棕榈 30、灌木 46、礁石 11、地形 61,952 tris、鱼 30；玄武岩采用矿物分层 + 潮线苔藓顶点色（材质 `color:0xffffff` 全烘焙）。
- 海鸥：`coast-gulls.ts` 移植上游 v2 `scripts/island/gull-flight.mjs` 的连续滑翔—扑翼/向心 bank/高度微分公式，生成 9 条本地跨海航线；`scene-wildlife.ts` 以 `mint_seagull` 几何实例化 `coast-soaring-gulls`，总鸟数 47。
- 诊断：`data-room-coast="terrain:<tris>,rocks:<n>,palms:<n>,bushes:<n>,trees:<n>,fish:<n>"`；`data-room-decor` 含 `cloud-forest`。
- 加载屏：仅当 WebGPU adapter 探测通过后动态加载 `loading-screen.ts`；`RoomEngineOptions.onProgress` 驱动单调 0..100 的真实阶段进度（5/11/19/27 → 32/34..82/87/90/98 → 100），资源阶段显示 `done/total`（18 项）；两处 rAF 让帧避免阻塞首绘；成功、失败或停止都调用 `destroy()` 移除 DOM 并销毁游戏。
- 小游戏：`loading-game.ts` 提供 Canvas 2D「潮汐拾贝」（篮子接贝壳 +1 / 金贝壳 +3、躲海胆 -1 并清连击，连击奖励，粒子/震动，pointer/触摸/方向键或 A/D，ResizeObserver + DPR）；关闭时回收 rAF、事件监听与 ResizeObserver。加载屏与游戏为独立动态 chunk：raw 4,638 B / 8,901 B（gzip 2,150 B / 3,244 B），均 ≤ 10 KiB，不占入口 HTML/CSS 预算。
- 回退约束：缺失 WebGPU、adapter 拒绝、目录 404 时都不加载书房引擎 chunk；目录 404 允许出现加载屏/小游戏小 chunk 与加载进度，但不得下载含 `webgpu-iffth-shore` 的引擎 chunk，也不得重试目录请求。

## R4 渲染光影/DPI 对齐、Worker 小游戏与上游 v2.0.3 动物（2026-12-20）

- 上游基线与引擎：Ultra Water v2.0.3（`4f11734cd73b21addfb4a523631e9d019a16d1d4`，`LICENSE`/`THIRD_PARTY_NOTICES.md` 与上游一致）；`@gelatin/engine@1.7.4`。
- 光影：移除 4K 天空全景球与 HDRI 双重环境，统一使用引擎 coastal 程序化大气（`data-room-environment="procedural-coastal-atmo-v203"`、`data-room-lighting="coastal-atmo-ibl+csm-shadow+ssr"`）；太阳由场景 DirectionalLight 驱动（方向/颜色/强度/曝光/雾同步到环境）；CSM 双级联（`shadows:true`、`shadowSize:2048`、`shadowBounds` ±30 m 单级联优先）；`ssr:true`、`ssao:0.85`、`ssgi:false`；真实 `dt` 驱动引擎时钟（iFFT/焦散/云/动物动画连续）；书页画布 2.0×；地形 detail/normal 512²。
- DPR：渲染像素比等于设备 `devicePixelRatio`（上限 `maxPixelRatio:2`，取消 1.75 起始与自动降档）；1440×900@2x 画布 2880×1800 且 `data-room-dpr=2.0000`，60fps。
- 性能：修复材质缓存绕过造成的 352 条目重复转换主线程长任务；`mountViewer` 使用 CSM、关闭 SSGI，2880×1800 MSAA4 下实测约 60fps。
- 小游戏：`loading-game.ts` 在 `OffscreenCanvas + Worker` 中运行（主线程仅输入转发/分数回显，失败回退主线程）；游戏 chunk ≤ 10 KiB（10,009 B raw）。
- 动物：海鸥为上游程序化网格（10,647 顶点/17,862 tris、`bendGullWing` 翼关节弯曲、12 条航线）自定义 `postOpaque` pass；鱼群为上游 `shoal`（570 顶点/932 tris、3 群 45 尾、脊柱/胸鳍/尾鳍+鳞片/焦散/阴影）自定义 `postOpaque` pass；移除 Mint 海鸥/信天翁 GLB、1K HDRI 与 4K 天空全景；诊断 `data-room-birds=12`、`data-room-coast` 含 `fish:45`。

## R5 渲染精度：2048² 纹理数组、前景 detail=2、礁石 refine 与地形 256 段（2026-12-21）

- 书册图集：书脊（192×720，10×2）、封面（640×880，3×2）与伴书假书（128×512，6×1）共享 2048²（假书 1024²）画布，每本只用 UV `repeat/offset` 窗口；`BookAtlasManager` 负责分格/重绘/释放复用（`book-atlas.ts`）。材质纹理层数 56 → 31（23 sets），引擎 `MaterialTextures.wantedSize()` 的 512² 降档不再触发：运行时 `arrays.size=2048`、`layerCount=31`、`rebuildCount=1`，书册刷新/销毁不触发重建。
- 前景灌木：`buildCoastBush(detailed, dense)` / `buildCoastSeaGrape(detailed, dense)` 支持上游 photo 的 detail=2 模板（密集分段 + 撕裂叶缘 + 中脉）；露台边 `foregroundClusters` 用近景模板（bush 426v/549t、seaGrape 339v/432t），其余保持 detail=1。
- 礁石：`buildCoastRock(detail, weathered, refine)` 移植上游 v2.0.3 `refineJoints`（bed/joint 缝 `<0.062` 边 1→2/1→3/1→4 跨面共享中点）与 refine 风化（chip/notch、excess、bench、voids/pocket）；近景双子海蚀柱与瀑布岩柱 30 段 refine（32,646 tris/个），其余 hero/mid/small 26/19/14 段（软件档 12/9/7），礁石合计 144,452 tris。
- 地形：完整档 176 → 256 段（131,072 tris，生成约 45ms；软件档 112 段），`data-room-coast=terrain:131072,rocks:12,palms:172,bushes:391,trees:114,fish:45`。
- 验收：空间单测 161/161（`coast.test.ts` 16 项 + `book-atlas.svelte.test.ts` 5 项）；dev 1440×900@2x rAF 60.03-60.79 fps、`frameMsP50 16.8 / p95 18.3`、`vram 2148MB`、`triangles 741,245`、`drawCalls 446`、`quality=cinema`、`antialias=msaa`、`dpr=2.0000`、0 console/page error；保留 M6 60fps 红线、原生 MSAA、静态 CSM 阴影与 SSR。

## R6 Villa Nova 写实海边豪宅、meshlet CLOD 与海岸分块视锥剔除（2026-12-23）

- **Villa Nova 1.3 资产管线**（`scripts/build-villa-assets.ts` 可复现，原始 GLB 不入库）：产出 `static/reader3d/villa/` 下 `core-{solid,double}.g4pack`（4,056,000 B / 125 对象 / 201,792 tris；1,258,176 B / 31 对象 / 53,052 tris）、`annex-{solid,double}.g4pack`（925,616 B / 74 对象 / 53,692 tris；1,731,680 B / 17 对象 / 87,596 tris）、`transparent.bin+json`（390,496 B / 15 对象）、`materials.json`（53 槽位有序材质，46 实际使用）、`tex/*.avif`（22 张去重）、`manifest.json`（`lift=2.63`、`rotationY=π`、许可/统计）、`LICENSE.txt`（Lotlight Studio Asset licence 1.0 原文）。许可仅允许作为完成项目集成部分分发，`static/reader3d/villa/LICENSE.txt` 与 `manifest.json` 的 `source`/`licence` 字段随产物保留；禁止作为独立资产/可下载资产库分享或让他人提取复用。
- **meshlet CLOD 运行时**：`villa-runtime.ts` 独立入口（`scripts/build-reader-island.ts` 新增 `villa-runtime` entry，非字面 URL 动态 import 不挤占递归预算）；`attachMeshletRuntime({useSceneMaterials:true,errorThresholdPx:1.5,castShadow:true,occlusionCulling:true,enableConeCull:true,enableLodCut:true,enableFrustumCull:true})`；`materials.json` 在 mount 前注入 `scene.materials` 与 GLB 原顺序一致，贴图异步加载；core 首屏 `attachCore()`、首帧后 450ms `loadAnnex()`；透明对象烘焙世界坐标 + BLEND `depthWrite:false` 由主渲染器绘制；诊断 `data-room-villa=core|core+annex` 与 `VillaDiagnostics.readDiagnostics()`（`readStats()`）。
- **场景正式接入**：旧书房壳体/家具/露台/屋顶/柱与旧书架桌椅植物移除，替换为 Villa 烘焙壳体；交互锚点收拢到 `room-layout.ts`（`ROOM_FLOOR_Y=2.63`、`VILLA_FOOTPRINT`、`BEACH_SAND_Y=0.08`、`ROOM_ANCHORS`、`READING_ANCHOR`、`PIER_START`）：2 组书架（18 格 `SHELF_CELLS=9`，客厅北墙电视两侧壁龛，`ShelfCell{position,yaw,normal,lateral}`，`engine.ts` 的 `shelfBookPlacement` 排布书脊/封面/假书）、阅读躺椅+边桌+阅读相机/书页、书桌+笔记本+OS 投影/点击、风铃、钓鱼渔具/栈桥/鱼群/瀑布/云林/海鸥/环境音景/主题全部保留重安置；碰撞盒/可行走边界/A* 地板寻路（`floorDistance` 用 `ROOM_FLOOR_Y`，移除了 collider 提前拦截）/默认相机（走道 `(2.55,4.18,-4.3)`，横屏 yaw π−0.25、竖屏 π−0.22）同步更新。
- **海岸分块 + CPU 视锥剔除**：`coast-scene.ts` 的 `partitionGeometry(source,tileSize)` 按三角质心格点重建顶点/索引并切块（terrain 70 m、rocks 32 m、near flora 24 m、far flora 32 m、pier 8 m），共 189 个独立 chunk 网格（`castShadow`/`frustumCulled=false`，由 `CoastScene.updateCull(viewProjection,margin=1.2)` 设置 `mesh.visible`，castShadow 分块安全边距 ≥18 m）；`scene-world.update` 传 `projectionMatrix × matrixWorldInverse`；`frustum.ts` 提供`extractFrustumPlanes`/`frustumIntersectsAabb`/`boundsFromPositions`；诊断 `data-room-coast-cull=visible/total:visibleTris/totalTris`。
- **海岸地形/生态重排**：`coast-terrain.ts` 使用 `SAND_PAD`（minX -16.5,maxX 16.5,minZ -16,maxZ 21,slopeEnd 27,slope 0.11）+ `VILLA_FOOTPRINT` 避让；`coast-pier.ts` 用 `PIER_START`（14.6,17.2）；`coast-waterfall.ts` 观看视角（-10.8,4.13,13.05）；`coast-shoal.ts` 三鱼群移到新水线外；`coast-ambient-audio.ts` 瀑布距离公式 `(dist-20)/48`；`scene-fishing.ts` 用 `ROOM_ANCHORS.fishing` 与偏移常量。
- **诊断/验证**：`data-room-decor` 增加 `villa-nova,sundeck,infinity-pool` 并移除旧 `semi-open-hawaii-room,teak-deck,louver-roof`；dev 1440×900@2x：`villa=core+annex`、`coastCull=74/189:302420/468704`、Villa 可见三角 104,441/396,132（cull 73.63%，四包 `forward-1x` + BVH + two-pass Hi-Z）、rAF 60.01 fps、0 console/page error；空间单测 26 文件 / 165 项；空间 E2E 40 passed / 8 skipped（含 `data-room-villa` 与 `data-room-coast-cull` 断言）。

## R7 Villa 北侧入口立面粉色修正与资产缓存失效（2026-12-24）

- **烘焙区域修正**：`scripts/build-villa-assets.ts` 的 `EXCLUDED_AREAS` 此前误含 `Arrival court`（北侧入口立面：外墙木格栅、入口门洞后的木格栅背景墙与圆镜、花箱/绿植、二层外立面）与 `Beach club`（沙滩休闲区），导致北墙 4.9m 入口大洞后无几何、朝北/北面看缺整片墙。修正后 `EXCLUDED_AREAS` 仅 `White sand cove`，`CORE_AREAS` 增加 `Arrival court`+`Beach club`，`White sand cove` 仅保留沙盘花箱 `Coral blossom`/`Bougainvillea`（归 core）。
- **新资产统计**：`core-solid` 146 对象 / 217,092 tris / 4,377,312 B；`core-double` 39 对象 / 128,992 tris / 3,782,880 B；`annex-solid` 74 / 53,692 / 925,616 B；`annex-double` 17 / 87,596 / 1,731,680 B；透明 15 对象不变；manifest `version=8c45bffcc5f7`。
- **缓存失效**：`manifest.json` 写入内容哈希 `version`（覆盖 g4pack/transparent/materials/tex）；`villa-runtime.ts` 用 `?rev=` 拉 manifest 再把 `?v=<version>` 拼到所有资产 URL；`engine.ts` 动态加载 `villa-runtime.js` 带 `?v=2026-12-24-arrival`；`static-server/src/http_cache.rs` 与 `deploy/nginx.conf` 将 `/reader/villa-runtime.js` 和 `/reader3d/villa/manifest.json` 设为 `no-cache`（其余 `/reader3d/` 维持长缓存）；新增 Rust 测试 `villa_manifest_is_never_long_cached`。
- **验收**：空间单测 26 文件 / 165 项、Rust 114/114、空间 E2E 40 passed / 8 skipped、`check` 0 errors；构建预算 HTML 48,793/51,200、CSS gzip 23,471/25,600、入口 gzip 7,862/8,192、递归 947,298/1,048,576；生产预览 1440×900@2x 58.99 fps / 0 errors / `villa=core+annex`；截图确认北入口（镜墙/木格栅/花箱/台阶）、室内朝北、沙滩休闲区与默认视角完整。

## R8 引擎 1.9.0 升级与空间预算门禁（2026-12-26）

- **上游同步**：worktree 与 `origin/main` 对齐 `70cd4b7e`；Ultra Water 保持 v2.0.3（`4f11734c`）；`@gelatin/engine` 1.7.4 → 1.9.0（`package.json`/`pnpm-lock.yaml`），`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 加入 `@gelatin/engine@1.9.0` 以兼容 pnpm 10 CI/Docker。
- **可用能力基线（后续阶段接入）**：`defineMaterial` 顶点位移 `positionOffset`/`vertexNormal`/`maxDisplacement`、`bandLimit:true`、`relief:'pom'`、`sceneAO`/`contactProximity`/`rainShelter`、`bakeLighting`/`bakeSurfaceMasks`/`bakeScatterSkyMap`/`bakeOctahedralImpostor`、`addScatter`/`packCompactScatterFlat`/`leafLighting`/`scatterCollapse`、4×MSAA cutout 平滑、SSSS 薄组织透光、LTC 面光源、能量守恒 SSR/`ssrVndf`、DDGI、3/4 级 CSM、froxel fog、`gpuCull`、`deferMaterialVariants`。
- **预算决策**：1.9.0 使空间递归依赖 gzip 947,298 → 1,100,976 B（+153,678 B），`scripts/check-spatial-budget.ts` 递归上限相应从 1 MiB 调到 1.25 MiB（1,310,720 B）；HTML/CSS/入口门禁保持不变。
- **验证**：`pnpm -w run check` 0 errors / 3 既有 warnings；空间单测 26 文件 / 165 项；空间 E2E 40 passed / 8 skipped；`pnpm build` 预算 HTML 48,517/51,200、单 CSS gzip 23,471/25,600、入口 gzip 7,861/8,192、递归 1,100,976/1,310,720。

## R9 植被着色器专项、画质基线与运行时优化（2026-12-26，1.9.0 阶段 1–3）

- **叶片图集与卡片**：`coast-foliage-atlas.ts` 纯 JS 512² RGBA（4×2 格 / 128×256，8 种叶片：棕榈羽状叶（2026-12-27 修复为弯曲叶轴 + 22 对细窄羽片、留透明缝隙，纠正初版 13 对宽卵叶糊格）/滨岸扇叶/海葡萄圆叶/沙丘草穗/雨林冠层枝叶/高地灌木枝/三角梅苞片/阔叶；SDF 抗锯齿 + 透明区 RGB 填基色防黑边；`srgb:true` raw rgba 只占外部纹理 1 层）。`coast-foliage.ts`：`addCard` 分段弯曲叶片卡（逐环法线、收腰前弯、sway 0.04→0.95、顶点色明暗）；`buildPalmCrownLods`（近 18 叶×4 段 / 远 10 叶×2 段）；`buildFoliageTemplates` 12 套近/远叶簇模板（8–38 tris）；`packFoliageInstances` 走 `packCompactScatterFlat`（32 B/实例：全向 quat + RGB555 tint + 8 bit bend + 8 bit seed）；`foliageMaterialInput`（`alphaMode:"MASK"`、`alphaCutoff:0.42`、`doubleSided:true`、`wind:0.42`、`windFreq:1.15`，透光由 `leafLighting` 的 `through` 提供，不启用 `sss` 以免触发全局 SSS trait）。
- **2026-12-27 撤回**：叶片卡片/图集/散射层整套撤回恢复原版多边形羽状叶；植被分布改为内陆坡地（沙滩 above<1.5m 无植物，海拔加权越高越密），Villa `White sand cove` 花箱运行时剔除；首页/文章 3D 改后台加载（非阻塞进度卡，加载期 2D 可交互）；暗色进度卡映射主题变量。以下为阶段 1 原记录：
- **海岸场景接线**：`coast-scene.ts` 植被全部改为叶片卡片散射 + 树干合并网格（`buildCoastPalmTrunk`/`buildCoastCoastalTree(foliage=false)`/`buildCoastCloudForest(foliage=false)`，`coast-trunk` FieldMaterial + 树皮噪声细节）；棕榈树冠挂 `coastPalmCrownAnchor()`（随 yaw/scale/heightScale 变换），其余按 `cardLift*heightScale` 抬到树冠/灌木高度；前景灌木/三角梅/草簇迁出 `VILLA_FOOTPRINT` 到沙滩前沿与两翼；**17 层 scatter**：7 近层（`maxDistance:38,rangeFromOrigin:true`，棕榈/灌木/海葡萄/三角梅/沙丘草/冠层 near `castShadow:true`）+ 6 对应远环（`minDistance:38`，共享同一份 packed records 缓冲）+ 4 远景全量层（`maxDistance:0`）+ 高地灌木远环；高树冠 `receiveSkyMap:false`；统计 `layers:17,near:295,far:418,instances:713,species:7`（`data-room-foliage`）。`gelatin-renderer.ts` 从 `userData.gelatinScatterLayers` 收集 `scatterLayers` 注入初始 scene；`engine.ts` 统计 `roomFoliage`。
- **天空可见度图**：首屏就绪 1.4 s 后 WebGPU 非软件档异步 `viewer.bakeScatterSkyMap({bounds:[-46,-34,46,48],resolution:96,samples:16,strength:0.85,maxDistance:36,groundHeight:coastHeightAt})`（约 230–380 ms），`data-room-foliage-sky: pending→baked`；贴地散射在檐口/树冠下环境天光自然变暗，直射阳光与阴影不变。
- **纹理显存**：`render-quality.ts` 开 `compactTextures:true`，纹理数组从 `2048²×34 层（~1813 MiB）` 拆成 `2048²×9 层 + 1024²×17 层`，`texture-atlas-enlarged` 警告消失；`anisotropy:16`（桌面推荐档，实测帧率零开销），书册/键盘/壁纸纹理各向异性跟随 `getMaxAnisotropy()` 提到 16。
- **阶段 2 重特性实测取舍（M6 1440×900@2x 60fps 红线优先，均暂不默认开启）**：`contactShadows` 室内 43→40 / 海边 60→51 fps；`ssrVndf` 室内 43→37 / 海边 60→58.5 fps；`froxelFog` 室内 43→37 fps；LTC 面光源 40→25.5 fps；sheen/clearcoat 触发 `KHR_EXT` 后室内 36→32 fps；玻璃 `transmission` 折射层视觉发雾且海边 58→55 fps；远景 landscape 级联海边 60→52–55 fps。室内默认视角 42–43 fps 与 HEAD 基线一致（既有 SSR 开销，`setSSR(false)` → 48–52 fps；DPR1 下全场景 60fps）。
- **验证**：`pnpm -w run check` 0 errors / 3 既有 warnings；空间单测 27 文件 / 171 项（新增 `coast-foliage.test.ts` 6 项）；空间 E2E 40 passed / 8 skipped（Chrome 硬件 WebGPU，新增 `data-room-foliage` 与 `data-room-foliage-sky=baked` 断言）；`pnpm -w run build` 预算 HTML 48,517/51,200、单 CSS gzip 23,471/25,600、入口 gzip 7,860/8,192、递归 gzip 1,107,099/1,310,720；生产预览 43233（1440×900@2x）`foliage`/`foliageSky=baked`/`coastCull=67/187:242934/330940`/`villa=core+annex`/0 pageerror/console error；海边/看海 60.1–60.4 fps；多视角截图确认叶片/阴影/树冠正常，无黑边/破面/穿模。
