# Change: 书房 WebGPU 单一 3D 路径与杂志/电脑交互打磨

## Why

Owner 2026-12-17 体验反馈（本地 43217 预览）：

1. 杂志滚动相机铺满整个镜头，底部 HUD 遮挡内容；开始时镜头上半部没有留给远景，滚到底时也没有露出下半部外景；切到新列时应聚焦杂志上半部分。
2. 桌上的笔记本电脑点击无反应，键盘/鼠标不工作；需要真正可点击的 3D 笔记本电脑与可输入的电脑仿真界面。
3. 不再支持 WebGL 回退：3D 仅使用 WebGPU，不支持 WebGPU 的浏览器直接显示 2D 模式。
4. 电脑里要有软件，最好能写作；调研能否接入 x.gaubee.com（仿 OS 界面）。
5. 鸟和风铃的模型能真就真；核对沙发模型来源并检索 GitHub 收藏与开源站点。
6. 继续循环迭代打磨，验证后推送到官网。

## What Changes

- 杂志 4 开 3 列相机：每列垂直滚动范围包含页面上/下外景安全边距；初始/新列顶部露出镜头外景（上半区），底部滚动时在 HUD 上方完整露出页底与下半区外景；列底继续滚动切到下一列顶部并保持顶部聚焦。
- 笔记本电脑仿真：射线命中屏幕/键盘/底座/机身即可进入电脑专注视角并打开投影屏幕 UI（搜索框自动聚焦，键鼠输入/点击结果/离桌恢复可用）；桌面外景中的电脑可点击。
- WebGPU 渲染：Three.js `WebGPURenderer` 替代 `WebGLRenderer`，`PMREMGenerator` 走 WebGPU 版本；启动前能力探测，仅 WebGPU 后端可用时才进入 3D；无 WebGPU/初始化失败直接走静态 2D。更新诊断 `data-room-renderer="webgpu"`、`data-room-quality="high"`、`data-room-antialias`。
- gaubee OS 投影电脑：桌面/写作/藏书检索/浏览器；写作自动保存与 Markdown 预览/导出；浏览器新标签打开 x.gaubee.com（说明 auth.gaubee.com→GitHub OAuth 链路）。
- 写实模型：Mint CC0 wandering albatross（飞群）/seagull（露台停栖）/wind chimes（物理风铃视觉）；Poly Haven CC0 沙发/扶手椅来源确认并记入 README。
- 测试与发布：Playwright 启用 WebGPU 参数；回退测试改为无 WebGPU → 2D；保留原生 HTML-in-Canvas/杂志/翻页/分享/性能覆盖；构建预算、M6 60fps、提交并推送上线。
