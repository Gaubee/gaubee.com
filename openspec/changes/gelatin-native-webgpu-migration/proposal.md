# Change: 书房全量迁移 @gelatin/engine 原生 WebGPU，并接入 Ultra Water 海岸世界

## Why

Owner 2026-12-18 决策：不再保留 Three.js，把书房与 Gelatin Ultra Water 海岸世界合成一个原生 WebGPU 引擎栈，并且不做 WebGL 回退或额外验证门槛。

现状问题：

1. 书房使用 Three.js `WebGPURenderer`；海岸展示使用 `@gelatin/engine`，存在两套渲染栈与两套着色管线。
2. Three.js 依赖 365 KiB gzip，室内渲染能力与海岸世界（FFT 海面、地形、植被、鱼群、瀑布等）割裂。
3. 上游 Ultra Water 是 MIT 许可的 100% 程序化原生 WebGPU 世界，与 `@gelatin/engine` 完全同栈，可直接复用。

## What Changes

- **书房全量迁到 `@gelatin/engine` 原生 WebGPU**：
  - 移除 `three` 与 `@types/three` 依赖，删除全部 `three` 导入；`three-*.ts` 重命名为 `scene-*.ts`。
  - 新增本地轻量场景层（`gelatin-math/geometry/materials/scene/renderer.ts`）：BufferGeometry 与几何体、CanvasTexture、PBR/Basic 材质、灯光、相机、射线拾取、场景同步全部基于 Gelatin viewer；保留 GLTF 家具、HDRI 环境、VSM 阴影、MSAA 4x、动态页面 CanvasTexture、书本/杂志/鸟/鱼/风铃/电脑 OS 功能。
  - 渲染循环使用 `viewer.advance(0,{waitGpu:false,resumeRealtime:false})` 由现有引擎 ticker 驱动；保持 60fps 与 M6 硬件。
- **接入 Ultra Water 海岸世界（全部 15 场景）**：
  - `static/reader3d/ultra-water/` 原样 vendor 上游 MIT `docs/index.html` + `LICENSE` + `THIRD_PARTY_NOTICES.md`（commit `bd84ec7ee1d5c4525a9dbdda163841950f4a801a`）。
  - 书房 HUD 快捷条/阅读条/指引新增「海岸 / 去海岸」入口：全屏覆盖层 iframe 加载海岸世界，打开时暂停房间 ticker，关闭销毁 iframe 并恢复；同时提供直接入口 `/coast/` 与首页「海岸漫步」链接。
  - 上游仓库没有鸟类模型（全仓检索无鸟资产）；书房保留 CC0 Mint 信天翁/海鸥，海岸世界覆盖海水、阳光沙滩、礁石/山、鱼群/珊瑚、棕榈/蕨类、瀑布河流等。
- **首页默认进入海岸世界（2026-12-19 追加）**：Owner 反馈“看到的还是原版/一步到位用上库”，将 Gelatin Ultra Water 从隐藏入口提升为首页默认 3D 主体验；书房降为顶部「进入海景书房」一键切换的次场景（不提前加载房间引擎）。
- **预算门禁**：空间递归依赖从 Three.js 栈的 365 KiB 增至 Gelatin 原生 WebGPU 栈 867 KiB；budget 上限由 512 KiB 调至 1024 KiB；海岸覆盖层逻辑拆为动态 chunk，空间入口保持 7,975/8,192 B。

## 2026-12-19 追加（Owner 裁决：要融合，不是两个）

Owner 明确否定「海岸覆盖层 ↔ 书房」双场景切换，要求真正融合：移除 `/reader3d/ultra-water/index.html` iframe、`coast-overlay.ts`、`data-room-state="coast"`、`/coast/` 独立页与「海岸」按钮；改为把 Ultra Water 的真实岛屿高度场、沙滩细节、玄武岩礁石、棕榈/灌木、鱼群与 iFFT 海面/岸线破浪全部移植进书房同一个 `@gelatin/engine` WebGPU 场景。首页 `/` 直接加载唯一世界，无 WebGPU 时仍保持 2D。相关实现位于 `coast-terrain.ts`/`coast-rocks.ts`/`coast-flora.ts`/`coast-scene.ts`，许可证保留在 `src/lib/spatial-room/coast-upstream/`。
