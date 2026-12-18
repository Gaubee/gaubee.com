# Spec: gelatin-native-webgpu-migration

## R1 书房零 Three.js / 原生 Gelatin WebGPU

- package.json、lockfile 与源码不再依赖或导入 `three` / `@types/three`；渲染全部经过 `@gelatin/engine` `mountViewer({preferredBackend:'webgpu',strictBackend:true,quality:'high',msaa:4})`。
- 保持既有 `data-room-renderer="webgpu"`、`quality="high"`、`antialias="msaa"` 诊断、WebGPU 不可用直接 2D、无 WebGL 回退。
- 保持书架、取书/放回、3D 纸页 CanvasTexture、4 开 3 列杂志滚动镜头、年卷、双向翻页、HTML-in-Canvas/SVG 回退、OS 电脑（点击/写作/搜索/浏览器）、钓鱼、风铃物理、鸟群/鸟岛、A* 地标、主题与移动端布局功能；全部既有空间 E2E 通过。
- 硬件 M6 1440×900 60fps、0 GPU 校验错误、0 页面错误。

## R2 Ultra Water 海岸世界

- 书房 HUD 提供「海岸」入口，全屏覆盖层加载本地 `/reader3d/ultra-water/index.html`；打开暂停房间渲染并设置 `data-room-coast="open"`，关闭恢复房间交互与 ticker。
- 提供 `/coast/` 独立页面（带「返回海景书房」/「返回头版」）与首页「海岸漫步」链接。
- 上游 15 个原生 WebGPU 场景（Beach walk、Breakers、Lagoon、Underwater、River、Waterfall、Headwaters、Aerial、Jet ski chase、Surf run、Pier dive、Flotsam、Surf rock、Open ocean、Golden hour）可切换，包含海水/海滩/山体/岩石/鱼群/珊瑚/棕榈/瀑布/喷溅等全部程序化内容；保留 MIT/三方声明。

## R3 首页默认 3D 为 Gelatin Ultra Water 海岸世界（2026-12-19）

- 首页 `/` 支持 WebGPU 且非 `?view=3d` 深链且非文章 overlay 模式时，默认全屏展示 Gelatin Ultra Water 海岸世界（iframe `/reader3d/ultra-water/index.html`，15 场景、Beach walk 60fps），`data-room-state="coast"`、`data-coast-overlay`、`data-room-coast="open"`。
- 顶部栏提供醒目的「进入海景书房」按钮（`data-room-action="coast-enter-room"`）；点击后移除海岸覆盖层、push `?view=3d`、按需加载 Gelatin 原生书房引擎并进入书架；书房 HUD「海岸」可全屏切回海岸，关闭恢复书房。
- 海岸主入口阶段不请求房间引擎 chunk；WebGPU 缺失/adapter 拒绝直接回落静态 2D（无海岸 iframe、无房间引擎、隐藏入口按钮）；`?view=3d` 深链/文章 2D 按钮不受默认海岸影响。
- 覆盖层逻辑拆分为动态 chunk `coast-overlay.ts`，空间入口 gzip 7,975 B < 8,192 B；递归依赖 887,335 B < 1 MiB。
