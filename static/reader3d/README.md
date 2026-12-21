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
