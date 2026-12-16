# Tasks: 海景书房与沉浸阅读改造

> 2026-12-15 用户批准：海景开放书房、碰撞镜头、真实翻叶、手机页跟随、全月事件杂志、HTML-in-canvas、柜沿铭牌、HUD 索引和电脑搜索。2026-12-15 追加目标：夏威夷景观、移动可读性、沉浸/自由模式与可选姿态控制。此前基线测试不代表新增体验通过。
>
> **2026-12-16 Owner 要求全面重做**：全部丢弃旧 3D 场景细节与程序化模型/材质，不再做 PixiJS 局部修补。

## 追加目标：Three.js 场景全面重做（2026-12-16）

- [x] 删除旧 PixiJS 引擎、程序化岛屿/棕榈/海面/盒体模型、材质及 `pixi.js`/`@pixi/3d` 依赖；新引擎 `src/lib/spatial-room/engine.ts` + `three-world.ts` + `three-assets.ts` + `three-pages.ts`。
- [x] 引入真实 CC0 Hawaii 环境：GiantCowFilms Lava Beach 4K AVIF 天空穹顶 + 1K Radiance HDR PMREM 图像照明；Poly Haven glTF 家具与植物；PBR 木露台/柚木/麻编毯与水面法线贴图全部转 AVIF；主家具/植物 2K AVIF。
- [x] 半开放建筑：灰泥侧墙/后墙、柚木框架与百叶顶棚，向海一面开放；书架与电脑桌（铝合金 MacBook 风格笔记本，无 Apple 标识、屏幕与背盖嵌入站点圆形 LOGO）位于室内，阅读躺椅面向海面。
- [x] 光照与性能：HDRI IBL/PBR 反射 + 真实太阳 VSM 柔和阴影（静态缓存）+ 接触阴影 + 暖色反弹补光 + 灰泥微纹理；移除 GTAO 与平面镜反射水体（单通道 PBR 法线海面），恢复原生 MSAA，硬件 Retina 起始 DPR 1.75 并按帧时间自适应；软件 WebGL 使用轻量直出与分辨率预算。
- [x] 书页排版与三档字号：桌面 body 24/38（投影 ~18.75 px）、平板 28/42（~19.75 px）、手机 36/52（17.62 px ≥17）；行用合法 `span.line`，scoped CSS；英文单词不在中间硬切；桌面版式收密、页眉页脚比例重调。
- [x] 原生 HTML-in-Canvas（Chrome 157+）：`content="drawable"` + `drawable` + `requestPaint()`/`paint` + `ctx.drawElementImage()`（1.5× 画布）直接绘制 live HTML 页并上传 Three CanvasTexture；页面 canvas 通过投影单应矩阵 CSS matrix3d 与 3D 书页四角对齐；原生支持书内链接点击、鼠标拖选文本、移动端长按选择与无障碍；`data-room-page-backend=native-html-canvas` 与 `data-room-page-interaction=native-html-canvas` 实测。
- [x] 兼容回退：无原生 API 时使用投影 DOM 覆盖层（`dom-fallback`）保留链接/选择/翻页交互，纹理走 SVG `foreignObject` 光栅化（再失败 Canvas2D）；隐藏/翻页时覆盖层 `inert` + `aria-hidden` 并清除隐藏选区，销毁/回退/上下文丢失移除层与注入样式。
- [x] 指针/触控翻页与镜头：点击书页（非链接、非拖选）或竖屏左右分区/底部按钮触发翻页；24 段弯曲纸叶 + 深度压缩并等待纹理就绪；桌面/竖屏翻页、焦点切换、缩放、看海、专注均用平滑 cameraTransition；打开书不再在 taking→opening 阶段瞬跳；章节标题搜索修正空页/短行反向包含误命中。
- [x] 交互补充：2D 退出/回退后显示「进入（重试）3D 海景书房」按钮；移除沉浸模式与模式切换，只保留 FPS 自由视角（拖动环视、双击/按钮 Pointer Lock、Shift 加速、Esc 释放、不可用时明确提示）；书本改为真实物理尺寸。
- [x] 地板点击 A* 寻路：`walk-navigation.ts` 纯逻辑 2D 栅格 A*（octile 启发、家具半径外扩、禁穿角、最近可走目标、贪心通视平滑）+ 引擎射线地板拾取（家具遮挡/边界判定）、自动转向行走、目标地面标记、手动输入/取书/电脑/暂停中断；手动移动碰撞盒统一拉伸至头顶避免穿低矮家具；`data-room-walk=idle|walking` 与 `data-room-walk-path` 诊断，7 项 A* 单测覆盖绕障/拐角/占位/越界/封死/起点在障碍。
- [x] 保留阅读/交互契约：WebGL2 预检与静态回退、18 本书架实体、HUD/电脑搜索/事件章节定位、手机 ≥17 CSS px 投影、物理翻页、FPS 单模式、传感器授权与 cgroup 清理。
- [x] 验证（2026-12-16 追加）：类型检查 0 errors（3 个既有 Svelte warning）、空间单测 114/114、静态服务器 Rust 113/113；最终生产预览空间 E2E 30/30（8 项 opt-in 视觉收据默认跳过）；原生 Chrome 159 硬件路径定向 E2E 4/4 通过（FPS 单模式/Pointer Lock 回退、地板 A* 自动寻路、WASD 取消寻路、原生 HTML 活页链接/选区/指针与 HUD 翻页）；四视口明暗视觉收据 8/8（`tests/jules-scratch/spatial-room/three-hawaii-final-2026-12-16-v4`）；硬件 M6 Metal 探针 60.2 fps / `msaa` 通过。构建预算通过（HTML 47,035/51,200 B，CSS gzip 23,538/25,600 B，入口 4,656/8,192 B，递归 238,585/524,288 B）。WebGPU 保持关闭，未伪报。真实浏览器 Pointer Lock 锁定与真机传感器仍待人工验收，自动化无头环境 Pointer Lock 拒绝分支已验证。

## 实现

- [x] 更新 proposal/spec，递归预算调整为获批的 512 KiB。
- [x] 原生 HTML-in-canvas 能力探针、DOM 页面排版与兼容后端接口。
- [x] 开放海景/阅读座位、书架/杂志架/电脑与长条铭牌。
- [x] 镜头球扫掠/滑动、自动路径、落座与归架恢复，不穿家具。
- [x] 全月 events 清单、静态月刊正文/目录、篇章锚点与全量轻量目录。
- [x] 左右页始终物理存在、正反纸叶翻转/弯曲与页序；竖屏页焦点镜头跟随。
- [x] 折叠 HUD 索引、电脑场景搜索、结果取阅及事件篇章直达。
- [x] 取消/回收：关闭/resize/DPR/字体/图片/隐藏页，有限纹理与加载缓存。

## 验证

- [x] 相关单测：空间书房 server/client 共 143/143 通过，覆盖碰撞、月分组、翻叶状态、HTML 分页、地形和树冠网格等。
- [x] 类型检查、production build 与预算通过：入口 4,359/8,192 B、递归 473,397/524,288 B、首页 HTML 46,668/51,200 B、最大 CSS gzip 23,533/25,600 B。
- [x] 四视口/明暗 E2E：25 项交互 + 8 项视觉收据通过；覆盖取阅/翻页/触控/竖屏、DPR、resize、Hawaii 环境终态和水面/阅读截图。
- [x] 月刊目录/事件篇章定位、HUD 索引、电脑搜索与服务不可用时的目录降级；完整生产 E2E 已通过。
- [x] 原生 HTML-in-canvas 与兼容后端分别验证；Chrome 158 原生纹理实测正确，兼容路径由 Playwright 覆盖。
- [ ] 独立代码与视觉复核；动作录屏、硬件与软件光栅证据分开。
- [x] 专用预览 HTTP 200；留在隔离 worktree，不提交、不推送、不合并、不部署。

## 追加目标：夏威夷视觉、移动阅读与姿态控制（2026-12-15）

- [x] 纯色远景替换为 Hawaii 360°全景（CC0 Lava Beach，2K JPEG 回退 + 1K HDR IBL），叠加多尺度波形海面、岛屿高度场与棕榈/阔叶；木、织物、礁石使用程序细节材质；启用色调映射与阴影。
- [x] 开放式海景构图：侧墙移除，保留真实世界坐标的书架、电脑、阅读座位与 Hawaii 海岸全景。
- [x] WebGL2 稳定路径保留；ego Chrome 158 观察到 Pixi WebGPU GPU render target 抛 `configure` null 并全透明，故默认关闭，待该路径独立验收后再开启；不伪报 WebGPU。
- [x] 手机正文排版从 26/38 增至 36/50，同步 Canvas 与 HTML 后端；增加投影字号诊断 `data-room-reading-font-px` 与 17px E2E 门槛。
- [x] 默认沉浸模式点击操作、自由观察拖动、看海/专注/缩放 HUD；姿态传感器默认关、按手势请求权限、校准/滤波/受限角度与关闭清理。
- [x] 视觉复核：SwiftShader/WebGL2 四视口明暗收据已生成并检查；海水高光压低、岛屿轮廓改为自然缓坡、前景结构移出主视线、棕榈叶改为展开叶冠；仍不宣称照片级效果。
- [x] 生产全量 E2E 与新字号回归、手机边界和传感器 HUD 回归：25 项通过，8 项 opt-in 视觉收据默认跳过；手机投影字号、电脑回归、WebGL2 静态回退均通过。
- [ ] 硬件 GPU 与真机姿态传感器需单独核验；WebGPU 目前明确不启用。
