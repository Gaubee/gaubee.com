# Reader 3D assets

All external models and PBR textures are CC0 from [Poly Haven](https://polyhaven.com/). Textures were converted to AVIF for reduced transfer size; the lounge chair, arm chair, potted plant, side table and fern use 2K AVIF maps, while the remaining pieces use 1K AVIF maps. Original CC0 metadata is preserved.

## Models (`models/`)

- `mid_century_lounge_chair` — https://polyhaven.com/a/mid_century_lounge_chair
- `modern_arm_chair_01` — https://polyhaven.com/a/modern_arm_chair_01
- `modern_wooden_cabinet` — https://polyhaven.com/a/modern_wooden_cabinet
- `wooden_display_shelves_01` — https://polyhaven.com/a/wooden_display_shelves_01
- `side_table_01` — https://polyhaven.com/a/side_table_01
- `potted_plant_02` — https://polyhaven.com/a/potted_plant_02
- `fern_02` — https://polyhaven.com/a/fern_02

## PBR textures (`textures/`)

- `wood_floor_deck` 2K (deck_diff / deck_normal / deck_arm) — https://polyhaven.com/a/wood_floor_deck
- `teak_veneer` 1K (teak_diff / teak_normal / teak_arm) — https://polyhaven.com/a/teak_veneer
- `hessian_230` 1K (rug_diff / rug_normal / rug_arm) — https://polyhaven.com/a/hessian_230

## Procedural additions (2026-12-17)

No additional external assets are downloaded for these; all geometry/materials are generated in code:

- Procedural basalt bird islands (Mokulua-style twin sea stacks + distant stack), vertex-colored rock/vegetation/guano with a generated rock texture, foam rings and instanced scrub (`three-wildlife.ts`).
- 程序化海鸥群（`coast-gull-mesh.ts` + `coast-gull-shader.ts`，上游 v2.0.3 MIT 网格/着色器，12 条航线）与程序化 shoal 鱼群（`coast-shoal.ts` + `coast-shoal-shader.ts`，3 群 45 尾）。
- Deck fishing gear (rod rack, two rods, tackle box, bucket, landing net), animated active rod/line/bobber/ripples/fish (`three-fishing.ts`).
- Wind-chime physics/audio (procedural visuals only used as fallback; production renders the Mint CC0 GLB below) with physically simulated clapper/tube collisions and synthesized Web Audio metal-bar tones (`three-chimes.ts`, `wind-chime-physics.ts`, `wind-chime-audio.ts`).

## Realistic bird & wind-chime models (2026-12-17)

Downloaded from Mint's free CC0 3D model library (CC0 1.0, no attribution required):

- `models/mint_wind_chimes/mint_wind_chimes.glb` — https://mint.gg/free-3d-models/wind-chimes (19,052 tris, PBR diffuse/ORM/normal)

海鸥与鱼群已改为程序化 WebGPU 自定义 pass；仅保留 `mint_wind_chimes` 作为吊挂风铃视觉，碰撞声由物理撞锤/管体模拟驱动。

## Fused Ultra Water coast (2026-12-19)

Ultra Water 的独立 HTML 世界已移除：书房与海岸现在是同一个 `@gelatin/engine` WebGPU 场景，不再使用 iframe 或覆盖层。

从 [IanCadle/gelatin-ultra-water-native](https://github.com/IanCadle/gelatin-ultra-water-native)（MIT，commit `bd84ec7ee1d5c4525a9dbdda163841950f4a801a`）移植并改编进 `src/lib/spatial-room/coast-*.ts` 的内容：

- `coast-terrain.ts`：真实岛屿高度场 `islandHeight`、噪声函数、沙滩细部起伏与基于该高度场的岸线水深烘焙
- `coast-rocks.ts`：玄武岩裂隙/层理礁石几何（Mokulua 风格海蚀柱、礁石与近岸巨石）
- `coast-flora.ts`：弯曲树干、叶痕环与羽状叶的棕榈树几何，另加轻量灌木丛
- `coast-scene.ts`：引擎内置三阶 iFFT 海面 + 岸线破浪/浅水/湿沙，以及基于上游 shoal 鱼形几何的鱼群（含跃水鱼群）

海面、沙滩、礁石、棕榈/灌木、山体、鱼群与书房露台处于同一画布、同一相机、同一渲染栈。原始 MIT 许可证与第三方声明保留在 `src/lib/spatial-room/coast-upstream/`。上游项目没有鸟类模型；书房现使用从上游 v2.0.3 移植的程序化海鸥与 shoal 鱼群着色器（见下）。

## 上游 v2.0.2 跟进与渲染升级（2026-12-19）

基线由 `bd84ec7` 跟进至 [IanCadle/gelatin-ultra-water-native](https://github.com/IanCadle/gelatin-ultra-water-native) v2.0.2（`b65fd6de6ed5cb34e34c9e109b7c2a8f0b7ce17b`）；`LICENSE` 与 `THIRD_PARTY_NOTICES.md` 已核对与上游一致。上游 v2 的大部分改动位于 `native/photo`、`native/realism` 与 `scripts/island/*` 的构建期变换；本项目按其思路在 `src/lib/spatial-room/` 内适配，不引入上游整页运行时：

- `coast-gulls.ts`：移植 `scripts/island/gull-flight.mjs` 的连续滑翔—扑翼、向心转弯 bank 与高度微分公式，生成 12 条跨海航线；由 `coast-animal-pass.ts` 以程序化海鸥网格 + `bendGullWing` 关节链着色器在自定义 `postOpaque` pass 绘制。
- `coast-flora.ts`：新增热带阔叶雨林冠层树 `buildCoastCanopyTree`（近/远合并网格共 58 棵，并入 `data-room-coast` 的 `trees` 字段）。
- `coast-rocks.ts` / `coast-scene.ts`：玄武岩矿物分层与潮线苔藓顶点色、地形 128² 程序化法线贴图；地形接收 VSM 阴影，礁石、棕榈、灌木与云林投射阴影。
- 渲染：`mountViewer` 开启 SSR、CSM 2048、`shadowBounds` 覆盖书房与海岸 ±30 m；移除 4K 天空全景与 HDRI 双重环境，统一为 coastal 程序化大气。

加载体验（不依赖上游资产）：

- `loading-screen.ts` 显示真实阶段进度（目录 → 引擎 → 18 项资源计数 → 地形/海岸 → WebGPU 管线 → 首帧），完成/失败/停止都会销毁。
- `loading-game.ts` 为纯 Canvas 2D 小游戏「潮汐拾贝」（接贝壳/金贝壳、躲海胆、连击、键盘/触摸/指针）；加载屏与游戏是两个独立动态 chunk：4,638 B / 8,901 B raw（gzip 2,150 B / 3,244 B），不占入口与 CSS 预算。

## 上游 v2.0.3 与引擎 1.7.4、光影/清晰度升级（2026-12-20）

基线跟进至 Ultra Water v2.0.3（`4f11734cd73b21addfb4a523631e9d019a16d1d4`）；`@gelatin/engine` 1.7.4。移除 `hawaii_lava_beach_1k.hdr`（1.6MB）、`hawaii_lava_beach_4k.avif`（817KB）、`mint_seagull.glb`/`mint_albatross.glb`（2.9MB）与 `waternormals.avif`，改由程序化天空/海鸥/鱼群覆盖：

- `coast-gull-mesh.ts` / `coast-gull-shader.ts`：上游 `gull-body.mjs`/`gull-wing.mjs`/`gull-light.mjs` 的网格与着色器移植（10,647 顶点、17,862 tris；20B 顶点布局、uint16 索引；顶点着色器肩—肘—腕关节链弯曲，片元着色器按羽毛材质绘制并接引擎阴影/HDRI）。
- `coast-shoal.ts` / `coast-shoal-shader.ts`：上游 `shoal.js` 变换终稿移植（570 顶点、932 tris、3 群 45 尾；脊柱波动、胸鳍拍动、尾鳍摆动、鳞片/眼/鳍膜、水体吸收、焦散与 CSM 阴影）。
- `coast-animal-pass.ts`：两个 `postOpaque` 自定义 pass 挂到引擎主场景帧 uniform，按真实帧时间驱动。
- 光影：coastal 程序化大气（天空/IBL/反射/水面共享太阳），CSM 2048 单/双级联，`ssr` + SSAO，AgX；书页画布倍率 2.0、地形 detail/normal 512²（2026-12-21 起由字段材质的程序化噪声细节/凹凸替代，见下节）。
- 加载体验：小游戏在 `OffscreenCanvas + Worker` 中运行（主线程仅转发输入/分数，回退主线程）；加载屏与游戏仍为独立动态 chunk（10,009 B ≤ 10 KiB）。

## 展示级生态（植被/钓鱼栈桥/瀑布/环境音景）与书页翻页清晰度（2026-12-21）

仍基于 Ultra Water v2.0.3（MIT）。新增内容均在 `src/lib/spatial-room/` 内程序化生成，无外部音频/模型文件：

- **字段顶点色材质**（`coast-materials.ts`）：手写小型 `fieldGraph` WGSL（不引入约 37KB gzip 的字段编译器），地形/礁石/植被/栈桥的烘焙顶点色经字段 PBR 片元 `fo.color * i.vCol.rgb` 真正参与渲染；地形与礁石带程序化噪声细节/粗糙度/凹凸，植被带风摆（`wind:0.34, windFreq:1.35`）。`gelatin-renderer.ts` 的 `meshDataFor` 为每个顶点补默认 `attr.y=attr.w=1` 并从 `sway` 属性写入 `attr.z`，`geometrySignature`/`materialSignature` 纳入 sway 与 `fieldGraph/wind`。
- **完整植被模板与密植布局**（`coast-flora.ts`、`coast-scene.ts`）：棕榈三级 LOD（close 2,982v/3,022t、mid 2,352v/2,086t、low 338t）、滨岸扇叶灌丛/海葡萄（`littoralLeaves`）、沙丘草、高地灌木、海岸树、云林 LOD 0/1/2（344/588/11,550v；编码色已解码为线性 RGB），全部带按高度烘焙的 `sway` 权重。确定性地形避让（水线/露台/栈桥走廊/礁石/亭体树冠净空），近景植被合并网格投射阴影、远景不投射；全量 `data-room-coast=terrain:61952,rocks:12,palms:172,bushes:391,trees:114,fish:45`，软件档 129k tris。
- **钓鱼栈桥**（`coast-pier.ts`）：上游 `src/scene/pier.js` 蓝图移植（10 跨弧形轴、22 根桩柱、横纵梁/膝撑/桥板/螺栓、缆绳、救生圈、泳梯、潮带贝类）；负红材质 mask 改为全正向线性色；完整 25,045v/25,074t、软件档 4,454v/3,484t，投射/接收阴影。
- **瀑布**（`coast-waterfall.ts`）：左前海湾新增礁石岩柱（12 座礁石之一），水帘贴岩面 353v/548t（26×10 网格 + 14 片水雾公告板），`postOpaque` 自定义 pass（MSAA 4x、alpha 混合、深度测试不写深度）以流动条纹/泡沫/水雾着色；HUD 指引内「看瀑布」按钮走 620ms 相机过渡（阅读中则合书返回该视角）。
- **环境音景**（`coast-ambient-audio.ts`）：五层 24kHz 无缝循环纯 Web Audio 合成（海浪/风/林间鸟鸣虫鸣/海鸥/瀑布，约 30ms 合成耗时）；首次 pointerdown/keydown 惰性解锁 `AudioContext`，状态 `off | locked | on`（`data-room-ambient-audio`），HUD 指引「环境音景」开关；瀑布声随相机距离衰减。
- **书页自定义 pass**（`page-surface-pass.ts`）：修复翻页发糊——引擎材质纹理走 2048² 纹理数组 + 三线性 mip，静止时被 HTML-in-canvas DOM 覆盖层遮住，翻页覆盖层隐藏后页面被降 mip 采样而变糊。现将四张页面网格（左右静态页 + 纸叶正反）从主场景跳过（`userData.gelatinSkipRender`），直接上传 2× 画布为独立单 mip sRGB 纹理，并在片元中做 2×2 像素足迹四点采样；`postOpaque`、MSAA 4x + 深度写入，纸叶弯曲与朝向仍逐帧由本地矩阵/几何驱动。
- **诊断**：`data-room-decor` 追加 `fishing-pier,waterfall,ambient-soundscape`；HUD 指引新增 `看瀑布` 与 `环境音景`（留在折叠面板内，不动书架可见 quick tools 白名单）。

## 树干修复与影院档画质基线（2026-12-21）

- **棕榈树干修复**（`coast-flora.ts`）：`palmStem` 环索引改为每环记录环首 `start`（`if (i === 0) start = p`、环末 `prior = start`，与上游 `native/photo/bark.mjs` 一致），消除同环 `prior + i - 1` 与 `p - 1` 重合产生的退化三角形；palmLow/Mid/Close 退化率由 14.8%/28.3%/19.6% 降为 0，顶点数不变（486/2,352/2,982）。
- **影院档基础画质**（`render-quality.ts` + `gelatin-renderer.ts`）：按 `@gelatin/engine@1.7.4` 文档显式开启 `quality:"cinema"`、`antialias:true`、`msaa:4`、`taa:false`（文档：taa 会以 1× 时间抗锯齿替代 4× MSAA）、`ssao:true`、`ssgi:true`（`ssgiStrength:0.35`）、`ssr:true`、`shadows:true`、`shadowSize:2048`、`maxDpr:2`、`drs:false`、`toneMapping:"agx"`；不使用 XeGTAO/平面镜反射，保留原生 MSAA、静态 CSM 阴影与 SSR。初始场景与主题/曝光更新都经 `coastEnvironment()` 输出完整环境，避免 `setEnvironment` 的未传字段被 coastal 预设重置。
- **诊断**：`data-room-quality=cinema`、`data-room-lighting=coastal-atmo-ibl+csm-shadow+ssr+ssao+ssgi+msaa4`；`data-room-antialias` 读取 viewer 实际 MSAA 采样数。`coast.test.ts` 新增全部植被模板退化三角形为 0 与画质基线/环境更新不丢字段两项断言。

## 渲染精度修复：2048² 纹理数组、前景 detail=2、礁石 refine 与地形 256 段（2026-12-21）

- **书册图集恢复 2048² 纹理数组**（`book-atlas.ts` + `scene-pages.ts`）：引擎 `MaterialTextures.wantedSize()` 在材质纹理层数 >32 且 `layers × size² × 16 > 512MB` 时逐级降档；此前 18 本书（书脊 + 封面 36 层）、伴书假书 6 层、dummy 与家具/房间 PBR 共 56 层把**整套**纹理数组（含 2K 家具/地板）压到 512²。现将书脊（192×720，10×2/页）、封面（640×880，3×2/页）与假书（128×512，6/页）画进共享 2048²（假书 1024²）画布，每本书只带 UV `repeat/offset` 窗口（画布顶行 = v=0，引擎 `flipY:false`），引擎按同一 canvas 对象去重到一层。实测材质纹理数组 `{size:2048, layerCount:31, rebuildCount:1}`（23 sets），书脊/封面文字与家具 PBR 恢复原生分辨率，VRAM 2148MB、60 fps。
- **前景灌木 detail=2**（`coast-flora.ts` + `coast-scene.ts`）：`buildCoastBush(detailed, dense)`、`buildCoastSeaGrape(detailed, dense)` 接入上游 photo 版 `littoralLeaves(round, 2)`（密集行分段、撕裂叶缘/扇贝缺口、中脉），露台边 `foregroundClusters` 使用近景模板（bush 426v/549t、seaGrape 339v/432t），消除扇叶厚丛的"龙舌兰"低模观感；中/远景保持 detail=1 控制规模。
- **礁石 refineJoints 与 refine 风化**（`coast-rocks.ts` + `coast-scene.ts`）：移植上游 v2.0.3 `refineJoints`（层理/节理缝 `<0.062` 的边 1→2/1→3/1→4 跨面共享中点细分）与 refine 风化（层理缺口 chip/notch、岩檐回退 excess、浪蚀栈台 bench、空洞 voids 与 pocket），`buildCoastRock(detail, weathered, refine)`；近景双子海蚀柱与瀑布岩柱用 30 段 refine（32,646 tris/个），其余 hero/mid/small 提至 26/19/14 段（软件档保持 12/9/7）。场景礁石合计 144,452 tris。
- **地形 256 段**（`coast-terrain.ts`）：完整档 176 → 256 段（131,072 tris、生成约 45ms，软件档保持 112 段），远景山脊与崖壁轮廓折线明显改善；`data-room-coast=terrain:131072,rocks:12,palms:172,bushes:391,trees:114,fish:45`。
- **验证**：dev 1440×900@2x：`arrays 2048²/31 层/rebuilds=1`、`vram 2148MB`、`triangles 741,245`、`drawCalls 446`、`frameMsP50 16.8 / p95 18.3`、rAF 60.03-60.79 fps、0 console/page error；书册刷新后 `rebuildCount` 仍为 1。`coast.test.ts` 16 项 + 新增 `book-atlas.svelte.test.ts` 5 项，空间单测 161/161。

## Villa Nova 写实海边豪宅（2026-12-23）

海边书房壳体由 Lotlight Studio 的 **Villa Nova 1.3** 替换（Asset licence 1.0，原文见 `static/reader3d/villa/LICENSE.txt`，并在 `manifest.json` 标注）：

- **许可**：允许任意个人/商业游戏、应用、影片与成片作品中使用和修改，署名可选；**仅允许作为完成项目的集成部分分发**，不得作为独立资产出售/分享/再许可，不得放进可下载资产库或模板，或让他人提取复用（修改版同样受限）。`static/reader3d/villa/LICENSE.txt` 与 `manifest.json` 的 `source`/`licence` 字段随资产一同发布；`scripts/build-villa-assets.ts` 可复现整个管线（原始 GLB 不入库，通过 `VILLA_NOVA_GLB` 指定）。
- **烘焙产物**（`static/reader3d/villa/`，源码管线 `scripts/build-villa-assets.ts`）：
  - `core-solid.g4pack`（4,377,312 B / 146 对象 / 217,092 tris）与 `core-double.g4pack`（3,782,880 B / 39 对象 / 128,992 tris）：一层客厅/餐厅/露台/栈桥/厨房/楼梯/泳池/cabana + 北侧入口立面（Arrival court）+ 沙滩休闲区（Beach club）等首屏必需对象，`bakeSceneSnapshot` meshlet CLOD DAG（deflate-raw）。⚠️ 2026-12-24 修复：此前 `Arrival court` 与 `Beach club` 被误列入排除区，导致北墙入口门洞后无几何、看起来"墙不见了"；现已补回 core（`Arrival court` 13 solid + 3 double、`Beach club` 8 solid + 3 double、`White sand cove` 仅保留 Coral blossom/Bougainvillea 花箱 2 double）。
  - `annex-solid.g4pack`（925,616 B / 74 对象 / 53,692 tris）与 `annex-double.g4pack`（1,731,680 B / 17 对象 / 87,596 tris）：二层卧室/浴室套房，延迟加载。
  - `solid` = 单面材质（保持背面/锥形剔除）；`double` = 双面布料/植物（meshlet 运行时关闭背面剔除）。
  - `transparent.bin` + `transparent.json`（390,496 B / 15 对象）：玻璃、纱帘、泳池水等 BLEND 对象，烘焙到世界坐标后作为主渲染器的普通透明网格绘制。
  - `materials.json`（46 个实际使用的材质 key，按 GLB 原顺序 53 槽位排布）与 `tex/*.avif`（22 张去重 AVIF，约 1.36 MiB）。
  - `manifest.json`：对象/三角/字节统计、`lift=2.63`、`rotationY=π`、区域排除清单与许可字段。
- **接入**（`src/lib/spatial-room/villa-runtime.ts`、`room-layout.ts`、`engine.ts`、`scene-world.ts`）：
  - 坐标变换：`world_x = -(local_x + pos_x)`、`world_y = local_y + pos_y + 2.63`、`world_z = -(local_z + pos_z)`；一层地坪 world y=2.63 对齐场景 `SEA_LEVEL=-0.62` 与沙盘 `BEACH_SAND_Y=0.08`；海面朝 +Z。
  - `engine.ts` 在 mount 前读取 `materials.json` → `loadVillaSceneMaterials` 生成 53 项有序材质注入 `renderer.mount(...,{materials})`；mount 后 `createVillaScene({viewer,materials})` 挂载 `villa.root`，`attachCore()` 首屏加载 core 两个 pack + core 透明网格；首帧后 450ms 延迟 `loadAnnex()` 加载 annex 两个 pack + annex 透明网格（不阻塞首屏，诊断 `data-room-villa=core|core+annex`）。
  - 每个 pack 走 `attachMeshletRuntime({ useSceneMaterials:true, errorThresholdPx:1.5, castShadow:true, occlusionCulling:true, enableConeCull:true, enableLodCut:true, enableFrustumCull:true })`，引擎内为 `forward-1x`（MSAA4）路径 + Hi-Z 遮挡剔除。
  - 透明材质的 BLEND 网格由主渲染器的 `alphaMode:"BLEND"` 列表绘制（`depthWrite:false`，不投影）；贴图经绝对 URL 异步加载。
  - 旧书房壳体/家具/露台/屋顶/柱/旧书架桌椅植物移除；保留并重新安置全部交互锚点（`room-layout.ts`）：两组书架（客厅北墙电视两侧壁龛，共 18 格，每格假书随法线/侧向排布）、阅读躺椅/边桌与阅读相机/书页、书桌+笔记本+OS 投影/点击、风铃、钓鱼渔具/栈桥/鱼群/瀑布/云林/海鸥/环境音景及主题。碰撞盒、A* 地板寻路（`floorDistance` 用 `ROOM_FLOOR_Y`）、默认相机（`(2.55, 4.18, -4.3)` 走道机位，横屏 yaw π−0.25 / 竖屏 π−0.22）同步更新。
  - 海岸分块 + CPU 视锥剔除：`coast-scene.ts` 按三角质心格点把地形（70 m）、礁石（32 m）、近景植被（24 m）、远景植被（32 m）、栈桥（8 m）切为 189 个独立 chunk，每帧 `scene-world.update` 传 `viewProjection` → `coast.updateCull`（`frustum.ts` 六平面 AABB 测试，castShadow 分块安全边距 18 m）；诊断 `data-room-coast-cull=visible/total:visibleTris/totalTris`。默认机位实测 `74/189:302420/468704`。
- **实测**（dev 43235 / 生产预览 43233，1440×900@2x，Chrome WebGPU）：
  - `data-room-renderer=webgpu`、`quality=cinema`、`antialias=msaa`、`dpr=2.0000`、`villa=core+annex`、`coastCull=74/189:302420/468704`、rAF 60.01 fps（dev）/ 58.99 fps（生产预览）、0 console/page error。
  - Villa meshlet 统计（2026-12-24 重烘焙后）：core-double 可见 26,785 / 128,992 tris、core-solid 52,197 / 217,092、annex-solid 4,908 / 53,692、annex-double 9,466 / 87,596；合计 93,356 / 487,372（cull 80.85%），四包均为 `forward-1x` + BVH + two-pass Hi-Z。
  - 测试：空间单测 26 文件 / 165 项全过（新增 `frustum.test.ts` 3 项与 `coast.test.ts` 分块视锥剔除 1 项）；`pnpm -w run check` 0 errors / 3 既有 warnings；空间 E2E 40 passed / 8 skipped；构建预算 HTML 48,793/51,200、CSS gzip 23,471/25,600、入口 gzip 7,862/8,192、递归 gzip 947,298/1,048,576。
- **缓存失效（2026-12-24）**：`manifest.json` 写入内容哈希 `version`（当前 `8c45bffcc5f7`）；`villa-runtime.ts` 先以 `?rev=` 取 manifest 再给所有 g4pack/透明网格/材质/贴图 URL 拼 `?v=<version>`；`villa-runtime.js` 动态加载带 `?v=` revision。静态服务器与 nginx：`/reader/villa-runtime.js` 与 `/reader3d/villa/manifest.json` 改为 `no-cache`（其余 `/reader3d/` 维持长缓存）。

## 引擎升级 1.7.4 → 1.9.0（2026-12-26）

- `@gelatin/engine` 升到 `1.9.0`（1.8.0 写实光照/表面/散射能力 + 1.9.0 稳定性修复，向后兼容 `G4PACK_VERSION=1`/`WASM_ABI_VERSION=7`）；`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 同步加入 `@gelatin/engine@1.9.0`（pnpm 10 CI/Docker 兼容）。
- 新增可用能力（本轮先完成基线升级，后续专项接入）：`defineMaterial` 顶点位移 `positionOffset`/`vertexNormal`/`maxDisplacement`、`bandLimit: true`、`relief: 'pom'`；`leafLighting`/`scatterCollapse` 散射植被；`bakeLighting`/`bakeSurfaceMasks`/`bakeScatterSkyMap`/`bakeOctahedralImpostor`；4×MSAA cutout 平滑边、SSSS 薄组织透光、LTC 面光源、能量守恒 SSR/`ssrVndf`、DDGI、3/4 级 CSM、froxel fog、`gpuCull`、`deferMaterialVariants` 等。
- 兼容性验证：`pnpm -w run check` 0 errors / 3 既有 warnings；空间单测 26 文件 / 165 项通过；空间 E2E 40 passed / 8 skipped（Chrome 通道）。
- 构建预算：递归依赖因 1.9.0 新模块（`bake/lighting.mjs`、`gpu/renderer-ops.mjs`、`gpu/ltc-decals.mjs`、`field/band-limit.mjs` 等）由 947,298 增至 **1,100,976 B gzip**（+153,678 B）；`scripts/check-spatial-budget.ts` 的递归上限随之从 1 MiB 调到 1.25 MiB（1,310,720 B）继续兜底（HTML 48,517/51,200、单 CSS gzip 23,471/25,600、入口 gzip 7,861/8,192 不变）。
- 许可与来源记录不变（Villa Nova 仍受 Lotlight Studio Asset licence 1.0 约束，仅作为完成项目集成部分分发）。

## 2026-12-27 返工：原版棕榈恢复、植被分布重排、3D 后台加载与暗色进度卡

- **原版棕榈恢复**：阶段 1 的 alpha-cutout 叶片卡片/图集/散射层撤回（删除 `coast-foliage*.ts`；`coast-flora.ts`/`coast-scene.ts` 回 `a0df10c5`）；恢复原版多边形羽状叶几何与 `coast-flora` 字段材质；清理 `roomFoliage`/`roomFoliageSky`/`gelatinScatterLayers` 诊断与注入。阶段 2 的 `anisotropy:16`/`compactTextures:true` 保留。
- **植被分布**：`coast-scene.ts` 所有植被（棕榈/灌丛/海葡萄/草/高地灌木/海岸树/云林）改为内陆坡地采样 `sampleInland`：沙盘与浅滩（above < 1.5m）零植被，海拔加权 `altitudeBias`（0.16→1）使密度随高程上升；移除沙滩前景灌丛/草簇/三角梅；Villa 资产 `White sand cove` 花箱（Coral blossom/Bougainvillea）在 `villa-runtime.ts` 运行时过滤（不重烘焙资产）。
- **3D 后台加载**：入口 `index.ts` 首屏 `load` 后 `requestIdleCallback` 后台初始化引擎；加载进度改右下角非阻塞浮层（`loading-screen.ts` 可收起，小游戏折叠进 details 按需加载）；加载期间 2D 可读可滚动未 `inert`；用户加载期已滚动/点击则保持 2D，就绪后不重初始化、点「进入 3D 海景书房」瞬时切入；未交互就绪后自动进 3D。文章页 `island.ts` 在 `load` 后后台预加载隐藏的 3D overlay（`visibility:hidden` 保留尺寸），点击 `data-room-enter-3d` 或 `?view=3d` 瞬时切入；overlay 实现拆到 `article-overlay.ts` 懒加载 chunk；`check-spatial-budget.ts` 入口预算改按入口+静态闭包计量（7,381/8,192）。
- **暗色进度卡**：`loading-screen.ts` 颜色全部取阅读层主题变量并加 `.dark` 深色映射（卡片/进度条渐变/阴影）；E2E 断言亮→暗亮度下降。
- **验证**：`pnpm -w run check` 0 errors；单测 26 文件/165 项；空间 E2E 41 passed/8 skipped；SSG E2E 76/76；预算全过（HTML 48,517/51,200、CSS 23,471/25,600、入口 7,381/8,192、递归 1,103,213/1,310,720）；生产预览 0 error。

## 植被着色器专项：alpha-cutout 叶片卡片 + 散射实例化（2026-12-26，阶段 1；2026-12-27 已撤回）

> 2026-12-27 用户反馈「原版叶子才是对的，现在根本对不上」：本节的叶片卡片/图集/散射层已整体撤回，`coast-flora.ts`/`coast-scene.ts` 恢复到 `a0df10c5` 的原版多边形羽状叶与 `coast-flora` 字段材质；单纯重画图集（细长羽片）仍无法匹配原版，后续不再沿用。以下内容仅作历史记录保留。

- **叶片图集 `coast-foliage-atlas.ts`**：纯 JS 512² RGBA（4×2 格 / 128×256），8 种叶片：棕榈羽状叶、滨岸扇叶、海葡萄圆叶、沙丘草穗、雨林冠层枝叶、高地灌木枝、三角梅苞片、阔叶；SDF 抗锯齿绘制，透明区 RGB 填基色避免过滤黑边；`srgb:true` raw rgba 上传只占 1 层外部纹理（≤1024 px，不触发纹理数组降档）。
  - 2026-12-27 修复：`palmFrond` 初版画成 13 对宽卵形叶、几乎糊满整格（椰子树形似蕨类），已改为弯曲叶轴 + 22 对细窄尖锐羽片（中段最长、外段微垂、羽片间留透明缝隙、逐片色调微差），alpha 覆盖率 0.576 → 0.449；`coast-foliage.test.ts` 增补逐行多段 alpha 与覆盖率区间断言。
- **叶片卡片 `coast-foliage.ts`**：`addCard` 分段弯曲叶片卡（逐环法线、收腰、前弯、sway 0.04→0.95、顶点色明暗）；`buildPalmCrownLods` 近 18 叶×4 段 / 远 10 叶×2 段；`buildFoliageTemplates` 12 套近/远叶簇模板；`packFoliageInstances` 走 `packCompactScatterFlat`（32 B/实例：全向 quat + RGB555 tint + 8 bit bend + 8 bit seed）；`foliageMaterialInput` = `alphaMode:"MASK"`、`alphaCutoff:0.42`、`doubleSided:true`、`wind:0.42`、`windFreq:1.15`（透光由引擎 `leafLighting` 的 `through` 提供，未启用 `sss` 以免触发全局 SSS trait）。
（已撤回）**场景接线 `coast-scene.ts`**：树干改为 `buildCoastPalmTrunk` / `buildCoastCoastalTree(foliage=false)` / `buildCoastCloudForest(foliage=false)` 合并网格（`coast-trunk` FieldMaterial + 树皮噪声细节）；叶簇全部走 scatter；棕榈树冠挂在 `coastPalmCrownAnchor()`（随 yaw/scale/heightScale 变换），其余按 `cardLift * heightScale` 抬到树冠/灌木高度；前景灌木/三角梅/草簇迁出 `VILLA_FOOTPRINT` 到沙滩前沿与两翼。
- **17 层 scatter LOD**：7 近层（`maxDistance:38, rangeFromOrigin:true`，`castShadow:true`）+ 6 对应远环（`minDistance:38`，共享同一份 records 缓冲，不重复打包）+ 4 远景全量层（`maxDistance:0`）+ 高地灌木远环；高树冠层 `receiveSkyMap:false`。数值：`near:295 / far:418 / instances:713 / layers:17 / species:7`（`data-room-foliage`）。
- **天空可见度图**：首屏就绪 1.4 s 后 `viewer.bakeScatterSkyMap({bounds:[-46,-34,46,48],resolution:96,samples:16,strength:0.85,maxDistance:36,groundHeight:coastHeightAt})`，约 230–380 ms，`data-room-foliage-sky: pending→baked`；贴地散射在檐口/树冠下环境天光自然变暗，直射阳光与阴影不变。
- **纹理显存**：`render-quality.ts` 开 `compactTextures:true`，纹理数组从 `2048²×34 层` 拆成 `2048²×9 层 + 1024²×17 层`，`texture-atlas-enlarged` 警告消失。
- **测试/验证**：`pnpm -w run check` 0 errors/3 既有 warnings；空间单测 27 文件 / 171 项（新增 `coast-foliage.test.ts` 6 项）；空间 E2E 40 passed / 8 skipped（Chrome 硬件 WebGPU，新增 `data-room-foliage` 与 `data-room-foliage-sky=baked` 断言）；构建预算 HTML 48,517/51,200、CSS gzip 23,471/25,600、入口 gzip 7,861/8,192、递归 gzip 1,107,055/1,310,720；生产预览 43233 实测 `foliage`/`foliageSky=baked`/`coastCull=67/187:242934/330940`/`villa=core+annex`/0 error；帧率海边/看海 60.2–60.4 fps，室内默认视角 42–43 fps 与 HEAD 基线一致（既有 SSR 室内开销，非本轮回退）。
