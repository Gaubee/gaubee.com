# gaubee-x TODO

目标：NSH / Rust 内核的多端工具入口。功能聚合自 gaubee.com，平台差异走适配器层；仅 Owner 登录可用。

## 进行中

- [ ] gaubee.com SSG hydration 减重：调研完成（55 KB gzip/页，`csr=false` 可省 ~57 KB），取舍见 gaubee.com issue #4
- [ ] GitHub 私有仓库可见性：桌面登录 scope 决策（issue #3）
- [ ] gaubee-x 远端仓库与发布去向（issue #2）

## 待办

- [x] GitHub 只读文件浏览（目录 + 文件内容）与 Issues / PR 列表
- [ ] GitHub 编辑器 / 终端应用迁移（需要写权限与本地能力）
- [ ] Android 平台层：薄 Kotlin AAR（分享 intent / 前台服务 / SAF / MediaStore）：
      当前本机无 Android 设备与 SDK、未装 rust android targets，等环境就绪
- [ ] 设备联动 / 访客模式
- [ ] 工具数据新鲜度：公开投影由站点手工生成；考虑显示生成时间或本地缓存策略

## 已完成（当前有效）

- [x] X / YouTube 视频下载；YouTube 429 已恢复，360p 合并档真实下载 11.3 MB
- [x] GitHub OAuth 登录（复用 auth.gaubee.com，loopback 回调）
- [x] 收藏类 6 应用、依赖 3、X 3、LLM 估算、GitHub 仓库（列表 + 最近提交 + 文件 + Issues/PR）
- [x] 无头 UI 测试（48 用例）与真实 macOS 平台截图巡检脚本

## 验证入口

```sh
cargo test                 # 单元 + 无头 UI（真实引擎）
nsh test                   # cargo test + App.test.tsx
./scripts/visual-walk.sh   # macOS 平台逐屏截图到 tests/screens/
```
