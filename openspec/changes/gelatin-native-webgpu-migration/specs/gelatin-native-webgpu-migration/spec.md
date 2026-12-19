# Spec: gelatin-native-webgpu-migration

## R1 书房零 Three.js / 原生 Gelatin WebGPU

- package.json、lockfile 与源码不再依赖或导入 `three` / `@types/three`；渲染全部经过 `@gelatin/engine` `mountViewer({preferredBackend:'webgpu',strictBackend:true,quality:'high',msaa:4})`。
- 保持既有 `data-room-renderer="webgpu"`、`quality="high"`、`antialias="msaa"` 诊断、WebGPU 不可用直接 2D、无 WebGL 回退。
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
