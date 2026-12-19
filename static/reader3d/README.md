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
- `waternormals.avif` — Three.js examples water normal map (MIT project asset) — https://github.com/mrdoob/three.js/blob/dev/examples/textures/waternormals.jpg

## Procedural additions (2026-12-17)

No additional external assets are downloaded for these; all geometry/materials are generated in code:

- Procedural basalt bird islands (Mokulua-style twin sea stacks + distant stack), vertex-colored rock/vegetation/guano with a generated rock texture, foam rings and instanced scrub (`three-wildlife.ts`).
- Fallback procedural seabird flocks (only used when GLB models are absent; production uses Mint CC0 albatross/seagull GLBs below).
- Deck fishing gear (rod rack, two rods, tackle box, bucket, landing net), animated active rod/line/bobber/ripples/fish (`three-fishing.ts`).
- Wind-chime physics/audio (procedural visuals only used as fallback; production renders the Mint CC0 GLB below) with physically simulated clapper/tube collisions and synthesized Web Audio metal-bar tones (`three-chimes.ts`, `wind-chime-physics.ts`, `wind-chime-audio.ts`).

## Realistic bird & wind-chime models (2026-12-17)

Downloaded from Mint's free CC0 3D model library (CC0 1.0, no attribution required):

- `models/mint_seagull/mint_seagull.glb` — https://mint.gg/free-3d-models/seagull (18,824 tris, PBR diffuse/ORM/normal)
- `models/mint_albatross/mint_albatross.glb` — https://mint.gg/free-3d-models/wandering-albatross (18,642 tris, PBR diffuse/ORM/normal)
- `models/mint_wind_chimes/mint_wind_chimes.glb` — https://mint.gg/free-3d-models/wind-chimes (19,052 tris, PBR diffuse/ORM/normal)

The 3D room uses these as instanced perched/flock albatross & seagull visuals and as the hanging wind-chime visual, while collision sound remains driven by the physical clapper/tube simulation.

## Fused Ultra Water coast (2026-12-19)

Ultra Water 的独立 HTML 世界已移除：书房与海岸现在是同一个 `@gelatin/engine` WebGPU 场景，不再使用 iframe 或覆盖层。

从 [IanCadle/gelatin-ultra-water-native](https://github.com/IanCadle/gelatin-ultra-water-native)（MIT，commit `bd84ec7ee1d5c4525a9dbdda163841950f4a801a`）移植并改编进 `src/lib/spatial-room/coast-*.ts` 的内容：

- `coast-terrain.ts`：真实岛屿高度场 `islandHeight`、噪声函数、沙滩细部起伏与基于该高度场的岸线水深烘焙
- `coast-rocks.ts`：玄武岩裂隙/层理礁石几何（Mokulua 风格海蚀柱、礁石与近岸巨石）
- `coast-flora.ts`：弯曲树干、叶痕环与羽状叶的棕榈树几何，另加轻量灌木丛
- `coast-scene.ts`：引擎内置三阶 iFFT 海面 + 岸线破浪/浅水/湿沙，以及基于上游 shoal 鱼形几何的鱼群（含跃水鱼群）

海面、沙滩、礁石、棕榈/灌木、山体、鱼群与书房露台处于同一画布、同一相机、同一渲染栈。原始 MIT 许可证与第三方声明保留在 `src/lib/spatial-room/coast-upstream/`。上游项目没有鸟类模型；书房继续使用 CC0 Mint 信天翁/海鸥模型。

## 上游 v2.0.2 跟进与渲染升级（2026-12-19）

基线由 `bd84ec7` 跟进至 [IanCadle/gelatin-ultra-water-native](https://github.com/IanCadle/gelatin-ultra-water-native) v2.0.2（`b65fd6de6ed5cb34e34c9e109b7c2a8f0b7ce17b`）；`LICENSE` 与 `THIRD_PARTY_NOTICES.md` 已核对与上游一致。上游 v2 的大部分改动位于 `native/photo`、`native/realism` 与 `scripts/island/*` 的构建期变换；本项目按其思路在 `src/lib/spatial-room/` 内适配，不引入上游整页运行时：

- `coast-gulls.ts`：移植 `scripts/island/gull-flight.mjs` 的连续滑翔—扑翼、向心转弯 bank 与高度微分公式，生成 9 条跨海航线驱动 `mint_seagull` 实例（`coast-soaring-gulls`）。
- `coast-flora.ts`：新增热带阔叶雨林冠层树 `buildCoastCanopyTree`（近/远合并网格共 58 棵，并入 `data-room-coast` 的 `trees` 字段）。
- `coast-rocks.ts` / `coast-scene.ts`：玄武岩矿物分层与潮线苔藓顶点色、地形 128² 程序化法线贴图；地形接收 VSM 阴影，礁石、棕榈、灌木与云林投射阴影。
- 渲染：`mountViewer` 开启 SSR（`ssrStrength:1.0`、`ssaoStrength:0.8`、`shadowStrength:1.15`），`shadowBounds` 覆盖海岸 ±26 m；保留 4× MSAA 与原生 WebGPU。

加载体验（不依赖上游资产）：

- `loading-screen.ts` 显示真实阶段进度（目录 → 引擎 → 22 项资源计数 → 地形/海岸 → WebGPU 管线 → 首帧），完成/失败/停止都会销毁。
- `loading-game.ts` 为纯 Canvas 2D 小游戏「潮汐拾贝」（接贝壳/金贝壳、躲海胆、连击、键盘/触摸/指针）；加载屏与游戏是两个独立动态 chunk：4,638 B / 8,901 B raw（gzip 2,150 B / 3,244 B），不占入口与 CSS 预算。
