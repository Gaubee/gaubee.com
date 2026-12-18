# Tasks: gelatin-native-webgpu-migration

- [x] 移除 `three` / `@types/three`；新增 `@gelatin/engine@1.7.3`；重命名 `three-*` 为 `scene-*`
- [x] 实现本地 Gelatin 场景层：数学、BufferGeometry/几何体/CanvasTexture/PBR 材质、场景、灯光、Camera、Raycaster、RoomRenderer（场景同步、动态 CanvasTexture、GLTF 加载）
- [x] 书房引擎与资源迁移：GLTF/HDRI、灯光/阴影、海面、书页 CanvasTexture 更新、翻页、电脑 OS 投影与点击、钓鱼/风铃/鸟群/风铃
- [x] 海岸世界：vendor MIT Ultra Water 15 场景 + LICENSE/notices；书房 HUD 全屏入口（暂停/恢复）；`/coast/` 独立页与首页链接
- [x] 测试：空间 E2E 38 passed / 8 skipped（含新海岸测试）；SSG E2E 76/76；空间/阅读单测 140/140；全量单测 1009 passed（4 个既有无关失败）；Rust 113/113（一次并行抖动后单独通过）；原生 Chrome 4/4
- [x] 性能与预算：原生预览 1440×900 60.0–60.3 fps、就绪 3.9s、319 draw calls/987k tris、0 GPU 校验错误；预算通过 HTML 49,232/51,200、CSS gzip 23,565/25,600、入口 8,115/8,192、递归 886,657/1,048,576 B
- [ ] 提交推送、CI 镜像与香港源站更新、生产冒烟（房间 WebGPU + 海岸 overlay + `/coast/`）
