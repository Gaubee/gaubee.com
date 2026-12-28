# gaubee-x

个人多端工具入口：媒体下载（X / YouTube）、收藏速查、依赖图谱、X 动态、GitHub 统一工作区、终端命令面板、LLM 内存估算与本地 `.nshpkg` 包管理。**TSX 根应用（Solid Glass UI）+ Rust nshm 业务内核（nsh 0.11.1）**。

## 架构

```
App.tsx（nsh 0.11.1 TSX 入口：Window + 锁屏 SmallWindow + AppShell）
├── src/ui/solid-glass.ts         Solid Glass 公共层唯一入口（re-export vendor/nsh-solid-glass/src/sg/index）
├── src/api/{index.ts,types.ts}   对 Rust nshm 的 JSON 封装（统一错误 → Error）
├── src/state/{app,session,data}.ts
│                                 平台/应用表/外观/最近使用/更新、会话状态机、数据集加载状态
├── src/pages/*.tsx               home / video / stars / deps / x / llm / terminal / github / settings
└── src/components/common.tsx     页面共用组件（Panel/PageTitle/EmptyBlock/ChipButton/TextField/StatusLine 等）

ext/gaubee-x-native/              Rust 业务 nshm（#[native_module("gaubee-x-native")]）
├── src/lib.rs                    桥接模块（全部导出 JSON String）：
│                                 PlatformApi / AppsApi / AuthApi / MediaApi / StarsApi / DepsApi /
│                                 XApi / GraphApi / GithubApi / TerminalApi / LlmApi / UpdateApi /
│                                 PackagesApi / StorageApi
├── src/engine/                   平台无关业务：auth（会话）、browser_login、stars、taxonomy、deps、
│                                 graph、xposts、cross、x、youtube、download、update、github、
│                                 terminal、llm_mem、model
├── src/platform/                 平台适配：desktop（reqwest 下载 + FetchClient）、web（localStorage）、
│                                 android（JNI MediaStore/安装/状态栏/本地包），fetch（NSH 引擎网络栈）
├── src/packages.rs               本地 nshpkg 扫描/验签/导入/打开
├── src/apps.rs                   应用注册表（APPS/分组/收藏 8 子页/X 3 子页/关键词）
├── src/env_store.rs              TSX 侧 GAUBEE_X_* env 覆盖（nsh test modules 桩只到 JS 侧）
└── assets/nshpkg/root.pub        内置包验签根公钥；tests/fixtures/*.nshpkg 夹具

android/                          MiniAppActivity（Java）+ miniapp-activity.jar（cf0 不压缩）
packages/llm-mem-fit/             试点本地包（com.gaubee.x.llm-mem-fit）
scripts/                          android-env.sh / build-miniapp-activity.sh / deploy-web.sh / visual-walk.sh 等
tests/                            web 走查脚本 + screens/ 视觉截图（gitignored）
```

数据流：TSX 通过 `gaubee-x-native` 模块调用 Rust 拿 JSON 字符串，`src/api` 解析成 TS 类型；
数据集在 Rust 内缓存（`StarsApi`/`DepsApi`/`XApi`/`GraphApi` 的 `static`），查询/过滤也在 Rust 完成，
TSX 只做状态与展示。跨边界返回值永不含 token（会话摘要只有 `has_github_token`/`has_session` 布尔位）。

### 为什么 env 覆盖走 `PlatformApi.configureEnv`

nsh test 的 `modules: { process: { default: { env } } }` 只替换 JS 侧 `process.env`，Rust 的
`std::env` 看不到。TSX 启动时把 `GAUBEE_X_*`/`HOME` 白名单（`src/api/index.ts`）注入
`env_store`（进程级 `Mutex<Option<HashMap>>`），Rust 全部业务 URL/token/home 读取经过
`env_store::get*`，因此测试夹具与本地覆盖都能生效。

### 平台与网络

- JSON/GitHub API 走 NSH 引擎 `fetch`（与 TSX 同一条网络栈，nsh test 的 `network` 桩可拦截）。
- 流式下载（视频/APK）用 reqwest 的下载客户端（`DesktopPlatform::with_download_client()`），
  局部 tokio runtime 跑在专用线程（`HttpClient` future 非 Send）。
- `default_platform()`：wasm32 或 `platform_name()=="web"` → `WebPlatform`；Android → JNI 路径；其它 → `DesktopPlatform`。
- 平台差异：桌面下载到 `~/Downloads/gaubee-x/`；Android 10+ 发布到 MediaStore 公共 `Download/gaubee-x/`；
  Web 明确不支持本地下载/本地包。

## 会话登录（auth-server 契约）

凭据：`~/.gaubee-x/auth.json`（0600）`{token, session_token, login, name, avatar_url, expires_at}`；
Web 存 `gaubee_x_auth`（同形状 JSON）+ 兼容读写的 `gaubee_x_token` 单 token 键（并兼容读 `gaubee_x_session`）；
Android 存应用私有 files 目录；旧 `{token}` 自动映射为凭据。

1. 会话令牌 `gxs1.<b64url_nopad(payload)>.<b64url_nopad(ed25519_sig)>`，签名输入 ASCII `gxs1.<payload>`；
   payload `{"sid","sub","iat","exp"}`；客户端内嵌公钥 `mOJ1J9VHLGNfjIsUMgADMBzGYiHWMEIsxkd1tuRhhc8`。
2. 启动先本地验签+过期检查（零网络）：有效立即解锁；`GAUBEE_X_SKIP_LOGIN=1` 跳过锁屏（测试/走查）。
3. 后台 `GET /auth/session`（Bearer session_token）确认：200 解锁；401/403 用 GitHub token 静默
   `POST /auth/session` 换新会话；404/5xx/网络失败且本地签名有效 → 保持解锁 + `offline` 非阻塞提示；
   本地无效且网络失败 → 锁屏并给出原因。
4. 只有旧 GitHub token：`POST /auth/session`（8s 超时）→ 404/网络失败回退 `GET /auth/whoami` 旧流程。
5. OAuth：桌面 `https://auth.gaubee.com/auth/github?port=<p>&direct=1` + loopback 回调；
   Android `?scheme=gaubee-x&nonce=...`；Web `?origin=https://x.gaubee.com`。回调支持
   `auth_token` / `auth_session` / `auth_login`（后半字段缺失时回退 `POST /auth/session`）。
6. 锁屏文案保持「用 GitHub 解锁」「GitHub 登录」「仅 Owner 账号可用；登录后数据只存在本机。」；
   token 不打印、不进日志、不跨边界（`AuthApi` 摘要永不含 token）。

## 页面

- **首页**：应用搜索、更新横幅（available/downloading/ready/failed + 稍后）、最近使用、按分组展示可见应用、
  固定 Dock（`stars-search`/`github`/`x-video-download`/`settings`，testID `dock-*`）、设置入口。
- **视频下载**：X/YouTube 链接解析、媒体摘要、档位（推荐/需合并/大小）、下载进度轮询、保存路径、
  `下载完成`+再下一个；空链接提示「请输入链接」（无重试按钮）。
- **收藏 8 子页**：搜索/语言、序号反查、保鲜、分类浏览（含按需加载 taxonomy）、时间线、漂移、周流、README 速览。
- **依赖 3 子页**：溯源、变更快照、技术采用。
- **X 3 子页**：搜索（作者过滤）、作者榜、收藏 × X 交叉。
- **GitHub 统一工作区**：仓库搜索/私有·Fork·归档筛选/临时仓库折叠、概览（描述/语言/提交/操作）、
  文件（目录优先/文件内容/返回/编辑/在 GitHub 打开）、Issues/PR（open/closed 切换）、编辑与新建
  （读取 sha → 修改 → 提交；新建不带 sha；路径变化提醒；文件树选择器）。
- **终端**：应用命令面板（不是系统 shell）：`help`/`clear`/`repo`/`use`/`ls`/`cat`/`readme`/`json format|minify`，
  共享 GitHub 仓库槽，日志最多 60000 字符，历史 ↑/↓。
- **LLM 内存估算**：默认 7B/4bit/32 层/32 头/128/8192/1.5GB/16GB → 权重 3.50 GB · KV 4.29 GB · 合计 9.29 GB → 宽松。
- **设置**：账号（会话状态/重新确认/退出登录/GitHub 登录）、外观（跟随系统/浅色/深色，持久化）、
  本地包（`~/.gaubee-x/packages/` 扫描/导入/打开；Web 明确不支持文案；桌面仅验签并明确提示不支持运行）、
  更新（检查/下载/安装/打开发布页 + Web 下载 APK 入口）、关于。

## 构建 / 测试 / 打包

```sh
# 类型检查（也会构建 Rust nshm 并生成 .nsh/types/gaubee-x-native.d.ts）
cd gaubee-x && nsh check

# Rust 业务单测（engine/platform/packages/会话登录，140 项）
cd gaubee-x/ext/gaubee-x-native && cargo test -j 2

# TSX 根应用无头端到端测试（27 项：锁屏/首页/视频/收藏 8/依赖 3/X 3/GitHub/终端/LLM/设置/会话启动/回调/注销/品牌/Android 主题抽屉/返回键）
cd gaubee-x && nsh test App.test.tsx

# 构建 JS/bytecode 产物
cd gaubee-x && nsh build

# 其它平台 Rust 编译检查
cd gaubee-x/ext/gaubee-x-native && cargo check --target wasm32-unknown-unknown -j 2
# Android：先 source scripts/android-env.sh（提供 NDK clang/sysroot + BINDGEN_EXTRA_CLANG_ARGS），
# 再 cargo check --target aarch64-linux-android -j 2；需要 rustup target add aarch64-linux-android

# Web 静态包（10.3 MB）
cd gaubee-x
export PATH="$(brew --prefix llvm)/bin:$PATH"
export CC_wasm32_unknown_unknown="$(xcrun --find clang)"
export AR_wasm32_unknown_unknown="$(brew --prefix llvm)/bin/llvm-ar"
nsh package --target web -o .nsh/out/web
# 注意：nsh 0.11.1 要求 wasm-bindgen CLI 与 Cargo.lock 的 wasm-bindgen 一致（0.2.131）：
#   cargo install wasm-bindgen-cli --version 0.2.131 --locked
# Android 打包需要 platforms/android-36（targetSdk 36）：sdkmanager "platforms;android-36"

# Web 静态包本地走查（起本地静态服务 + Playwright 断言）
cd gaubee-x && node tests/web-walk-local.mjs .nsh/out/web/gaubee-x 18129

# macOS 真机视觉巡检（需要图形会话；21 张截图到 tests/screens/）
cd gaubee-x && ./scripts/visual-walk.sh

# Android MiniAppActivity jar 重编（0.11.1 的 nsh.aar classes.jar，缓存 .nsh/android/nsh-embed/）
cd gaubee-x && ./scripts/build-miniapp-activity.sh

# Web 部署到 x.gaubee.com
cd gaubee-x && ./scripts/deploy-web.sh
```

`App.test.tsx` 使用 `open("./App.tsx", { platform, storage, modules: { process: { default: { env } } }, network })`，
网络路由为完整 URL glob（`GET https://...`，`*` 匹配任意文本）；测试夹具见文件内 `fixtures()`。
`GAUBEE_X_SKIP_LOGIN=1` 跳过锁屏；会话用例注入本地有效 `gxs1` 向量 token 或旧 `gaubee_x_token` 验证迁移/回退/注销。

## 平台能力与已知边界

- `nsh.json` capabilities：`windows`/`clipboard`/`picker`/`statusBar`/`application`/`homeDir`/`openUrl`、
  `network.hosts`（api.github.com/auth.gaubee.com/gaubee.com/x.gaubee.com/api.fxtwitter.com/`*.githubusercontent.com`/
  gh-proxy.com/ghfast.top/www.youtube.com）、`process.env`（GAUBEE_X_* 白名单）。无 `fs`/`process.execute`/`webview`。
- **本地 `.nshpkg`**：桌面 TSX 宿主没有等价的 `--open-package` 子进程入口——保留扫描/验签/导入与
  包行 UI，点击时先验签再明确提示「桌面端暂不支持直接运行本地 nshpkg（签名已验证）；可在 Android 应用内运行」；
  Android 走 `MiniAppActivity`（`NshTrust.openPackage` + `NshView.runPackage`，编译期 root/最小能力天花板常量，
  jar 用 `cf0` 不压缩以便单测读取 class 常量；`chown 65532` 与 `sites.json` 等旧机迁移注意事项见根 AGENTS.md）；
  Web 明确不支持（nsh wasm 无 `nsh_package_*` 导出）。
- **Android 打包**（v0.2.1）：`scripts/android-env.sh` 已适配 0.11.1（不再强制 `~/.nsh081`），`build-miniapp-activity.sh` 升级为 0.11.1 的 `nsh-embed-android.zip` 且已重建 `android/libraries/miniapp-activity.jar`；`cargo check --target aarch64-linux-android` 通过。
  - **Android backdropFilter 内存降级**：nsh 0.11.1 的 Android `backdropFilter`/`glassEffect` 每个模糊视图使 Native Heap 暴涨（5 个 panel 约 1.8GB，设置页 1s 内 +1GB 被 lowmemorykiller 杀死；见 [longbridge/nsh#8715](https://github.com/longbridge/nsh/issues/8715)）。`src/ui/solid-glass.tsx` 在 Android 上对材质函数与组件 wrapper 强制 `backdropFilter: "none"`；`src/state/theme.ts` 用 `setTheme` 把半透明 token 覆盖为不透明 oklch（色相保留），设置页实测稳定 ~36MB、抽屉不透明。nsh 修复后可移除该降级。
  - **返回键**：`App.tsx` 注册 `BackHandler.on("press")`，解锁且不在首页时回首页并消费，首页交还系统退出。
  - **品牌**：`src/components/brand.tsx` 的 `BrandMark`（`assets/brand/mark.png`）用于锁屏与侧栏 `brand.logo`；`nsh.json` 六平台 `icon` 指向 `assets/brand/icon.png`。
- **Web 回调解析**：`handle_callback` 支持 query/fragment 的 `auth_token`/`auth_session`/`auth_login`/`auth_error`；
  TSX 通过 `UrlScheme.url()`（启动）/`UrlScheme.on("open")` 消费（nsh test 用 `app.openWithUrl(...)` 覆盖）；
  Web 授权使用 `PlatformApi.openUrl`（window.open）打开 portal 链接。
- **视频下载**：X 用 FxTwitter JSON（`api.fxtwitter.com/status/<id>`，HEAD 取大小）；YouTube 用 ytdl/yt-dlp
  （非 wasm 目标）；DASH 分轨档位标「需合并」不可直接下载；Web 不支持落盘。
- **更新**：Rust `UpdateApi` 状态机（idle/checking/upToDate/available/downloading/ready/failed）与多路
  `.part` 断点续传；桌面「打开发布页」、Android 应用内下载+系统安装器、Web 跳 `x.gaubee.com/download/gaubee-x.apk`。
- **已知 nsh 0.11.1 适配坑**（已绕过，保留记录）：
  1. 组件 body 里直接同步调用 Rust 模块时 `nsh_core::element::platform_name()` 会返回 `ios`（落在引擎线程的
     错误宿主环境），所有 Rust 调用须在 `effect`/事件回调或 async 模块任务里；同步的 `PlatformApi.info`/
     `PackagesApi.info` 已改为 async。
  2. wasm32-unknown-unknown 没有 `SystemTime::now`/`Instant::now`（panic: "time not implemented"）：`auth.rs`
     与 `stars.rs` 在 wasm 下用 `js_sys::Date::now()`。
  3. Solid Glass 的 `AppShell` 内容外层可滚动 + 底部状态 dock：首页应用磁贴可能被 dock 遮挡（窄/小窗口），
     测试用首页搜索缩窄或直接走侧栏导航。
  4. `nsh test` 默认 `platform` 为 iOS：需要桌面/Web 语义时请显式传 `platform: "macos"`/`"web"`（并在测试里注入 storage）。
  5. 组件里 `props` 的响应式读取：`Each` 回调拿到的是 accessor（`item()`），不要把它当值提前读；返回
     收窄条件（`if (!repo()) return ...`）的组件会一次性求值，需改用 `<If when={...} else={...}>` 拆子组件。
- 截图：`tests/screens/`（视觉巡检 21 张 + Web 走查 7 张，已 gitignore）；`design/` 与 `tests/screens/v*/` 是旧 Rust UI 设计稿/截图（保留历史）。
