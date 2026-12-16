# Tasks: reader-room-webgpu-polish

- [x] 杂志相机上下外景安全边距（顶部 24%/底部 26%）与 HUD 避让；列顶/列底构图调整；滚动列切换与 E2E（`magazine-column-2.png`、负 scroll 顶部外景断言）
- [x] 3D 笔记本电脑可点击：`raycastLaptop` 命中屏幕/键盘/底座、`projectLaptopHit` 诊断、`activateComputerFromPointer`；投影屏幕 UI 键鼠输入、离桌恢复；E2E 验证
- [x] 引擎迁移 Three.js WebGPURenderer（无 WebGL 回退）：`backend.isWebGPUBackend` 校验、PMREM/材质/VSM 静态阴影/CanvasTexture/InstancedMesh；无 WebGPU/adapter 直接 2D 并隐藏 3D 入口；诊断 `data-room-renderer=webgpu` / `quality=high` / `antialias=msaa`
- [x] gaubee OS 投影电脑：桌面/写作（localStorage 草稿、字数、Markdown 预览/复制/导出 .md）/藏书检索/浏览器；x.gaubee.com 登录链路调研（auth.gaubee.com → GitHub OAuth scope `repo user read:org`，iframe localStorage 沙箱不可读，改为新标签外链）；OS 字号放大后视觉复核
- [x] 写实模型接入：mint_albatross InstancedMesh 飞群、mint_seagull 露台停栖、mint_wind_chimes 物理风铃视觉（程序化 fallback 保留）；来源与 CC0 记入 `static/reader3d/README.md`；Poly Haven 沙发/扶手椅来源核对
- [x] 更新空间 E2E/单测/预算：相关单测 140/140；空间 E2E 37 passed + 8 opt-in skipped；SSG E2E 76/76；Rust 113/113；原生 Chrome 硬件定向 3/3；构建预算 HTML 48,168/51,200、CSS gzip 23,538/25,600、空间入口 7,512/8,192、递归 365,735/524,288；M6 WebGPU 60.0–60.3 fps、0 page errors
- [x] 提交（`b2e9054f`）、push main、GitHub Actions `deploy-docker.yml` run `49887262977` 成功（Docker Hub digest `sha256:8f3117a8a797c55a7959be96e370d5598be8f4c133076996588075bf54a3360b`）、1Panel 通知/自动拉取后香港源站更新完成（19:59 UTC 线上新 `spatial-room.js` 与模型 200）
- [x] 线上冒烟：首页 `renderer=webgpu` / `quality=high` / `antialias=msaa` / 38 鸟 / laptop 可点 / 0 errors；`/pages/article/articles/0061.5g6g-apps?view=3d` 进入年卷阅读并输出分享 URL `https://gaubee.com/pages/article/articles/0061.5g6g-apps?view=3d`
