# gaubee-x

个人多端工具入口。Rust 内核 + [NSH](https://nsh.dev) 原生 UI，一套代码跑 Android、Windows、macOS、Linux 与 Web（Web 只做部分能力）。

## 当前状态

- [x] NSH Rust 工程启动
- [x] 平台适配器分层（业务只依赖 `platform` trait）
- [x] X 视频解析 + 档位大小 + 下载
- [x] YouTube 解析 + 档位列表（合并 MP4 档位可下载；DASH 分轨待接 MediaMuxer/ffmpeg）
- [x] GitHub 登录（复用 auth.gaubee.com，loopback 回调）
- [x] gaubee.com 工具类应用迁移（收藏 6 / 依赖 3 / X 3 / LLM 估算）
- [~] GitHub 仓库浏览（仓库 + 提交 + 文件 + Issues/PR）与单文件编辑（选仓库 → 浏览/输入路径 → 读取 → 修改 → 提交），支持新建文件（提交不带 sha）；GitHub 完整编辑器 / 删除待做
- [x] 终端应用命令面板：help / clear / repo / use / ls / cat / readme / json format|minify；复用已选仓库与 GitHub API，明确不是系统 shell
- [x] 应用页分层（v0.1.17）：应用页使用不透明主题底色（亮/暗跟随 `theme().background`），壁纸只属于首页，push/pop 时应用页像实体卡片覆盖左移的首页；Dock 从首页内容提升为 `nav_stack` 同级的系统层，固定在底部安全区、只在首页显示，不随首页滚动/转场移动
- [x] 暗色应用页玻璃对比度（v0.1.18）：`glass_bar` 暗色填充提到 card 70%、`glass_field` 提到 secondary 62%；应用页底色改由 shell 普通视图绘制（macOS 26 的 `NavPage` 会让出 `.bg()`），修复暗色应用页露出系统窗口灰、玻璃卡片几乎不可见；首页壁纸/亮色/Dock/锁屏不变
- [x] Android 应用页 Edge-to-edge（v0.1.19）：安全区 padding 从 shell 根视图下放到内容层——应用页顶栏的玻璃材质铺到状态栏下（返回/标题仍避让），正文滚动到系统导航栏下（底部安全区改为正文内边距）；首页壁纸、Dock、锁屏、亮/暗主题不变
- [x] GitHub 编辑新建文件（v0.1.20）：路径行新增「新建」进入新建模式——清空正文/sha，默认说明 `新建 <path>`，提交走现有 `commit_file` 的空 sha 语义（PUT 不携带 `sha`，文件已存在时由 GitHub 报错）；成功后写入新内容 sha、显示 commit 链接并退出新建模式；读取任意文件或路径/仓库变更仍要求重新读取/重新新建
- [x] 终端滚动与帮助排版（v0.1.21）：输出日志每次追加后自动滚到底部（`ElementRef::scroll_to_end(false)`，无定时器；返回终端/尺寸变化也停在最新一行），长输出不再手动滚动；`help` 改为每条命令单独一行、命令与说明用 `—` 分隔，窄屏换行不再错位；输入框 ↑/↓ 调出命令历史（回车保持焦点），命令集与「不是系统 shell」说明不变
- [x] Android 应用内更新与系统栏主题（v0.1.22）：更新改在应用内多路下载（GitHub 原址 / gh-proxy / ghfast / 自建镜像），`.part` HTTP Range 断点续传，换路继续；未认证 GitHub API 限流时自动改用登录 token；下载完成直接拉起系统安装器（`REQUEST_INSTALL_PACKAGES`，未授权时引导到设置），新版本首次启动清理 `files/updates/` 旧 APK/.part；状态栏与导航栏前景色跟随浅色/深色主题（含「跟随系统」），切换立即生效
- [x] Android nshpkg 宿主加载（v0.1.23）：设置页点击已验签本地包 → 应用内独立 `MiniAppActivity` 运行；Activity 用编译期 root/天花板常量（除 network 全关）收窄能力，`NshTrust.openPackage` 验签并持久化已接受最高 build（防降级），`NshView.runPackage` 渲染，返回/销毁回收 view 与 trust；Web 确认无运行期验签 API，只显示准确不支持提示
- [x] 主应用重设计（v0.1.24）：视频下载改为「链接 → 媒体摘要 → 档位/推荐 → 进度 → 保存路径」的完整状态机；GitHub 四个独立应用合并为一个工作区（概览 / 文件 / Issues / 编辑），带仓库搜索、私有/Fork/归档筛选、临时仓库折叠、仓库概览与最近提交；`RemoteState` 增加 generation 守卫，晚到的旧仓库请求不会覆盖新上下文；文件大小按 B/KB/MB 显示；设计稿与验收截图见 `design/main-apps/`。
- [x] 独立视觉复核修复（v0.1.25）：
      P1 首页对比度：新增 `ui::Glass::glass_surface`（88% 填充 + 标准 blur/contrast 搭配），GitHub/收藏/最近使用卡与搜索框统一使用，次级文字改用 `secondary_foreground`；按渲染截图实测（glyph 核心 vs 卡片填充色）次级文字最差 ≥6.5:1（亮色最亮壁纸处 6.62:1，暗色 7.29:1）；搜索占位显式 `placeholder_color`，不再随半透明输入框默认 50% 前景漂移，灰墙区占位尾部由 1.7:1 提升到 ≥6.5:1（实测 6.63:1 / 暗色 8.12:1）。
      P1 GitHub 概览：`浏览文件` 改为 cobalt 实心主操作（`primary_action`），其余三个保持次级；四个按钮高度 ≥44px，文件页「刷新/根目录/返回目录/编辑/在 GitHub 打开」与筛选 chips、Issues 开关、tab 均补到 44px 热区。
      P2：视频空输入标题改「请输入链接」且不显示无效「重试」；仓库语言缺失显示「未标注」不再出现「?」；`list_contents` 统一走目录优先排序（引擎里做，所有消费者共享）；首页「最近使用」计数与 3 行展示同口径；收藏卡与 Sidebar 读数加载中显示骨架而非破折号；概览卡无描述时显示「暂无仓库描述」。
      `cargo test` 139 项全绿（120 单元 + 5 app + 1 lock + 13 工具 UI）；native / wasm check 通过；macOS `nsh test` 截图在 `tests/screens/v0125/`。
- [ ] 设备联动 / 访客模式

## 目录

```
src/lib.rs              NSH Rust UI（App 根组件）
src/platform/           平台适配层
  mod.rs                Platform / HttpClient / Progress trait
  desktop.rs            macOS / Windows / Linux：reqwest + 本地 Downloads
src/engine/             平台无关的业务
  x.rs                  FxTwitter 解析、HEAD 取大小
  youtube.rs            rusty_ytdl 解析、合并档位筛选
  auth.rs               GitHub 用户校验与 nonce
  browser_login.rs      loopback 授权页与 token 回传
  download.rs           统一落盘与文件名
examples/probe.rs       不开 UI 的 CLI 验证器
```

## 跑

```sh
# 桌面 App（macOS AppKit / Windows Win32 / Linux GTK4）
cargo run

# CLI 验证：解析 + 可选下载第 N 档
cargo run --example probe -- "https://x.com/user/status/123" 0
cargo run --example probe -- "https://www.youtube.com/watch?v=..." 13

# NSH 目标
nsh run --target android
nsh package --target android
```

下载目录：桌面 `~/Downloads/gaubee-x/`；Android 10+ 通过 MediaStore 发布到公共
`Download/gaubee-x/`（Android 10 以下留在应用私有目录，UI 会明确提示）。

## 测试

```sh
cargo test        # 单元测试 + 无头 UI 测试（真实引擎、真实定时器，不弹窗口）
nsh test          # 先跑 cargo test，再跑 App.test.tsx
```

- `tests/app.rs`：首页应用列表、收藏速查面板打开、系统层 Dock 打开应用、返回首页。
- `tests/tool_apps.rs`：本地 HTTP 夹具驱动收藏 6 个应用、依赖 3 个应用、
  X 3 个应用、LLM 估算、GitHub 统一工作区（仓库筛选/临时仓库折叠、目录优先排序、
  语言缺省「未标注」与无描述空态、概览主操作、文件、Issues、
  编辑与文件选择器、读取 + PUT 提交体 + 新建不带 sha 的 PUT）与终端命令（help 单行排版/repo/ls/
  cat/readme/json/未知命令/use/clear、追加日志后自动滚底的 ScrollTo、未选仓库提示）
  的整条 UI 路径，不需要外网，约 4s。
- 各数据地址可用 `GAUBEE_X_STARS_URL` / `GAUBEE_X_TAXONOMY_URL` /
  `GAUBEE_X_DEPS_URL` / `GAUBEE_X_X_URL` / `GAUBEE_X_GRAPH_URL` 覆盖（默认线上公开投影）。
- GitHub 浏览/编辑测试用 `GAUBEE_X_GITHUB_API` 指向本地夹具、`GAUBEE_X_TOKEN` 注入假 token；
  生产环境仍读 `~/.gaubee-x/auth.json`。
- 无头测试证明状态、结构、文案；颜色/间距/字体等外观仍需真机截图验收。

## 平台适配器

业务层只拿 `Arc<dyn Platform>`，它提供：

```rust
trait Platform: Send + Sync {
    fn name(&self) -> &'static str;
    fn download_dir(&self) -> PathBuf;
    fn http(&self) -> Arc<dyn HttpClient>;
    fn publish_download(&self, path: &Path, file_name: &str) -> Result<String>;
}
```

Android 已实现同一组 trait：下载仍先落应用私有目录，完成后由 `publish_download`
经纯 JNI `MediaStore.Downloads`（API 29+）复制到公共 `Download/gaubee-x/`；分享入口、
前台 Service、通知栏进度仍可放在极薄的 Kotlin 平台层，通过 NSH `android.libraries` /
`android.application` 接入。Web 端只保留解析与受支持的直链下载。

## GitHub 登录

复用 gaubee.com 已有的 OAuth App（`auth.gaubee.com`），不需要新建 App，也不需要 Device Flow：

```text
gaubee-x                          auth.gaubee.com                     GitHub
   |  起 loopback 127.0.0.1:361xx        |                              |
   |  打开 /auth/github?port=36123  ---> |  authorize（scope=repo user read:org）-> |
   |                                     |  <-- code                    |
   |                                     |  code→token（server secret）  |
   |  <-- 302 落地页（token 在 fragment） |                              |
   |  页面脚本 POST nonce+token 回 loopback                              |
```

- 端口只允许 `127.0.0.1:36100-36199`（`DESKTOP_REDIRECT_PORTS` 可调）
- 桌面登录与 Web 一致：`repo user read:org`（2026-12-03 起按最大权限申请）
- token 落到 `~/.gaubee-x/auth.json`（0600），启动时静默验证
- `GAUBEE_X_GITHUB_LOGIN` 默认 `Gaubee`，其它账号会被拒

```sh
cargo run          # 点「GitHub 登录」即可
```

Android 上把 loopback 换成系统 Custom Tabs + 同样的回调端口、token 存 Keystore；业务层不变。

## YouTube 的现实约束

解析与下载都交给 `yt-dlp`（它负责 YouTube 的 JS challenge 与签名），Rust 侧只做 JSON 映射与进度回报。

- 依赖：`brew install yt-dlp`，或用 `GAUBEE_X_YTDLP` 指定路径
- 2026-12-03 复验：yt-dlp 2026.11.23 配 deno 2.9.4，EJS challenge 正常，
  360p 合并档（#23）真实下载 11.3 MB 成功；此前反复测试触发的 429 已恢复。
- 历史问题（2026-07）：yt-dlp 2026.07.04 的 EJS 求解器报
  `a.addOnDisposeCallback is not a function`，签名解不出 → 下载 403；
  升级 yt-dlp 后消失，不是本项目的代码问题。
- DASH 高清档位（>360p，分轨）目前标记为不可直接下载；后续在 Android 用
  `MediaMuxer`、桌面用 ffmpeg 合并。

## nshpkg 密钥环与独立分发

`nshpkg` 是 NSH 的签名包格式；包内只有 TSX（含它 import 的图片/字体），宿主 Rust
代码随安装包走。签名采用两级密钥：

- root key 离线保存，只用来签发 release/update key 的证书；
- release key 签 `.nshpkg`，证书覆盖 `com.gaubee.x.*`；
- update key 签 OTA 的 `latest.json`（如启用）。

本仓库不保存任何 `.secret` 明文。三把 key 和证书放在一个 zip 里，再用
AES-256-CBC + PBKDF2（310k 迭代）加密为 `.keys/gaubee-x-nshpkg.zip.enc`；
口令只存在仓库根 `.env` 的 `GAUBEE_X_NSHPKG_KEY_PASSPHRASE`（`.env` 已 gitignore）。
`.keys/` 与 `dist/` 同样不入库。

```sh
# 首次生成（已存在则拒绝）
./scripts/nshpkg-keyring.sh init

# 检查（不会打印密钥）
./scripts/nshpkg-keyring.sh status

# 临时解密执行命令，退出自动清理临时目录
./scripts/nshpkg-keyring.sh with-keys -- nsh verify pkg.nshpkg --root "$NSHPKG_KEY_DIR/root.pub"

# 打包单个应用目录（目录内要有 nsh.json 的 id/version/build）
./scripts/nshpkg-publish.sh packages/<app>

# CI：把加密 zip 与口令分别放进 secret，构建时解密后 publish
```

应用级拆分的前提：每个应用要有自己的 TSX 入口（`com.gaubee.x.<app>`）。
现有 Rust 组件通过 `#[native_module]` 暴露给 TSX；业务逻辑留在 Rust，界面逐步迁到
TSX 后才能被单独打包、热更新。

## 本地包（宿主加载，按平台）

设置页「本地包」列出目录里的 `.nshpkg`，每个都用内置 root 公钥
（`assets/nshpkg/root.pub`）验签后才显示「已验证」。

| 平台    | 包目录                     | 导入                                      | 打开方式                        | 验签                                                       | 能力                   |
| ------- | -------------------------- | ----------------------------------------- | ------------------------------- | ---------------------------------------------------------- | ---------------------- |
| 桌面    | `~/.gaubee-x/packages/`    | 直接放文件                                | `--open-package` 子进程独立窗口 | 宿主 `TrustStore::verify`                                  | 包声明（NSH 默认放开） |
| Android | 应用私有 `files/packages/` | **设置页「导入 .nshpkg」**（系统 picker） | 应用内独立 `MiniAppActivity`    | 三次：启动扫描 / 点击 / Activity 内 `NshTrust.openPackage` | **最小天花板**，见下   |
| Web     | 无                         | —                                         | **不支持**                      | —                                                          | —                      |

Android 的导入走系统文件选择器（`pick_paths`，`ACTION_OPEN_DOCUMENT`）：
NSH 把选中的文件复制到应用 cache，`packages::import` 再检查扩展名、宿主验签、
按**验签后的 app id + build** 命名并复制进 `files/packages/`（同名不同内容加
`-<n>` 后缀，绝不覆盖）。开发期仍可 `adb push`（仅 debug/模拟器包可 `run-as`
或 root 访问该目录；零售 Pixel 的非 debuggable 包不可用）。

Android 的实现只有一层薄 Java（`android/java/com/gaubee/x/gaubee/MiniAppActivity.java`，
编译成 `android/libraries/miniapp-activity.jar`，见
`scripts/build-miniapp-activity.sh`），其余全是 NSH 现成能力。jar 已随仓库提交
（`cf0` 不压缩，单测会读 class 常量做反漂移），`nsh package --target android`
可直接使用；改动 Java 后跑一次脚本重建即可：

1. `Intent`（显式 `ComponentName`）**只带包路径**；root 公钥与能力天花板是 Activity
   里的编译期常量（单测锁住与 `assets/nshpkg/root.pub` / `ANDROID_CEILING_JSON` 一致），
   不从 Intent 读——`exported=false` 只是兜底，不能当设计；
2. Activity 先校验包路径在应用私有 `files/packages/` 内，再
   `setContentView` → `setGrantedCapabilities(常量天花板)`（返回值 false 就拒绝）
   → `NshTrust.openPackage`（root 无效也拒绝）→ `setTitle` → `runPackage`；
   顺序按 NSH 的 `DevActivity`，包句柄在失败路径 `close()`；
3. `NshTrust` 持久化每个 app 已接受的最高 build，**防降级**；revocation 列表
   **未接线**（没有调用 `updateRevocations`）。坏的新 build 一旦被接受，旧 build
   会被拒——需要清 `files/mini-app-trust/` 才能回退；
4. 返回键 `NshView.handleBack()`，`onDestroy` 里 `view.destroy()` + `trust.close()`
   （两者各自 `try/finally`，view 回收抛错也关 trust）。线程数/RSS 只在模拟器上
   人工观察过（关闭前后 29 线程、RSS 约 191–193 MB），未自动化。
5. manifest 的 `android.application` 声明了常见 `configChanges`（方向/尺寸/密度/
   字体/locale/深浅色等），旋转不会重建 Activity（实测同 PID、同 Activity 记录）；
   万一被系统重建，就整页重启包——NSH 的 `enterActivity` 是包内可见，宿主类无法
   搬运 `NshView`，不搬比搬一个已 destroy 的 view 安全。旋转前后的输入状态已补到
   可信证据：竖屏输入 72（结果「合计 41.79 GB → 放不下」），旋转后同 PID 仍为
   72、结果不变。

### 能力天花板（Android）

NSH 的规则是「包声明 ∩ 宿主授予」，但**包未声明 `capabilities` 时默认是
`Capabilities::all()`**（`network.hosts: ["*"]`、`webview: ["*"]`、clipboard、
picker、share、speech、notifications、audio、application、homeDir、openUrl 全
scheme、windows 等）。`all()` 本身不含 `process`/`fs`/`host`/`sockets`，这些永远
需要显式声明——所以能提权的是**显式声明** `fs`/`process` 的包；天花板同样要挡住
它们。

`crate::packages::ANDROID_CEILING_JSON`（生产常量，Java 里有一份相同常量）：

```json
{ "network": { "hosts": [], "http": [], "sockets": [] } }
```

即：**除 network 外全部关闭；network 的 hosts/http/sockets 也为空**——无网络、
无文件、无进程、无 host 函数、无 webview/clipboard/picker/share/speech/
notifications/audio/application/homeDir/windows/openUrl/statusBar。当前试点包只算
本地公式，不需要这些。需要联网的包应在这里加显式域名白名单，而不是放开 `*`。

单测直接锁生产路径：`android_ceiling_grants_nothing` 用
`nsh_engine::parse_capabilities`（Android `Native.setGranted` 同一个函数）解析
常量后，用 NSH 的 `Access` 逐项断言 `allows_process`/`authorize_file`/
`allows_http`/`allows_open_url` 等全部为假；`malicious_declaration_grants_nothing`
用声明 `process.execute:["/bin/sh"]` + `fs.read:["${homeDir}"]` +
`network.hosts:["*"]` 等的恶意包，经「声明 ∩ 授予」后同样一项都不能用。

### Web 的 API gap（不造假入口）

`nsh-platform-web` 0.8.1 不依赖 `nsh-package`：wasm 导出表里没有任何包验证或
`runPackage` 入口，`NshTrust` 只存在于 Android 的 Java 层；`nsh.js` 只提供
`runModule(url)` / `runSource(text)`，都需要一个已部署的 bundle。所以
**运行期加载 `.nshpkg` 在 Web 上不可行**，设置页只显示事实文案。可行的替代方案
是在构建期把包烘进站点，用 `runModule` 运行（牺牲「安装即用」，需要改构建设计）。

### 已知风险（未在本次范围）

- `NshTrust.openPackage` 在 UI 线程同步执行（与 NSH 自己的 `DevActivity` 相同；
  试点包几 KB，毫秒级）。将来跑带大资源的包，应按 `NshTrust` 文档改成后台线程
  验签、回主线程 `runPackage`，否则可能 ANR。
- 只持久化已接受的最高 build（防降级）；revocation 列表未接线，坏的新 build
  被接受后旧 build 会被拒，需要清 `files/mini-app-trust/` 才能回退。
- 桌面 `crate::packages::verified` 每次都新建 `TrustStore`，revocation 与已接受
  build 的状态不跨次生效（移动端 Activity 用的是 NSH 自己持久化的 `NshTrust`，
  正确）。桌面重构留作后续。
