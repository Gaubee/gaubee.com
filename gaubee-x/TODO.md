# gaubee-x TODO

目标：NSH / Rust 内核的多端工具入口。功能聚合自 gaubee.com，平台差异走适配器层；仅 Owner 登录可用。

## 进行中

- [x] OpenDesign 界面重设计（Owner：当前体验太差，最优先）
- [x] 主应用重设计（v0.1.24，build 25）：视频下载改为完整状态机（链接/解析/媒体摘要/档位推荐/DASH 不可用/进度/保存路径），不伪造暂停取消；GitHub 四个独立应用合并为统一工作区（概览/文件/Issues/编辑），共享当前仓库，带仓库搜索、私有/Fork/归档筛选、临时仓库折叠、概览 + 最近提交；`RemoteState` 加 generation 守卫防止旧仓库请求串台；文件大小 B/KB/MB；设计稿与 20 张截图在 `design/main-apps/`；`cargo test` 全绿（11 个工具 UI 测试 + 单元），native/wasm check 通过；macOS 原生截图在 `tests/screens/redesign/`；APK / Web / Release 已发布（sha256 `dd67915f…`，Release `gaubee-x-v0.1.24`）。
- [x] 独立视觉复核修复（v0.1.25，build 26）：P1 三条全部落地——①首页 GitHub/收藏/最近使用卡与搜索框改用新的 `ui::Glass::glass_surface`（亮色白 88% / 暗色 card 88% 填充，保留标准 blur + contrast/brightness 搭配），次级文字统一 `secondary_foreground`，渲染截图实测最差 ≥6.5:1（原收藏卡 2.1–2.9:1）；②搜索占位显式 `placeholder_color`，灰墙区占位尾部由 1.7:1 提到 ≥6.5:1；③GitHub 概览「浏览文件」升为主操作（cobalt `primary_action`），其余三个保持次级，四个按钮均 ≥44px。P2 七条：视频空输入标题「请输入链接」且不显示无效「重试」；仓库语言缺失显示「未标注」（不再「?」）；`list_contents` 统一目录优先 + 名称排序（文件面板、编辑选择器、终端 ls 共享，`.vscode` 不再夹在文件中间）；文件页刷新/根目录/返回目录/编辑/在 GitHub 打开、筛选 chips、Issues 开关、tab 均补 44px 热区；首页「最近使用」计数与 3 行展示同口径（`recent_rows` 纯函数 + 单测）；收藏卡与桌面负一屏读数加载中显示骨架，不再长期显示破折号；概览卡无描述时显示「暂无仓库描述」。`cargo test` 139 项全绿（120 单元 + 5 app + 1 lock + 13 工具 UI，不含 wasm 重跑），native / wasm check 通过；macOS `nsh test` 截图 `tests/screens/v0125/01-home-light.png`～`06-github-files.png`。**已发布（2026-12-13）**：APK build 26、sha256 `5d6d1fd537b07de48065ca43eb157e5390d2f461bf29cd1cab9558b8148bafe3`、签名证书与 v0.1.24 相同（`a5916c5d…`，可覆盖升级）；Release `gaubee-x-v0.1.25`；镜像 `x.gaubee.com/download/gaubee-x.apk` 与 Web 已上线并核对。
- [x] nshpkg 首个真实包：`packages/llm-mem-fit`（`com.gaubee.x.llm-mem-fit`，build 1）已打包并验签；`nsh test` 1/1
- [x] Web 版部署到 `x.gaubee.com`（NSH wasm，5.9MB，线上 19 应用渲染验证）
- [x] Android arm64 APK（22MB，debug 签名）已放 `x.gaubee.com/download/gaubee-x.apk`
- [x] Android OAuth 回跳：`gaubee-x://` 自定义 scheme + `intent://` 落地页，登录后回到 App（v0.1.1，sha256 `657a0e33…`）
- [x] Android 返回手势：应用页内先回首页，只在首页才退出 App（v0.1.2；v0.1.4 起由页面层原生处理）
- [x] 应用页迁到 NSH `nav_stack` / `nav_page`：首页为栈底，应用页 push 入栈；返回/转场由页面栈统一处理，dock 只属于首页（v0.1.5）
- [x] 应用页结构升级：v0.1.4 的全屏 `dialog` 层已由 `nav_stack` 取代，首页/应用页不再共享条件树（v0.1.5）
- [x] 真实 iOS 26 Dusk 壁纸（明/暗随系统切换）+ Liquid Glass：`glassEffect` 原生材质，Android/旧系统回退 `backdrop-filter` 高斯模糊；卡片、导航条、输入框不再用纯色底（v0.1.6，sha256 `461011d4…`，Release `gaubee-x-v0.1.6`；Web 重建待并发构建空闲）
- [x] Web 登录门禁：auth-server portal 回跳 + x.gaubee.com CORS；Web token 存 NSH Storage，锁屏强制登录并验证 Owner（v0.1.7）
- [x] 应用进入自动加载：RemoteState 面板 `ensure_loaded()`，不再二次点加载（v0.1.7）
- [x] X 搜索/作者/交叉合并为「X 动态」应用，内部分区 tabs（v0.1.7）
- [x] 锁屏登录：未登录不渲染主界面；拿到 token 先验证 Owner 账号再保存/解锁
- [x] 收藏分区迁入「周流」「速览」（v0.1.13，build 14）：星标周流向按 7/30/90 天聚合策展分类；README 速览走 GitHub README API（base64 忽略换行解码、截断 4000 字）；无头测试覆盖搜索候选与 fixture README；修复 Web `today_ymd` 从 1970 起算（js-sys）；v0.1.13（sha256 `1c5c7977…`，Release `gaubee-x-v0.1.13`），Web 已部署并验证 16 个 7 天新增 + README 拉取，真机 API 33 安装启动正常
- [x] nshpkg 宿主加载（桌面）：本地包扫描 + root 验签 + `--open-package` 独立进程/窗口（commit 08e93964）
- [x] Android 应用内更新与系统栏主题（v0.1.22，build 23）：更新不再跳浏览器——首页/设置页共用 Downloading/Ready 状态，多路（GitHub/代理/镜像）下载 + `.part` Range 断点续传，完成自动拉起系统安装器（`REQUEST_INSTALL_PACKAGES`，缺权限引导设置）；首个新版本启动清理旧 APK/.part；更新检查带 token 规避未认证 60 次/小时限流；状态栏与 3 键导航栏前景色跟随浅色/深色主题并即时切换；`cargo test` 115 项与三端 check 全绿；APK sha256 `e337d10d…`，Release `gaubee-x-v0.1.22`，模拟器 API 35 实测下载/续传/安装/清理与亮暗系统栏
- [x] nshpkg 宿主加载（Android，v0.1.23，build 24）：设置页点已验签包 → 应用内独立 `MiniAppActivity` 运行。薄 Java 层（`android/java/.../MiniAppActivity.java` → `android/libraries/miniapp-activity.jar`，`scripts/build-miniapp-activity.sh` 用 nsh.aar 的 classes.jar 编译，`cf0` 不压缩便于单测读 class 常量做反漂移）：Intent 只带包路径，root/天花板是编译期常量（单测锁一致性），校验包在私有 `files/packages/` 内 → `setContentView` → `setGrantedCapabilities`（**最小天花板：除 network 外全部关闭，network 的 hosts/http/sockets 也为空**；失败即拒绝）→ `NshTrust.openPackage` → `runPackage`；返回走 `handleBack()`，`onDestroy` 用 try/finally 回收 view/trust。验签共三次（启动扫描/点击/Activity）。**导入**：设置页「导入 .nshpkg」（`package-import`）走系统 picker，NSH 把选中文件复制到应用 cache，`packages::import` 再校验扩展名 + 宿主验签 + 按验签后 app id/build 命名复制到 `files/packages/`（同名不同内容加 `-<n>`，不覆盖）；开发期仍可 `adb push`（仅 debug/模拟器）。实测模拟器 API 35：设置页点包 → 渲染 LLM 估算界面 → 输入框改成 72B 得「合计 41.79 GB → 放不下」→ 返回回到设置页且「已发起打开」；竖屏输入 72 后旋转，同 PID 仍为 72、结果不变（截图 `tests/screens/nshpkg-v3-03/04`）；线程数 29 / RSS 约 191–193MB（开包期间 +3 线程）为**模拟器人工观察，未自动化**；trust store 记录 build 1（防降级；revocation 未接线）；越界路径（`..`、旧 `/data/data`、目录外）均被 Activity 拒绝。`cargo test` 全绿，桌面/wasm/aarch64 三端 `cargo check --lib` 通过；APK v0.1.23（sha256 `953af7d1f1ef66c14cb7d22439fa4efa824914aeb0102a64886489d56983e24b`，Release `gaubee-x-v0.1.23`），Pixel 4 API 33 真机 v0.1.21→v0.1.22→v0.1.23 应用内更新、导入 fixture、MiniAppActivity 运行与亮暗系统栏验证通过
- [ ] nshpkg 宿主加载（Web）：**不可行，已确认 API gap**——`nsh-platform-web` 0.8.1 不依赖 `nsh-package`，wasm 导出表无包验证/`runPackage` 入口，`NshTrust` 仅 Android Java 层；`nsh.js` 只有 `runModule(url)`/`runSource(text)`。设置页只显示「Web 暂不支持运行本地 nshpkg：签名包目前没有 Web 验签路径」。替代方案（构建期把包烘进站点后 `runModule`）需改构建设计，见 README「Web 的 API gap」

## 待办

- [ ] 视频下载页空状态卡片下方留白偏多：`empty_state` 在输入卡片内被拉高后底部留大片空白（2026-12-13 视觉巡检 `tests/screens/v0125/02-video.png` 实证）；应让空状态与卡片收拢同高，或让占位区不撑满
- [ ] SSG hydration 减重：Owner 选 B+C（`csr = dev` + events 媒体 island），待实施
- [x] GitHub 私有仓库 scope：已改为 `repo user read:org` 并部署；旧 token 需重新登录
- [x] gaubee-x 已并入 gaubee.com 仓库 `./gaubee-x`（本目录为 canonical）
- [x] GitHub 只读文件浏览（目录 + 文件内容）与 Issues / PR 列表
- [x] GitHub 编辑 v1（v0.1.14，build 15）：选仓库 → 输入路径 → 读取（Contents API 带 blob sha）→ 编辑 → 提交；共用「GitHub 仓库」已选仓库槽，提交前校验仓库/路径/sha/内容，成功后显示短 sha 与提交链接；仅单文件，不含文件树/删除/图片上传；APK v0.1.14（sha256 `23c5c391…`，Release `gaubee-x-v0.1.14`），Web 已部署并用真实 GitHub 登录读取 README 成功，真机 API 33 安装启动正常
- [x] GitHub 编辑文件选择器 v2（v0.1.15，build 16）：编辑面板新增可展开「浏览文件」，从已选仓库根目录逐层进入目录并支持父级返回，点文件自动填入路径并触发一次读取；只读文件树，未选仓库/未登录只提示不发请求，加载/失败/空目录均有文案，请求期间防重复；engine 新增目录优先排序与父目录纯函数并补单测；无头测试覆盖未选仓库提示与进入 src 读取 main.ts；不含新建/删除/图片上传/分支切换；APK v0.1.15（sha256 `d8c3c2b9…`，Release `gaubee-x-v0.1.15`），Web 已部署并用真实 GitHub 登录从根目录进入 src 读取 app.html 成功，真机 API 33 安装启动正常
- [x] 终端应用命令面板（v0.1.16，build 17）：新增 Group::Tools「终端」，help/clear/repo/use/ls/cat/readme/json format|minify；ls 复用 Contents API + sorted_entries（目录在前、显示类型与大小），cat 复用带 sha 读取并截断 4000 字，readme 走 README API，json 本地 serde_json；桌面线程+槽+interval、Web channel+spawn，未登录/未选仓库只提示不发请求；use 同时更新 Arc 槽与 github_selected；无头测试覆盖命令序列、未选仓库提示与 use 格式校验；APK v0.1.16（sha256 `1049d0a2…`，Release `gaubee-x-v0.1.16`），Web 已部署并真实登录跑通命令，真机 API 33 安装启动正常
- [x] 应用页分层与 Dock 系统层（v0.1.17，build 18）：应用页 `nav_page` 改用不透明 `theme().background`（明暗跟随），首页壁纸改为仅首页渲染，push/pop 时应用页像实体卡片覆盖左移的首页、壁纸不再跟入应用页；Dock 移出首页内容，成为 `nav_stack` 同级的绝对定位系统层（z_index 30，低于锁屏 50），固定在底部安全区、仅首页渲染，空白区域透传事件，保留按压反馈与 `dock-*` 测试 id；新增无头测试 `dock_opens_apps_from_home`；未做栈顶替换 Fade（应用页替换会重建页面且原生端无 replace 转场，风险大于收益）；APK v0.1.17（sha256 `7b80f74a…`，Release `gaubee-x-v0.1.17`），Web 已部署并验证系统层 Dock 与不透明应用页，真机 API 33 安装启动正常
- [x] 暗色应用页玻璃对比度（v0.1.18，build 19）：暗色 `glass_bar` 填充由 `#0f141c` 46% 提到 `#15181f` 70%（项目毛玻璃标准 card 70%），`glass_field` 由 `#10151d` 42% 提到 `#1c2029` 62%（比卡片再亮一档）；应用页底色改由 shell 普通视图绘制，修复 macOS 26 `NavPage` 不绘制 `.bg()` 导致应用页露出系统窗口灰（#1E1E1E）、玻璃卡片与背景无层次的问题；亮色/首页壁纸玻璃/Dock/锁屏/Android 半透明实底回退保持不变；macOS 真实截图对比 `tests/screens/after-*.png`，`cargo test` 97 项全绿；APK v0.1.18（sha256 `788e7151…`，Release `gaubee-x-v0.1.18`），Web 已部署并验证暗色设置页层次，真机 API 33 安装启动正常
- [x] Android 应用页 Edge-to-edge（v0.1.19，build 20）：`page_shell` 根视图不再统一加安全区 padding，改为内容层各自避让——应用页顶栏外移出 padding、玻璃材质铺到状态栏下（返回/标题所在 56px 行仍按安全区下移），正文滚动区直达窗口底边、底部安全区改为正文内边距，滚动内容可穿过系统导航栏；首页内容保留顶部安全区，壁纸/Dock/锁屏/亮暗主题不变；APK v0.1.19（sha256 `214c8cca…`，Release `gaubee-x-v0.1.19`），Web 已部署并复验，真机 API 33 亮/暗首页与应用页截图验证
- [x] GitHub 编辑新建文件（v0.1.20，build 21）：编辑面板路径行新增「新建」（`github-edit-new`，与「读取文件」并列），进入新建模式时清空正文/sha、默认说明 `新建 <path>` 并展开编辑区；提交允许空 sha，复用 `commit_file` 的空 sha 语义生成不带 `sha` 的 PUT，仍校验登录/仓库/路径/内容/说明，以及 loaded_repo/loaded_path 是否匹配；成功后写入新内容 sha、显示短 commit 与链接并退出新建模式；读取任意文件自动退出，路径/仓库变更仍提示重新读取或重新新建；无头测试在原读取→编辑→提交之后追加新建 `docs/new.md`，断言第二次 PUT 无 sha、说明与 base64 正文；不含删除/分支切换/图片上传；APK v0.1.20（sha256 `a95c4ade…`，Release `gaubee-x-v0.1.20`），Web 已部署并验证新建模式入口，真机 API 33 安装启动正常
- [x] 终端滚动与帮助排版（v0.1.21，build 22）：输出日志每次追加后自动滚到底部——`element_ref()` 挂到 `scroll()`，`effect` 订阅日志后调用 `scroll_to_end(false)`，core 在下一轮布局后按真实内容高度解析为 `ScrollTo`（无定时器轮询）；`on_layout` 让首次挂载/尺寸变化时也停在最新一行；`HELP` 改为每条命令单独一行、命令与说明用 `—` 分隔，窄屏换行不再依赖空格列对齐，保留全部命令与「不是系统 shell」说明；输入框 ↑/↓ 调出命令历史（相邻重复命令只记一条、最多 50 条），回车改用 `SubmitBehavior::Submit` 保持焦点；命令行为、异步模式、测试 id、busy 防重复与等宽输出不变；无头测试断言新 HELP 格式与长日志后的 `ScrollTo y > 0`，历史导航补纯逻辑单测；`cargo test` 98 项（83 单元 + 5 app + 1 lock + 9 工具应用）全绿，`cargo check --all-targets` 与 `cargo check --target wasm32-unknown-unknown --lib` 通过；macOS `nsh test` 真实 GitHub 连续 ls 后截图确认自动滚底，↑/↓ 历史可调出与清空，截图 `tests/screens/terminal-01-help.png` / `terminal-02-ls-scrolled.png` / `terminal-03-history.png`；APK v0.1.21（sha256 `7a38dd1d…`，Release `gaubee-x-v0.1.21`），Web 已部署并验证 help 排版与 ls 自动滚底，真机 API 33 安装启动正常
- [ ] GitHub 完整编辑器 / 删除（需要写权限与本地能力）
- [x] Android 视频下载落盘公共 Downloads：下载完成后经 JNI MediaStore（API 29+）发布到 `Download/gaubee-x`，UI 显示 `下载/gaubee-x/<文件名>`；Android 10 以下保持应用内暂存；v0.1.8（sha256 `2e5ddd30…`，Release `gaubee-x-v0.1.8`）；真机 API 33 自检落盘 + MediaStore 行验证；Web v0.1.8 已部署
- [x] 更新中心 UI（v0.1.9）：`UpdateState`（Idle/Checking/UpToDate/Available/Failed）驱动首页玻璃横条与设置页“关于”；Android “下载 APK”（gh-proxy），桌面“打开发布页”，Web 不展示；支持稍后/重试/手动检查；移除 v0.1.8 临时 `gaubee-x://selftest` 入口；v0.1.9（sha256 `206acea6…`，Release `gaubee-x-v0.1.9`），Web 已部署，真机 API 33 安装启动正常
- [x] UI 细节（v0.1.10，issue #7）：暗色玻璃滤镜反转为 brightness 0.8 / contrast 1.2；“下载 Android APK”移入设置页“关于”（Web 显示“Android 版 + 下载”，Android 更新按钮改为“升级”）；首页搜索框去内层玻璃；应用网格图标 44px；Dock 去文字并与网格同尺寸；Tabs 改玻璃分段控件；首页删除 eyebrow / 命令中心大标题 / “全部应用”标题 / 底部说明；v0.1.10（sha256 `7567013e…`，Release `gaubee-x-v0.1.10`），Web 已部署，真机 API 33 安装启动正常，截图已附 issue #7
- [x] 登录体验（v0.1.11，issue #7 第 8/9 条）：验证账号期间隐藏登录按钮并显示 loading 圆环；Web 授权改同标签跳转，回跳后清掉地址栏 `#auth_token` fragment；Web headless 已验证单页面与 spinner；v0.1.11（sha256 `500a5b9a…`，Release `gaubee-x-v0.1.11`），Web 已部署，真机 API 33 安装启动正常
- [x] 首页清理（v0.1.12，issue #7）：移除首页右上角仅含设置图标的入口，首页第一个可见元素回到搜索框；设置应用仍可从应用网格与 Dock 进入；macOS 平台截图 `tests/screens/issue7-home-no-settings.png` 已确认顶部无设置图标、搜索框位置正常；x.gaubee.com 启用 gzip（wasm 4.49MB→1.68MB），`deploy/x.gaubee.com.conf` 已同步；v0.1.12（sha256 `3fa6751b…`，Release `gaubee-x-v0.1.12`），Web 已部署，真机 API 33 安装启动正常
- [ ] Android 平台层：薄 Kotlin AAR（分享 intent / 前台服务 / SAF）：
      SDK 35 / NDK 27 / JDK 21 已就绪，APK 可构建；仍需真实设备验证分享
- [ ] 设备联动 / 访客模式
- [ ] 工具数据新鲜度：公开投影由站点手工生成；考虑显示生成时间或本地缓存策略

## 已完成（当前有效）

- [x] iOS 背景：明暗两套渐变壁纸 + 柔光斑，跟随系统外观
- [x] Kubai 彩色应用图标（MIT，构建时静态化）+ 玻璃底座（glassEffect + backdrop blur）
- [x] nshpkg 密钥环：三把 key 加密 zip 存储，口令只在 `.env`；publish/verify 脚本已用 smoke 包验证
- [x] X / YouTube 视频下载；YouTube 429 已恢复，360p 合并档真实下载 11.3 MB
- [x] GitHub OAuth 登录（复用 auth.gaubee.com，loopback 回调）
- [x] 收藏类 6 应用、依赖 3、X 3、LLM 估算、GitHub 仓库（列表 + 最近提交 + 文件 + Issues/PR）
- [x] 无头 UI 测试（139 用例：120 单元 + 5 app + 1 lock + 13 工具应用）与真实 macOS 平台截图巡检脚本

## 验证入口

```sh
cargo test                 # 单元 + 无头 UI（真实引擎）
nsh test                   # cargo test + App.test.tsx
./scripts/visual-walk.sh   # macOS 平台逐屏截图到 tests/screens/
./scripts/nshpkg-keyring.sh status
./scripts/nshpkg-publish.sh <app-dir>
```
