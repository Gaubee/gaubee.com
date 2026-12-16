# Spec: reader-room-webgpu-polish

## R1 杂志滚动与镜头构图

- 事件月刊仍为 4 开 3 列排版；垂直滚动驱动相机沿当前列移动。
- 起始/切换到新列时：镜头上方保留可见外景边缘（杂志页面上沿低于视口顶部），聚焦该列上半部分。
- 滚动到底时：杂志页面底沿位于底部 HUD 安全区之上，露出页面下方外景；继续滚动才切换下一列顶部。
- 反向滚动回上一列/上一页行为对称；HUD 不遮挡可读行。

## R2 笔记本电脑仿真

- 3D 桌面电脑的屏幕、键盘、底座等可点击命中；点击后相机平滑进入电脑视角并显示与屏幕四角对齐的投影电脑 UI。
- 投影 UI 的搜索输入框自动聚焦，可用真实键盘输入、鼠标点击检索/结果/离开；Escape/离开电脑恢复原视角。
- 点击不再穿透到地板寻路/取书。

## R3 WebGPU-only 3D 与 2D 回退

- 3D 场景由 Three.js WebGPURenderer 渲染，`data-room-renderer="webgpu"`、`data-room-quality="high"`、原生 MSAA。
- 启动前探测 `navigator.gpu` 与 adapter；无 WebGPU、adapter/device 创建失败或初始化落到非 WebGPU 后端时直接显示 2D 静态内容，不运行 WebGL 回退渲染。
- 原有 2D 静态内容、no-JS、链接/返回、3D 入口按钮语义保留；文章/月刊/年卷 2D↔3D 与分享路由继续工作。
- 保持 4 开杂志、双向翻页、原生 HTML-in-Canvas、鸟岛/海鸟/钓鱼/风铃、TAP/A* 等功能与 M6 60fps、预算门禁。

## R4 gaubee OS 投影电脑与写作

- 3D 笔记本仍是书桌上的可点击实体；命中屏幕/键盘/底座后进入电脑视角，投影屏幕显示仿操作系统界面（顶部菜单栏、桌面图标、底部 Dock、时钟）。
- 桌面应用：写作（草稿标题/正文自动保存到 localStorage、字数、Markdown 预览/复制/导出 `.md`、草稿切换与删除）、藏书检索（复用 `/api/search` 与静态目录降级，点击结果可直接进入阅读）、浏览器（新标签打开 x.gaubee.com 并说明 GitHub OAuth 登录链路）。
- 真实键盘与鼠标在投影 UI 内可用：打开应用时聚焦对应输入；离开电脑或 Escape 恢复场景，重开电脑保留上次 draft；点击笔记本不穿透到地板寻路/取书。
- x.gaubee.com 登录：跳转 `auth.gaubee.com/auth/github?origin=https://x.gaubee.com` → GitHub OAuth（scope `repo user read:org`）→ 回调后 token 存 `gaubee_x_token`；因 iframe 内无法读取 localStorage（NSH 沙箱拒绝访问），书房 OS 采用新标签外链而非 iframe。

## R5 写实生灵与风铃模型

- 鸟群与停栖海鸥使用 CC0 Mint 写实 GLB 模型（wandering albatross 实例化飞群、seagull 停栖露台边），保留确定性滑翔/侧倾轨道与两座玄武岩鸟岛/浪花/灌木。
- 檐下风铃视觉使用 CC0 Mint wind chimes 模型，保留 7 管物理碰撞模拟、Web Audio 合成音、声音开关、轻摇冲量；整体随撞锤/风轻微摆动。
- 模型资产与来源记入 `static/reader3d/README.md`；缺少模型时保留程序化 fallback。
