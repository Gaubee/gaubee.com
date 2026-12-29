## 有色金属业 8 篇系列博文（2026-12-27）

- [x] 视频素材处理：下载温竣岩 B 站视频《中国有色金属业（上）》音轨与 480P 视频流，whisper 转写 119 分钟并校对术语（利簋/冶金/霍尔等）。
- [x] 内容撰写：12 章整理为 8 篇系列（0064–0071），约 3 万字，含 67 张视频截图配图与系列导航；标题统一为「中国有色金属业（一）…（八）」系列格式。
- [x] 配图：`static/assets/article-0064`–`0071` 共 67 张（删除 4 张未引用截图），`pnpm images:variants` 生成 WebP/AVIF 变体。
- [x] 写作审校：按 `gaubee-writer` / `writing.md` 逐篇审校，清除破折号与模板句，修正专名（秋林大列巴、平果铝厂、铼）。
- [x] 验证：`pnpm content:prepare`、`pnpm -w run check` 0 errors、`pnpm build` 通过、生产预览 8 篇 HTTP 200 且 67 张图零坏图、0 控制台错误。
- [x] 发布：提交并推送 main，触发 deploy-docker.yml 构建镜像，watchtower 自动更新香港源站。

## gaubee-x v0.2.2：Solid Glass sg-v2.10.0（2026-12-29）

- [x] vendor `nsh-solid-glass` 升级 `sg-v2.9.12` → `sg-v2.10.0`（`b3fcc6c` → `33a7d74`）：PR #179 Android 全 API blur-less（nsh#8715 官方已确认为 NSH bug）、不透明非原生抽屉/遮罩侧栏、`onBack?: () => boolean`（AppShell/NativeShell/UnifiedShell 单 BackHandler 监听，先关自身 overlay 再调 `onBack`）；PR #181 progressive-blur 修复（移除 `rampBaseStyle`，gaubee-x 无引用）、PR #180 SmallWindow material+drag、PR #178 GitHub 链接。
- [x] `App.tsx` 删除临时 `BackHandler` import/effect，改用 `AppShell onBack={handleBack}`（抽屉打开时 SG 先关抽屉）；`src/ui/solid-glass.tsx` 简化为纯 barrel；删除 `src/state/theme.ts`（不透明 token 覆盖）与 `app.ts` 调用，Android 不透明/blur-less 由 SG `blur-gate` 内建承担。
- [x] 验证：`nsh check` 0 errors；`nsh test App.test.tsx` 28/28（新增「抽屉打开时先关抽屉再返回首页」）；`cargo test -j 2` 全绿；版本 bump 0.2.2 / build 29。

## gaubee-x v0.2.1：Android 稳定性 / 品牌 / 登录预热（2026-12-28）

- [x] 修复 5 条用户反馈：①品牌 logo 换 gaubee-x 自有 `BrandMark` + `nsh.json` 六平台 `icon`（去 Solid Glass 品牌文案）；②Android 设置页崩溃（根因 nsh 0.11.1 Android `backdropFilter` Native Heap 暴涨，已提 issue longbridge/nsh#8715）→ Android 全量 `backdropFilter: "none"` + 运行时 `setTheme` 不透明 token；③抽屉样式→Android 不透明 sidebar/panel token；④Android 返回键→`BackHandler.on("press")` 子应用回首页、首页退出；⑤登录慢→auth-server `github-warm.ts` 启动预热+20s 保活 GitHub 连接（HK→GitHub 新建 TLS ~5.1s）。
- [x] 验证：`nsh check` 0 errors、`nsh test App.test.tsx` 27/27、`cargo test -j 2` 全绿、auth-server vitest 75/75；APK versionCode 28 / versionName 0.2.1 签名指纹不变；模拟器内存实测设置页 30MB→1,007MB（被杀）降为稳定 ~36MB（已卸载模拟器，不再用虚拟机）。
- [x] 与 `#NSH-Solid-Glass 每2小时定时巡检` 同步 Android backdropFilter OOM 证据与 PR #179 `onBack` 方案；待 sg-v2.9.14 发布后同步 vendor。

## gaubee-x：TSX 根 + Solid Glass + 会话登录（2026-12-28，worktree `gaubee-x-solid-glass`）

- [x] 迁移为 nsh 0.11.1 混合模板：`App.tsx`（TSX 根）+ `ext/gaubee-x-native`（Rust nshm，模块 Auth/Media/Update/Stars/Deps/X/Graph/GitHub/Terminal/Llm/Packages/Platform/Storage/Apps，全部 JSON String 边界）；旧 Rust UI（`src/views`、`src/ui.rs`、`src/lib.rs`、根 `Cargo.toml`/`Cargo.lock`）删除；`cargo test -j 2` 140 项全绿。
- [x] 接入 `jixoai/nsh-solid-glass` 公共层（submodule `sg-v2.9.12`，含其贡献的 `SearchField`）：`src/ui/solid-glass.ts` 唯一 barrel；vendor 主题复制为 `gaubee-x/theme.json`；`nsh.json` 加 `entry`/`theme`/`dependency`/window（1180×760、hidden titlebar 44、transparent）/`appearance: system`/`quitMode: lastWindowClosed`/network hosts/process env 白名单。
- [x] 会话登录：内嵌 Ed25519 公钥本地验签（`gxs1.<payload>.<sig>`）即时解锁；后台 `GET /auth/session` 确认、401 静默 `POST /auth/session` 用 GitHub token 换新会话、404/网络失败回退旧 `/auth/whoami`；旧 `{token}`/`gaubee_x_token` 自动迁移；Web 存 `gaubee_x_auth` + `gaubee_x_token`（并兼容读 `gaubee_x_session`）；桌面 `~/.gaubee-x/auth.json` 0600；Android 私有 files；OAuth `direct=1` loopback、scheme+nonce、portal；离线保持解锁并显示非阻塞提示；锁定关键文案保留。
- [x] Solid Glass UI 重建（全部页面中文 + testID 保留）：锁屏（SmallWindow）、首页（搜索/分组/最近使用/更新横幅/设置/Dock）、视频下载（解析/档位/推荐/进度/保存）、收藏 8 子页、依赖 3 子页、X 3 子页、GitHub 统一工作区（概览/文件/Issues/编辑+新建/文件树/筛选/临时仓库）、终端命令面板、LLM 估算、设置（账号/外观/本地包/更新/关于）、应用注册表。
- [x] 验证：`ext/gaubee-x-native` `cargo test -j 2` 140/0；`nsh check` 0 errors；`nsh test App.test.tsx` 23/23；`nsh build` 通过；`nsh package --target web` 产出 10.3 MB 静态包并本地 Playwright 走查通过（CORS/假 token 401 为预期）；`cargo check --target wasm32-unknown-unknown` 通过；macOS `nsh test --target macos` 视觉巡检 21 张截图（`gaubee-x/tests/screens/`）0 错误。
- [ ] 已知限制：桌面端本地 `.nshpkg` 仅验签并明确提示暂不支持直接运行（Android 走 `MiniAppActivity`/`NshTrust`，Web 明确不支持）；Android 打包未实跑（需 Android SDK/NDK 与 keystore）；`nsh package --target web` 需 wasm-bindgen CLI 0.2.131（与 `Cargo.lock` 的 0.2.131 对齐）与 llvm-ar；Web 回调解析通过 `UrlScheme.on("open")`（页面内地址 fragment 解析受限）。

## 引擎 1.7.4 → 1.9.0 升级收口（2026-12-26）

- [x] 上游同步与依赖升级：worktree `feat/native-webgpu-gelatin` 与 `origin/main` 对齐至 `70cd4b7e`；Ultra Water 保持 v2.0.3（`4f11734c`，无新提交）；`@gelatin/engine` 由 `1.7.4` 升至 `1.9.0`（`pnpm add -w @gelatin/engine@1.9.0 --save-exact`）；`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 加入 `@gelatin/engine@1.9.0`（兼容 pnpm 10 CI/Docker）。
- [x] 1.9.0 新增能力核对：1.8.0 写实光照/表面/散射（`defineMaterial` 顶点位移 `positionOffset`/`vertexNormal`/`maxDisplacement`、`bandLimit:true`、`relief:'pom'`、`sceneAO`/`contactProximity`/`rainShelter`、`bakeLighting`/`applyBakedLighting`/`bakeSurfaceMasks`/`bakeScatterSkyMap`、`addScatter`/`packCompactScatterFlat`/`leafLighting`/`scatterCollapse`、4×MSAA cutout 平滑、SSSS 薄组织透光、LTC 面光源、能量守恒 SSR + `ssrVndf`、DDGI、3/4 级 CSM、froxel fog、`MIP_COV_WGSL`、`anisotropy`、`gpuCull`、`deferMaterialVariants`、八面体 impostor 等）+ 1.9.0 稳定性修复（meshlet、scatter、worker、terrain、GLTF/export 等）；本轮仅升级基线，后续按阶段接入植被/光照专项。
- [x] 构建预算决策：1.9.0 使空间递归依赖 gzip 由 947,298 增至 1,100,976 B（+153,678 B，来源 `bake/lighting.mjs` 28,136、`gpu/renderer-ops.mjs` +16,730、`gpu/ltc-decals.mjs` +14,554、`field/band-limit.mjs` 12,773、`gpu/scene-buffers.mjs` +12,140、`bake/scatter-sky-map.mjs` 7,798 等）；按“仍保守计入运行时懒加载回退与烘焙器”的口径将 `scripts/check-spatial-budget.ts` 递归上限由 1 MiB 调至 1.25 MiB（1,310,720 B），其余门禁不变。
- [x] 验证：`pnpm -w run check` 0 errors / 3 既有 warnings；空间单测 26 文件 / 165 项通过；空间 E2E 40 passed / 8 skipped；`pnpm build` + 预算门禁通过（HTML 48,517/51,200、单 CSS gzip 23,471/25,600、空间入口 gzip 7,861/8,192、递归 1,100,976/1,310,720）。
- [x] 文档：`static/reader3d/README.md` 增补「引擎升级 1.7.4 → 1.9.0」章节；`render-quality.ts` 注释更新；此前 R1–R7 文档中的 1.7.4 历史记录保留不改写。
- [x] 阶段计划：见下节「下一步工作计划：优化工作 + 补充工作（2026-12-26）」。

## 下一步工作计划：优化工作 + 补充工作（2026-12-26）

### 阶段 1（重点）：植被着色器与渲染管线升级

目标：把当前“顶点色/纯几何多边形植被”升级为 **alpha-cutout 叶片簇 + 物理叶片透光 + 实例化散布 + 多频风场 + 距离 LOD/八面体 impostor** 的写实热带植被（棕榈、阔叶灌丛、海葡萄、沙丘草、高地灌木、阔叶雨林冠层树）。

- **程序化叶片图集（新增 `coast-foliage-atlas.ts`）**：离屏生成 512–1024² RGBA 图集（叶形 alpha + 线性 RGB + 高度法线/粗糙度/AO 派生），覆盖羽状棕榈叶、热带阔叶簇、海葡萄圆叶、沙丘草穗、高地灌木、云林冠层枝叶等 6–8 种；`alphaMode:"MASK"`、`alphaCutoff`、`doubleSided:true`，依赖 1.9.0 4×MSAA cutout 平滑（`fs_pbr_cutout4` / `fs_leaf4`）与 `MIP_COV_WGSL` 覆盖率保持。
- **引擎原生叶片光照**：阔叶/灌木/草等 `addScatter` 层开启 `leafLighting:true`（`LEAF_FS` 双面漫反射 + 透射阳光 `through` 前向散射 + 天空环境光 + CSM 阴影 + alpha-cutout 阴影）；厚叶用 `sss`/`ssss` 薄组织透光（按材质 `sss`/`thickness` 输出）；木/棕榈树干保留手写 fieldGraph，补 `g4_eval_vertex` 顶点位移（`positionOffset`/`vertexNormal`/`maxDisplacement`）让阴影/深度/拾取同步位移，并继续加 `bandLimit`/程序化树皮细节。
- **实例化散布（`addScatter` + `packCompactScatterFlat`）**：草穗/灌木/海葡萄/冠层枝叶改为 compact scatter 实例（每层 1 draw call，数千至数万实例），使用 `tints`/`bends`/`seeds` 做色相与风相位变化；`minDistance`/`maxDistance`/`rangeFromOrigin` 精确距离环 LOD；`scatterCollapse` 近景细节收缩；`receiveSkyMap:false` 用于高树冠。
- **多频风场**：树干/枝干 3 频段（阵风低频沿风向传播 + 枝干中频 + 叶片高频颤动，含实例种子相位与高度/叶尖权重）；scatter 层使用引擎 `wSway` + `bend`/`seed`；阴影/深度/拾取传递函数使用同一顶点位移（引擎 `buildDisplacedShadowWgsl` 自动覆盖）。
- **距离 LOD / 八面体 impostor**：远景云林/棕榈改为 `bakeOctahedralImpostor` + `createImpostorMaterial`/`createImpostorQuadMesh` 单面片公告牌（烘焙法线/深度/透光），配合现有分块视锥剔除；中景使用 scatterCollapse 或低密度叶卡；近景全细节 alpha 叶片。阴影代理用 `shadowLayerMask`。
- **接地与环境融合**：`bakeScatterSkyMap` 生成屋顶/檐口/树冠下方天空可见度图（草地/地被 `receiveSkyMap:true`，高树冠 `false`）；静态岩石/树干/地形加 `bakeSurfaceMasks`（`sceneAO`/`contactProximity`/`rainShelter`）；地形/礁石/树干可选 `bakeLighting` 烘焙顶点辐射度。
- **接入点**：`coast-scene.ts` 新增 scatter 层与图集材质，替换 `nearFloraParts`/`farFloraParts` 的大部分纯几何合并；`gelatin-renderer.ts` 扩展 `buildInitialScene` 收集 `scatterLayers`（或识别 `mesh.userData.gelatinScatter`）并在 `mount` 前传入；`gelatin-materials.ts`/`coast-materials.ts` 增加 `alphaMode`/`alphaCutoff`/`baseColorTexture`/`normalTexture`/`sss`/`wind` 参数；诊断新增 `data-room-foliage`（species/instances/scatterLayers/impostors）。
- **验收**：default/海岸/近景/逆光/竖屏多视角截图对比；`data-room-coast` 与新增植被诊断；空间单测（图集 alpha/模板、散布布局不穿模/确定性、LOD 距离）；空间 E2E（叶片/草实例渲染存在、0 error）；M6 1440×900 60fps、MSAA4、0 GPU 校验错误；预算门禁通过。

#### 阶段 1 落地记录（2026-12-26）

- [x] 程序化叶片图集 `coast-foliage-atlas.ts`：纯 JS 512² RGBA（4×2 格，每格 128×256）：`palmFrond`（椰子羽状叶：弯曲叶轴 + 22 对细长羽片，中段最长、外段微垂、羽片间留透明缝隙）、`bushSpray`（7 扇叶）、`seaGrape`（圆阔叶 8 片）、`duneGrass`（11 细长草叶）、`canopySpray`（9 对卵叶）、`uplandTwig`（12 枝小叶）、`bougainvillea`（洋红苞片 + 绿底叶）、`broadLeaf`（阔叶）；SDF 抗锯齿绘制，透明区 RGB 填单元基色避免过滤黑边；确定性生成约 12ms / 1 MiB / 覆盖率 ~0.30；`foliageAtlasTextureSource` 输出 `{rgba,width,height,srgb:true}`（只占外部纹理 1 层、≤1024 不触发数组降档）。
- [x] 叶片卡片与散射模板 `coast-foliage.ts`：`addCard` 分段叶片卡（逐环法线、宽度收腰、前弯/外倾、sway 根部 0.04→叶尖 0.95、顶点色明暗渐变）；`buildPalmCrownTemplate`/`buildPalmCrownLods`（近 18 叶 ×4 段 180 顶点；远 10 叶 ×2 段 60 顶点）；`buildFoliageTemplates` 12 套近/远叶簇模板（8–38 tris/模板）；四元数工具 `quatNormalize/quatAxisAngle/quatMul/quatYawY/quatEulerYawTilt/quatRotate`（与引擎 `qRot` 同右手约定）；`packFoliageInstances`→`packCompactScatterFlat` 32B/实例（全向 quat + RGB555 tint + 8bit bend + 8bit seed）；`foliageMaterialInput`（`alphaMode:"MASK"`/`alphaCutoff:0.42`/`doubleSided:true`/`wind:0.42`/`windFreq:1.15`，移除 `sss` 避免触发全局 SSS trait，透光由 `leafLighting` 的 `through` 提供）；`foliageScatterLayer`（保留 `maxDistance:0` 语义）。
- [x] 海岸场景接线 `coast-scene.ts`：植被全部改为叶片卡片散射 + 树干 `buildCoastPalmTrunk`/`buildCoastCoastalTree(foliage=false)`/`buildCoastCloudForest(foliage=false)` 合并网格（`coast-trunk` FieldMaterial，补树皮噪声细节 `scale:3.4/colorAmount:0.42/bump:0.018`）；`placePlant` 统一放置：棕榈树冠用 `coastPalmCrownAnchor()` 随 yaw/scale/heightScale 挂到弯曲树干顶端，其余卡片用 `cardLift * heightScale` 抬到树冠/灌木高度；灌木 122、海葡萄 86、三角梅 3、沙丘草 37（近）+120（远）、高地灌木 64、棕榈 26（近）+140（远）、冠层树 21（近）+94（远）；前景灌木/三角梅/草簇迁出 `VILLA_FOOTPRINT` 到沙滩前沿 z≈20.6–21.6 与 x≈±14–15 两翼；**17 层 scatter**：7 个近层（`maxDistance=38,rangeFromOrigin:true`，其中棕榈/灌木/海葡萄/三角梅/沙丘草/冠层 near 投影 `castShadow:true`）+ 6 个对应远环（`minDistance=38`，共享同一份 packed records 缓冲，避免重复打包）+ 4 个远景全量层（`maxDistance:0`）与高地灌木远环；高树冠层 `receiveSkyMap:false`。统计 `layers:17,near:295,far:418,instances:713`，`data-room-foliage` 诊断，`data-room-coast` 原有字段保持。
- [x] 渲染注入：`gelatin-renderer.ts` `buildInitialScene` 遍历 `userData.gelatinScatterLayers` 收集 `scatterLayers` 随初始 scene 传入（`scene-world.ts` 挂载）；`engine.ts` 统计 `roomFoliage` + `roomFoliageSky`。
- [x] 首屏后异步烘焙天空可见度图：`engine.scheduleFoliageSkyMap()`（首屏就绪 1.4s 后，仅 WebGPU 非软件档）：`viewer.bakeScatterSkyMap({bounds:[-46,-34,46,48],resolution:96,samples:16,strength:0.85,maxDistance:36,groundHeight:coastHeightAt})`；实测约 230–380ms，`data-room-foliage-sky: pending → baked`，帧率不受影响（60.2–60.4 fps）；高树冠层已 opt-out。
- [x] 纹理显存优化：`render-quality.ts` 开 `compactTextures:true`，加载后纹理数组由 `2048²×34 层（~1813 MiB）` 拆为 `2048²×9 层 + 1024²×17 层`（估算约省 1 GiB 以上；引擎不再报 `texture-atlas-enlarged`），g4pack 既有 4 条 `includeGeometry` 警告保留（meshlet 正常路径）。
- [x] 验证：`pnpm -w run check` 0 errors / 3 既有 warnings；空间单测 27 文件 / 171 项全过（新增 `coast-foliage.test.ts` 6 项：图集确定性/覆盖/透明区填色、模板有效性/无退化/风摆权重、四元数与引擎同约定、scatter 打包解包、材质与 `maxDistance=0` 语义、17 层 LOD 环/共享 records/统计一致）；空间 E2E 40 passed / 8 skipped（Chrome 硬件 WebGPU，含新增 `data-room-foliage` 与 `data-room-foliage-sky=baked` 断言）；`pnpm -w run build` 预算通过（HTML 48,517/51,200、单 CSS gzip 23,471/25,600、入口 gzip 7,861/8,192、递归 gzip 1,107,055/1,310,720）；生产预览 43233（1440×900@2x）实测 `foliage=layers:17,near:295,far:418,instances:713,species:7`、`foliageSky=baked`、`coastCull=67/187:242934/330940`、`villa=core+annex`、`dpr=2.0000`、0 pageerror/console error；帧率：海边/看海视角 60.12–60.4 fps，室内默认视角 42–43 fps——已用 `git stash` 对比 HEAD 基线同为 42.95 fps，属既有室内 SSR 开销（`setSSR(false)` 后 52 fps），非本轮植被回退；多视角截图确认棕榈冠层羽状叶、灌丛、沙丘草、三角梅、树冠、投影与阴影符合预期，无黑边/破面/穿模。
- [x] 棕榈叶修复（2026-12-27，用户反馈「椰子叶被改坏」）：阶段 1 初稿 `palmFrond` 单元画成 13 对宽卵形圆叶且几乎糊满整格，椰子树从远处看像蕨类/花椒树。改为弯曲叶轴 + 22 对细窄尖锐羽片（中段最长、外段微垂、羽片间留透明缝隙、逐片色调/明暗差），覆盖率由 0.576 降至 0.449；近景冠层与海滩远/中景复核恢复椰子羽状叶轮廓；`coast-foliage.test.ts` 增补棕榈叶逐行多段 alpha 与覆盖率断言。
- [ ] 阶段 1 待续（1.9.0 进阶项）：`scatterCollapse` 近景细节收缩；远景八面体 impostor；树干 `defineMaterial` 顶点位移多频风场；`bakeSurfaceMasks`（`sceneAO`/`contactProximity`/`rainShelter`）；`bakeLighting` 可选。

#### 2026-12-27 用户反馈返工（原版棕榈恢复 + 植被分布 + 后台加载 + 暗色进度卡）

- [x] 棕榈叶恢复原版：用户反馈「原版叶子才是对的，现在根本对不上」——撤回阶段 1 的 alpha-cutout 叶片卡片整套（`coast-foliage.ts`/`coast-foliage-atlas.ts`/`coast-foliage.test.ts` 删除；`coast-flora.ts`/`coast-scene.ts` 恢复到 `a0df10c5` 原版多边形羽状叶几何与 `coast-flora` 字段材质）；同步清理引擎/scene-world/gelatin-renderer/E2E 的 `roomFoliage`/`roomFoliageSky`/`gelatinScatterLayers` 残留。保留阶段 2 的画质基线（`anisotropy:16`、`compactTextures:true`）与（`coast.test.ts` 断言）。
- [x] 植被分布重排（用户反馈「沙滩上不该有植物，植物应该更靠近岸上，越高越多」）：`coast-scene.ts` 所有植被采样改为内陆坡地 `sampleInland`——沙滩沙盘/浅滩（above < 1.5m）不再有任何植物；按海拔加权 `altitudeBias`（0.16→1）让越高越密；移除了沙滩前景灌丛/草簇/沙滩三角梅点位；俯拍确认沙滩干净、植被随山势升高变密（完整档 `palms:167,bushes:442,trees:134`，植被 y∈[1.85,54.95]）。Villa 资产 `White sand cove` 花箱对象（Coral blossom/Bougainvillea）在 `villa-runtime.ts` 运行时剔除（原 GLB 不在本机，不重烘焙）。
- [x] 3D 后台加载（用户反馈「3D 模式应该在后台加载，加载期间要能直接在普通模式下看网站内容」）：首页/`view=3d` 深链改为首屏 `load` 后 `requestIdleCallback` 后台启动引擎；加载进度卡改为右下角非阻塞浮层（`loading-screen.ts`：可收起、小游戏折叠进 details 按需加载），期间 2D 事件流/文章保持可见可读且未 `inert`、可滚动；用户在加载期已滚动/点击 2D 则不自动切入，就绪后不重初始化、点「进入 3D 海景书房」约 65–200ms 瞬时切入；未交互时就绪后自动进入 3D（原自动切入体验保留）。文章页 3D overlay：`island.ts` 在 `load` 后后台预加载隐藏 overlay（`visibility:hidden` 保留布局尺寸），2D 正文保持可读；点击 `data-room-enter-3d` 或 `?view=3d` 深链瞬时切入；文章 overlay 实现拆到 `article-overlay.ts` 懒加载 chunk（预算脚本改为按「入口+静态导入闭包」计量：7,381/8,192，根依赖 1,103,213/1,310,720）。
- [x] 暗色模式加载进度卡（用户反馈「加载进度条在暗色模式下没有适配」）：`loading-screen.ts` 全部颜色改用阅读层主题变量（`--bg`/`--surface-1`/`--ink`/`--ink-2`/`--rule`/`--accent`），并加 `.dark .room-loader` 显式映射深色变量与深色进度条渐变/更深的卡片阴影，E2E 断言亮→暗卡片亮度下降且进度卡样式切换。
- [x] 验证：`pnpm -w run check` 0 errors/3 既有 warnings；spatial-room 单测 26 文件 / 165 项全过；空间 E2E 41 passed / 8 skipped（新增后台加载/滚动不打断/暗色进度卡/文章预加载断言）；SSG E2E 76/76；`pnpm -w run build` 预算全过（HTML 48,517/51,200、CSS gzip 23,471/25,600、入口 7,381/8,192、递归 1,103,213/1,310,720）；生产预览 43233 冒烟 0 errors，默认视角/俯拍沙滩/文章预加载与切图截图验收。

## 阶段 2：光照与材质整体优化（1.9.0 能力落地）

- `contactShadows:true`：直射阳光接触阴影（建筑/植被/家具落地感，仅乘直射阳光）。
- `ssrVndf:true`：GGX VNDF 光泽 SSR（海面、泳池、玻璃、湿沙、大理石）。
- `sunCascades:2|3` + 重新调优 `shadowBounds`（2048² 保持，远景覆盖云林与海蚀柱）。
- `froxelFog` 海雾/体积雾光柱；`anisotropy:8|16`（桌面 8/16，移动 4）提升木地板/柚木/书脊/棕榈叶远距清晰度。
- LTC 面光源 `viewer.setAreaLights()`：室内吸顶/台灯、泳池水下灯；玻璃材质补 `transmission`/`thickness`/`dispersion`/`absorption`，亚麻/地毯加 `sheen`，木作 `clearcoat`/各向异性。
- 静态建筑/地形/礁石评估 `bakeSurfaceMasks`/`bakeLighting`/`applyBakedLighting` 与 `sceneAO`/`contactProximity`/`rainShelter`。
- 保持既有：WebGPU-only、MSAA4、无 XeGTAO/平面镜、M6 60fps 红线。

#### 阶段 2 落地记录（2026-12-26）

- [x] 落地：`ROOM_RENDER_QUALITY` 启用 `anisotropy: 16`（桌面推荐档；实测室内/海边/看海帧率零开销），`RoomRenderer.getMaxAnisotropy()` 返回该值，书脊/封面/键盘/壁纸纹理上限由 8 提到 16；`coast.test.ts` 更新断言（`anisotropy:16`、`compactTextures:true`）。
- [x] 实测取舍（1440×900@2x，Chrome 硬件 WebGPU；同机噪声下多处重复测量，均以 M6 60fps 红线优先）：`contactShadows` 室内 43→40 fps / 海边 60→51 fps；`ssrVndf` 室内 43→37 fps / 海边 60→58.5 fps；`froxelFog({enabled:true,density:0.012,maxDistance:90})` 室内 43→37 fps；LTC 面光源 `setAreaLights` 3 枚 disk 室内 40→25.5 fps；织物 sheen/木作 clearcoat 触发 `KHR_EXT` 后室内 36→32 fps；玻璃改 `transmission` 折射层（glass 层 10 对象）视觉发雾遮挡后方格栅且海边 58→55 fps；`singleCascade:false + focus + landscape` 远景级联海边 60→52–55 fps（室内 38–41 fps）。上述均未默认开启，保留 API 可后续按设备档位启用。
- [x] 说明：室内默认视角 42–43 fps 与 HEAD 基线一致（实测 1.7.4 引擎 44.25 fps、HEAD 季度基线同约 43 fps），属既有室内 SSR 全屏开销（`setSSR(false)` → 48–52 fps；DPR1 下 60 fps），非本轮改动回退；海边/看海视角稳定 60.1–60.4 fps。

### 阶段 3：加载与运行时优化

- 拆分 `core-double`（3.78 MB）/`core-solid`（4.38 MB）：按区域（Arrival court / Beach club / living-dining / terrace / pool）与相机优先级流式加载，`dashboard` 首屏优先 core 必需子集；transparent 材质分批挂载。
- `deferMaterialVariants` / `gpuCull`（评估）；meshlet 重复 attach 去重；纹理按需加载/尺寸 LOD；`compactTextures` 评估。
- 分块视锥 + scatter `minDistance/maxDistance` + impostor 合并降低三角/draw call；M6 真机探针（rAF fps、frameMs p50/p95、VRAM、管线编译耗时）并留档。
- 预算保持 1.25 MiB 递归门禁；继续懒加载拆分（villa-runtime 独立 entry、加载屏小游戏独立 chunk）。

#### 阶段 3 落地记录（2026-12-26）

- [x] `compactTextures:true` 已落地（阶段 1）：纹理数组 `2048²×34 层` → `2048²×9 层 + 1024²×17 层`，`texture-atlas-enlarged` 告警消除；`gpuCull` 由引擎自动（默认 auto：`totalInstances`/三角阈值触发），本轮未强行 `'bounds'`（meshlet 四包已用 forward-1x + BVH + two-pass Hi-Z，不再叠加材质变体拆分以守住 60fps）。
- [x] 首屏加载时间线实测（dev 43235，暖缓存）：`ready` 2.86 s、`core+annex` 3.35 s；`core-solid`/`core-double` 并行拉取，450 ms 后 annex 双包并行；`villa-runtime.js` 独立 entry 与加载小游戏 chunk 维持既有拆分。
- [x] 预算守卫：`pnpm -w run build` 全过（HTML 48,517/51,200、单 CSS gzip 23,471/25,600、空间入口 gzip 7,860/8,192、递归 gzip 1,107,099/1,310,720；受 1.25 MiB 门禁兜底）。
- [x] 清理：删除 `scripts/_tmp-*.mjs` 临时探针与 `/tmp` 截图/日志/离线引擎对照目录；`git status` 干净。
- [x] 说明：M6 真机 `rAF fps/frameMs p50/p95` 见阶段 2 记录（海边/看海 60fps、室内既有 SSR 43fps 与 HEAD 基线一致）；`frameMs` 探针与 `getTelemetry` 在本轮多次实测中核对（`drawCalls ~395–412`、`triangles ~340k`、`msaa 4`、`quality cinema`）。

### 阶段 4：补充工作（内容、体验与验收收据）

- 生境补充：新增开花灌木/三角梅/鸡蛋花/沙滩草穗/贝壳与浮木地被；云林/瀑布周边、露台边缘、沙滩分区密度调优；棕榈/冠层树品种与年龄色调变化。
- 动态与环境：阵风/风铃/海鸟联动、日落暖光预设或时段氛围、雨后湿地/水洼（`rainShelter` 遮雨区）、泳池/玻璃真实透射。
- 诊断/验收：`data-room-foliage`、`data-room-lighting` 扩展；自动化多视角截图收据（默认/海岸/近景/逆光/竖屏）；单测 + 空间 E2E + Rust 测试 + 生产冒烟；`TODO.md`/OpenSpec/README 更新，中文 emoji/scope 提交，推送 main 上线并验证香港源站。

#### 阶段 4 验收与上线记录（2026-12-26）

- [x] 文档：`static/reader3d/README.md` 增补「植被着色器专项」章节；OpenSpec `gelatin-native-webgpu-migration` 增补 R9 与 tasks；`TODO.md` 阶段 1–4 记录；提交链 `1034debf`（植被）→ `4afc3f57`（各向异性 16 + 阶段 2 取舍）→ `88a5e93b`（纹理各向异性跟随）→ `30de6961`（阶段 1–3 文档）。
- [x] 验证收据：`pnpm -w run check` 0 errors / 3 既有 warnings；空间单测 27 文件 / 171 项；空间 E2E 40 passed / 8 skipped（Chrome 硬件 WebGPU，含 `data-room-foliage`/`data-room-foliage-sky=baked` 断言；链接弹窗用例单跑 3/3 通过，确认属并行负载下偶发抖动）；`pnpm -w run build` 预算全通过（HTML 48,517/51,200、单 CSS gzip 23,471/25,600、入口 7,860/8,192、递归 1,107,099/1,310,720）。
- [x] 上线与生产冒烟：推送 `feat/native-webgpu-gelatin` 与 `main`（ff 7fc9e427→30de6961）；`deploy-docker.yml` CI run `51950930415` 成功；watchtower 更新香港源站——线上 `/reader/spatial-room.js` 与本地产物逐字节一致（`3efdec92…`，24,169 B，no-cache），引擎 chunk `chunk-DJeIsBSi.js` 逐字节一致（`0cf47117…`，555,000 B）。生产 1440×900@2x（香港源站）冒烟：跨境冷缓存就绪 78–105 s；`foliage=layers:17,near:295,far:418,instances:713,species:7`、`foliageSky=baked`、`coast=terrain:131072,rocks:12,palms:166,bushes:368,trees:179,fish:45`、`coastCull=67/187:242930/330940`、`villa=core+annex`、`dpr=2.0000`、`quality=cinema`、`antialias=msaa`、画布 2880×1800、0 pageerror/console error；截图确认默认视角完整。本轮冒烟时本机 WindowServer/ZCode/ego 占用 45–48%，室内 39.6 fps；同条件本地 43233 室内 42.1 fps，重启预览后单独复测海边/看海 60.1–60.4 fps（与阶段 1 记录一致）。

## Villa Nova 北侧入口立面修复与资产缓存失效（2026-12-24）

- [x] 根因：`scripts/build-villa-assets.ts` 的 `EXCLUDED_AREAS` 误把 `Arrival court`（北侧入口立面：外墙木格栅、入口门洞后的木格栅背景墙与圆镜、花箱/绿植、二层外立面）与 `Beach club`（沙滩休闲区：躺椅/遮阳伞/冲浪板/花箱）整块排除，导致北墙中段 4.9m 入口大洞后无几何、朝北看/北面看缺一整片墙与入口庭院；`White sand cove` 仅保留沙盘花箱 `Coral blossom`/`Bougainvillea`（归 core）。
- [x] 重烘焙：`EXCLUDED_AREAS` 仅剩 `White sand cove`；`CORE_AREAS` 加 `Arrival court` + `Beach club`。新资产：`core-solid` 146 对象 / 217,092 tris / 4,377,312 B、`core-double` 39 对象 / 128,992 tris / 3,782,880 B（含 Arrival court 13 solid+3 double、Beach club 8 solid+3 double、White sand cove 2 double）；`annex-solid`/`annex-double` 不变（74/53,692、17/87,596）；透明对象 15 不变。
- [x] 缓存失效链路：`manifest.json` 增加内容哈希 `version`（当前 `8c45bffcc5f7`，覆盖 g4pack/transparent/materials/tex）；`villa-runtime.ts` 先以 `?rev=` 拉 manifest，再把 `?v=<version>` 拼到所有 g4pack / transparent / 材质贴图 URL；`engine.ts` 动态加载 `villa-runtime.js` 带 `?v=2026-12-24-arrival`；`static-server/src/http_cache.rs` 与 `deploy/nginx.conf` 将 `/reader/villa-runtime.js`、`/reader3d/villa/manifest.json` 改为 `no-cache`（其余 `/reader3d/` 长缓存）；新增 Rust 单测 `villa_manifest_is_never_long_cached` 与入口列表断言。
- [x] 验证：`pnpm -w run check` 0 errors / 3 既有 warnings；空间单测 26 文件 / 165 项；Rust 静态服务器 114/114；`pnpm -w run build` 预算 HTML 48,793/51,200、CSS gzip 23,471/25,600、入口 gzip 7,862/8,192、递归 gzip 947,298/1,048,576；空间 E2E 40 passed / 8 skipped；生产预览 1440×900@2x：`villa=core+annex`、`coastCull=74/189:302420/468704`、rAF 58.99 fps、0 errors；实测请求均带 `?v=8c45bffcc5f7`；多视图截图确认北侧入口（镜墙/木格栅/花箱/台阶）、室内朝北、沙滩休闲区与默认视角完整。
- [x] 说明：此前“很多看不到/墙不见了”的直接原因是上述两区被排除；旧浏览器若仍加载旧 `villa-runtime.js`/旧 manifest，新版本通过 `?v=`/`no-cache` 强制失效；仅当浏览器缓存了 30 天的旧 `reader3d/villa/*`（无 `?v=`）时，会因 URL 变化自动绕过。
- [x] 提交与上线（2026-12-24）：`c8366b9a`（修复/资产/缓存）+ `f1d3de9d`（文档）推送 main；`deploy-docker.yml` CI run `51520244164` 成功；watchtower 更新香港源站（线上 `villa-runtime.js` 106,200 B 且 `cache-control: no-cache`、`manifest.json` `version=8c45bffcc5f7` 且 `cache-control: no-cache`）。生产 1440×900@2x 冒烟：就绪 69.0s（跨境冷缓存）、60.23 fps、2880×1800、`villa=core+annex`、`coastCull=74/189:302420/468704`、`quality=cinema`、`antialias=msaa`、请求均带 `?v=8c45bffcc5f7` / `?rev=2026-12-24-arrival`、0 console/page error；截图确认默认视角与朝北（书架/画/边柜/木格栅）完整。

## Villa Nova 写实海边豪宅、meshlet CLOD 与海岸分块视锥剔除（2026-12-23）

- [x] Villa Nova 资产管线 `scripts/build-villa-assets.ts`：`bakeSceneSnapshot` meshlet g4pack 分 `core-solid`（4,056,000 B / 125 对象 / 201,792 tris）、`core-double`（1,258,176 B / 31 对象 / 53,052 tris）、`annex-{solid,double}`（925,616 B / 74 对象 / 53,692 tris；1,731,680 B / 17 对象 / 87,596 tris）；透明对象（玻璃/纱帘/泳池水）抽为 `transparent.bin+json`（390,496 B / 15 对象）；`materials.json`（53 槽位 / 46 实际使用）、`tex/` 22 张去重 AVIF（约 1.36 MiB）、`manifest.json` 与 `LICENSE.txt`（Lotlight Studio Asset licence 1.0 原文）；原始 GLB 不入库（`VILLA_NOVA_GLB` 可指定）。
- [x] meshlet 运行时 `villa-runtime.ts`：独立 island entry（`build-reader-island.ts` 新增 `villa-runtime`，非字面 URL 动态 import 不挤占递归预算）；mount 前 `loadVillaSceneMaterials` 注入 53 项有序材质（贴图异步不阻塞首帧）；`attachMeshletRuntime` 四包 `forward-1x` + `errorThresholdPx:1.5` + `useSceneMaterials` + castShadow + Hi-Z 遮挡剔除 + cone/lod/frustum 裁剪；core 首屏 `attachCore()`、首帧后 450ms `loadAnnex()`；透明网格世界坐标 BLEND（`depthWrite:false`）；诊断 `data-room-villa=core|core+annex`。
- [x] 场景接入：旧书房壳体/家具/露台/屋顶/柱/旧书架桌椅植物移除；`room-layout.ts` 统一 `ROOM_FLOOR_Y=2.63`、`VILLA_FOOTPRINT`、`BEACH_SAND_Y=0.08`、`PIER_START`、`ROOM_ANCHORS`、`READING_ANCHOR`；2 组书架 18 格（新 `ShelfCell{position,yaw,normal,lateral}` 与 `shelfBookPlacement`）；阅读躺椅/边桌/阅读相机/书页、书桌+笔记本+OS 投影/点击、风铃、钓鱼渔具/栈桥/鱼群/瀑布/云林/海鸥/环境音景/主题全部重安置；碰撞盒、A* 地板寻路（`floorDistance` 用 `ROOM_FLOOR_Y`）、默认相机（走道 `(2.55,4.18,-4.3)`，横屏 yaw π−0.25、竖屏 π−0.22）同步。
- [x] 海岸分块 + CPU 视锥剔除：`coast-scene.ts` 189 个 chunk（terrain 70m / rocks 32m / near flora 24m / far flora 32m / pier 8m），`updateCull(viewProjection,margin=1.2)` 设置 `mesh.visible`（castShadow 分块安全边距 18m）；`frustum.ts` 六平面 AABB 测试；`scene-world.update` 传 VP；诊断 `data-room-coast-cull=visible/total:visibleTris/totalTris`。
- [x] 海岸地形/生态重排：`coast-terrain.ts` `SAND_PAD`（±16.5 x / -16..21 z / slopeEnd 27）与 `VILLA_FOOTPRINT` 避让；`coast-pier.ts` 用 `PIER_START`（14.6,17.2）；`coast-waterfall.ts` 观看视角 `(-10.8, 4.13, 13.05)`；`coast-shoal.ts` 三鱼群移新水线外（4.6,31.4 / -9.8,32.6 / 16.2,35.2）；`coast-ambient-audio.ts` 瀑布距离 `(dist-20)/48`；`scene-fishing.ts` 用 `ROOM_ANCHORS.fishing` 与偏移常量。
- [x] 测试：新增 `frustum.test.ts` 3 项与 `coast.test.ts` 分块视锥剔除 1 项（共 17 项）；空间单测 26 文件 / 165 项全过；`pnpm -w run check` 0 errors / 3 既有 warnings；空间 E2E 40 passed / 8 skipped（新增 `data-room-villa`、`data-room-coast-cull`、`villa-nova` decor 断言）。
- [x] 构建预算：`pnpm build` 通过；首页 HTML 48,699/51,200、单 CSS gzip 23,471/25,600、空间入口 gzip 7,861/8,192、空间递归依赖 gzip 947,262/1,048,576。
- [x] 本地实测（dev 43235，1440×900@2x Chrome WebGPU）：`villa=core+annex`、`coastCull=74/189:302420/468704`、rAF 60.01 fps、`quality=cinema`、`antialias=msaa`、`dpr=2.0000`、0 console/page error；Villa 可见 104,441/396,132 tris（cull 73.63%；core-solid 90.16%、core-double 76.88%、annex-solid 96.62%、annex-double 95.9%；四包均 `forward-1x` + BVH + two-pass Hi-Z）。
- [x] 许可记录：`static/reader3d/villa/LICENSE.txt` 与 `manifest.json` 写明 Lotlight Studio Asset licence 1.0（仅允许作为完成项目集成部分分发，不得独立分发/资产库/再许可）；`static/reader3d/README.md`、OpenSpec R6 与构建脚本同步记录；仓库公开，raw g4pack/AVIF 为集成式打包，需继续关注第三方抓取提取风险。
- [x] 提交与上线（2026-12-23）：`6d6c7af3`（代码/资产/测试）+ `02e73382`（文档），推送 main；`deploy-docker.yml` CI run `51324518367` 成功（GHCR 推送）；watchtower 已更新香港源站（线上 `reader/villa-runtime.js` 105,691 B，last-modified 11:51:40 GMT，`/reader3d/villa/manifest.json` 200）。生产 1440×900@2x 冒烟：就绪 34.9s（跨境冷缓存）、rAF 60.05 fps、画布 2880×1800、`villa=core+annex`、`coastCull=74/189:302420/468704`、`quality=cinema`、`antialias=msaa`、`dpr=2.0000`、首次手势后 `ambient=on`、0 console/page error。

## 渲染精度修复：2048² 纹理数组、前景 detail=2、礁石 refine 与地形 256 段（2026-12-21）

- [x] 书册图集 `book-atlas.ts` + `scene-pages.ts`：书脊（192×720，10×2/页）、封面（640×880，3×2/页）、伴书假书（128×512，6/页）改为共享 2048²（假书 1024²）画布的不同 UV 格（`repeat`/`offset`，画布顶行 = v=0，引擎 `flipY:false`）。此前 18 本书 + 假书 + 家具/房间 PBR 共 56 层材质纹理触发引擎 `wantedSize()`（`layers>32 && layers*size²*16>512MB`）把整套纹理数组（含 2K 家具/地板）降到 512²；改后 23 sets / 31 层，引擎自动启用 **2048² 纹理数组**（`rebuilds=1`、VRAM 2148MB、60 fps、0 errors），书脊/封面文字与家具 PBR 恢复原生分辨率。`engine.ts` 记录不再自有独立书册纹理，释放时仅回收图集格。
- [x] 前景灌木 detail=2 `coast-flora.ts`：`buildCoastBush(detailed, dense)` / `buildCoastSeaGrape(detailed, dense)` 支持上游 photo 的 detail=2 近景模板（密集行分段 + 撕裂叶缘/扇贝缺口 + 中脉）；`coast-scene.ts` 露台边 `foregroundClusters` 改用 `bushNearData`（426v/549t）/`seaGrapeNearData`（339v/432t），消除扇叶厚丛"龙舌兰"低模观感；远/中景保持 detail=1 控制规模。
- [x] 礁石精度 `coast-rocks.ts`：移植上游 v2.0.3 `refineJoints`（沿 bed/joint 缝 `<0.062` 的边 1→2/1→3/1→4 细分、跨面共享中点）与 refine 风化（层理缺口 chip/notch、岩檐回退 excess、浪蚀栈台 bench、空洞 voids 与 pocket）；`buildCoastRock(detail, weathered, refine)`。`coast-scene.ts` 近景双子海蚀柱与瀑布岩柱用 30 段 refine（32,646 tris/个），其余 hero/mid/small 提至 26/19/14 段（软件档保持 12/9/7）；场景礁石合计 144,452 tris。
- [x] 地形 `coast-terrain.ts`：完整档段数 176 → 256（131,072 tris，约 45ms 生成；软件档保持 112 段 25,088 tris），远景山脊/崖壁折线明显改善。
- [x] 测试：`coast.test.ts` 新增 refine 礁石三角形提升/索引有效、detail=2 灌木/海葡萄无退化且显著加密、256 段地形断言（`coast.test.ts` 16 项）；新增 `book-atlas.svelte.test.ts` 5 项（格位 UV/去重/释放复用/空页不新增/画布非空）。空间单测 161/161（25 文件）。
- [x] 验证（dev 5199，1440×900@2x）：`arrays {size:2048, layerCount:31, rebuildCount:1}`、`vram 2148MB`、`triangles 741,245`、`drawCalls 446`、`frameMsP50 16.8 / p95 18.3`、rAF 3s 60.03-60.79 fps、`quality=cinema`、`antialias=msaa`、`dpr=2.0000`、`data-room-coast=terrain:131072,rocks:12,palms:172,bushes:391,trees:114,fish:45`、0 console/page error；书册刷新（`refreshRecordMaterials` 全量）后 `rebuildCount` 仍为 1、层数不变、`atlas {spinePages:1,coverPages:3,spineCount:18,coverCount:18}`；截图确认前景灌木叶片撕裂/中脉清晰、海蚀柱与瀑布岩柱裂缝/岩层细节、书脊/家具贴图锐利。
- [x] 构建与 E2E：`pnpm build` 预算 HTML 48,699/51,200、CSS gzip 23,471/25,600、入口 gzip 7,861/8,192、递归 gzip 945,417/1,048,576；本地 43234 生产预览就绪 1.6s、60.13 fps、0 errors；空间 E2E 40 passed / 8 skipped（2.3m）。
- [x] 提交与上线：`cf64289b`（代码/测试）+ `ad4bc4e6`（文档）；`deploy-docker.yml` CI run `50782579550` 成功；线上 `spatial-room.js` 与引擎 chunk `chunk-BeTWKcHx.js` 与本地构建逐字节一致（watchtower 已更新香港源站）。生产 1440×900@2x 冒烟：就绪 9.4s、60.26 fps、画布 2880×1800、`coast=terrain:131072,rocks:12,palms:172,bushes:391,trees:114,fish:45`、`quality=cinema`、`antialias=msaa`、`dpr=2.0000`、首次手势后 ambient `on`、0 console/page error。

## 树干修复与影院档画质基线（2026-12-21）

- [x] 修复棕榈树干面片丢失（树没有树干）：`coast-flora.ts` 的 `palmStem` 环索引沿用旧上游移植 bug（`prior = start + count + 1` 使同环 `prior+i-1` 与 `p-1` 重合，生成退化三角形），改为每环记录环首 `start`（`if (i===0) start=p`、环末 `prior=start`），与上游 `native/photo/bark.mjs` 一致；修复后 palmLow/Mid/Close 退化三角形 14.8%/28.3%/19.6% → 0%，顶点数不变（486/2,352/2,982），树干面积 28.98/31.90/34.80；`coast.test.ts` 新增全部植被模板（棕榈三级 LOD、云林 0/1/2、海岸树、灌木/海葡萄/沙丘草/高地灌木）退化三角形断言。
- [x] 按 `@gelatin/engine@1.7.4` 文档显式开启基础渲染画质（`render-quality.ts`）：`quality:"cinema"`（cookbook recipe 17）、`antialias:true`、`msaa:4`、`taa:false`（文档：taa 会以 1× 时间抗锯齿替代 4× MSAA）、`ssao:true`、`ssgi:true`、`ssr:true`、`shadows:true`、`shadowSize:2048`、`maxDpr:2`、`drs:false`、`toneMapping:"agx"`；`ssgiStrength:0.35`。不使用 XeGTAO/平面镜反射，保留原生 MSAA 与静态 CSM 阴影 + SSR。
- [x] 修复主题/曝光切换悄悄重置画质：`applySceneEnvironment()` 此前只传少数字段给 `setEnvironment`，引擎按 coastal 预设把 `ssrStrength/ssaoStrength/ssgiStrength/shadowBounds/shadowAutoUpdate/天空/雾` 等重置；现全部经 `coastEnvironment()` 输出完整画质常量 + 动态太阳/曝光/雾/水位，暗色/亮色 `setTheme` 往返实测字段不丢。
- [x] 诊断：`data-room-quality=cinema`、`data-room-lighting=coastal-atmo-ibl+csm-shadow+ssr+ssao+ssgi+msaa4`；`data-room-antialias` 改为读取 viewer 实际 MSAA 采样数（`getMsaaCount()>=2 → msaa`）；类型 `RoomQuality` 改为 `cinema | standard`，E2E 断言同步。
- [x] 验证：`pnpm -w run check` 0 errors/3 既有 warnings；空间单测 155/155（24 文件，`coast.test.ts` 15 项）；开发服务器 1440×900@2x 实测 `quality=cinema`、`msaa=4`、`ssgi=true`、`ssao=true`、`ssr=true`、`taa=false`、画布 2880×1800、rAF 3s 实测 60.33 fps（p50 16.7ms/p95 18.2ms）、0 console/page error；截图确认树干可见、瀑布水帘/水雾、海鸥/鱼群正常。

## 展示级生态（植被/钓鱼栈桥/瀑布/鸟叫音景）与翻页清晰度修复（2026-12-21）

- [x] 字段顶点色材质 `coast-materials.ts`：手写小型 `fieldGraph` WGSL（不引入约 37KB gzip 字段编译器）让地形/礁石/植被/栈桥烘焙顶点色进入字段 PBR 片元 `fo.color * i.vCol.rgb`；地形/礁石加程序化噪声细节、粗糙度与凹凸；植被风摆 `wind:0.34,wFreq:1.35`。`gelatin-renderer.ts` 的 `meshDataFor` 默认 `attr.y=attr.w=1` 并把 `sway` 写入 `attr.z`，`geometrySignature`/`materialSignature` 纳入 sway 与 fieldGraph/wind。
- [x] 完整上游 v2.0.3 植被模板 `coast-flora.ts` + 密植布局 `coast-scene.ts`：棕榈 close/mid/low（3,022/2,086/338 tris）、滨岸扇叶/海葡萄、沙丘草、高地灌木、海岸树、云林 LOD0/1/2（344/588/11,550v，编码色解码为线性 RGB），全模板烘焙 `sway`；确定性避让水线/露台/栈桥走廊/礁石与亭体树冠净空（修复枝叶穿进墙面/屋顶）；近景合并网格投影、远景不投影。全量 `data-room-coast=terrain:61952,rocks:12,palms:172,bushes:391,trees:114,fish:45`（软件档 129k tris）。
- [x] 钓鱼栈桥 `coast-pier.ts`：上游 `pier.js` 蓝图移植（10 跨弧形轴 x0=9.4→13,z=-10→29、22 桩、横纵梁/膝撑/桥板/螺栓、缆绳、救生圈、泳梯、贝类），负红材质 mask 改正向线性色；完整 25,045v/25,074t、软件档 4,454v/3,484t，投/接阴影；移开冲突礁石。
- [x] 瀑布 `coast-waterfall.ts`：左前海湾新增瀑布礁石岩柱（第 12 座礁石），水帘贴朝向露台岩面（26×10 网格 + 14 片水雾公告板，353v/548t），`postOpaque` 自定义 pass（MSAA 4x、alpha 混合、深度测试不写深度）流动条纹/泡沫/水雾着色；HUD 指引「看瀑布」620ms 相机过渡（阅读中合书落到该视角，站位在露台 bounds 内）。
- [x] 环境音景 `coast-ambient-audio.ts`：24kHz 五层无缝循环纯 Web Audio 合成（海浪/风/林鸟虫鸣/海鸥/瀑布，约 30ms 合成）；首次 pointerdown/keydown 惰性解锁 `AudioContext`，`off|locked|on` 写 `data-room-ambient-audio`；HUD 指引「环境音景」开关，瀑布声随相机距离衰减。
- [x] 翻页发糊修复 `page-surface-pass.ts`：四张页面网格从引擎主场景跳过（`userData.gelatinSkipRender`），以 2× 画布独立单 mip sRGB 纹理 + 片元 2×2 像素足迹四点采样在 `postOpaque`（MSAA 4x + 深度写入）自绘，消除引擎 2048² 纹理数组三线性 mip 在翻页时导致整页发糊（静止页仍由 HTML-in-canvas DOM 覆盖层保持锐利）。
- [x] 验证：`pnpm -w run check` 0 errors/3 既有 warnings；空间单测 153/153（24 文件；`coast.test.ts` 13 项）；空间 E2E 40 passed / 8 skipped（2.2m）；最终构建预算 HTML 48,671/51,200、CSS gzip 23,538/25,600、入口 gzip 7,863/8,192、递归 gzip 944,493/1,048,576；1440×900@2x 预览 60.16 fps（p50 16.7ms/p95 18.2ms/max 18.7ms）、画布 2880×1800、本地暖缓存就绪 1.22s、0 console/page error；`data-room-coast` 见上、`data-room-decor` 含 `fishing-pier,waterfall,ambient-soundscape`、`data-room-ambient-audio` 初始 `locked`、手势后 `on`。
- [x] 提交：`b7b3e97e`（代码/测试）+ `9314661b`（文档）+ `33fd35c5`（环境音解锁状态同步修复+单测）；推送 main 触发 `deploy-docker.yml`（CI run `50663658612` / `50664877790` 成功，GHCR 与 Docker Hub 双推）。
- [x] 上线与生产冒烟（2026-12-21）：watchtower 已更新香港源站（`reader/spatial-room.js` last-modified Sun, 20 Dec 2026 18:47:01 GMT）；1440×900@2x 生产实测就绪 8.5s、60.10 fps、画布 2880×1800、0 console/page error；`ocean=webgpu-iffth-shore`、`environment=procedural-coastal-atmo-v203`、`lighting=coastal-atmo-ibl+csm-shadow+ssr`、`coast=terrain:61952,rocks:12,palms:172,bushes:391,trees:114,fish:45`、`decor` 含 `fishing-pier,waterfall,ambient-soundscape`；首次手势后 `data-room-ambient-audio` 由 `locked`→`on`；「看瀑布」相机过渡到位且水帘/水雾可见。

## 渲染光影/清晰度、DPR 对齐、Worker 小游戏与上游 v2.0.3 动物替换（2026-12-20）

- [x] 上游基线跟进 Ultra Water v2.0.3（`4f11734cd73b21addfb4a523631e9d019a16d1d4`）与 `@gelatin/engine@1.7.4`（Safari 26 WGSL 常量过滤、half-float carry 修复等）；`coast-upstream/LICENSE` 与 `THIRD_PARTY_NOTICES.md` 核对与上游一致。
- [x] 光影/清晰度：移除 4K 天空全景球与 1K HDRI 双重环境，改用引擎 coastal 程序化大气（天空/IBL/反射/水面统一由场景 DirectionalLight 太阳驱动）；CSM 双级联阴影（`shadows:true`、`shadowSize:2048`、`shadowBounds` 覆盖书房与海岸 ±30 m，`shadowAutoUpdate:false`）；`ssr:true`、`ssao:0.85`、`ssgi:false`、AgX 色调映射；引擎时钟接入真实 `dt`（iFFT 海面/焦散/云/动物不再冻结）；书页画布倍率 1.5→2.0；地形 detail/normal 贴图 128²→512²。
- [x] DPR 对齐：`engine.ts` 取消 1.75 起始上限与慢帧自动降分辨率，渲染像素比精确等于 `devicePixelRatio`（上限 `maxPixelRatio:2`）；1440×900@2x 实测画布 2880×1800、`data-room-dpr=2.0000`，实测 60.20 fps。
- [x] 卡顿修复：修复 `materialInput(create=true)` 绕过签名缓存导致 352 条目重复转换的 ~3.4s 主线程长任务（缓存命中直接返回）。
- [x] 主线程小游戏：`loading-game.ts` 改为 `OffscreenCanvas + Worker` 运行（主线程仅转发 pointer/键盘与分数；不支持时自动回退主线程），游戏 chunk 10,009 B raw ≤ 10 KiB；E2E 验证加载屏期间小游戏在 Worker 中运行、进度继续推进、ready 后清理。
- [x] 上游动物替换：
  - 海鸥：移植 `scripts/island/gull-body.mjs`/`gull-wing.mjs`/`gull-light.mjs` 并变换适配引擎帧 uniform/HDRI/CSM；程序化网格 10,647 顶点/17,862 tris，顶点着色器 `bendGullWing` 肩—肘—腕关节链弯曲 + 12 条航线（`coast-gulls.ts`）；注册为 `postOpaque` 自定义渲染 pass（`coast-animal-pass.ts`）。
  - 鱼群：移植 `src/scene/shoal.js` 变换终稿的 570 顶点/932 tris 网格与 `sampleShoal`；3 群 45 尾本地浅湾鱼群，顶点着色器脊柱波动/胸鳍/尾鳍，片元着色器鳞片/眼/鳍膜/水体吸收/焦散/阴影；注册为 `postOpaque` 自定义渲染 pass。
  - 移除 `mint_seagull`/`mint_albatross` GLB（2.9MB）、`hawaii_lava_beach_1k.hdr`/`4k.avif`（2.4MB）与未用 `waternormals.avif`；`scene-wildlife.ts` 退为诊断根节点（`birdCount=12`、`fish=45`）；诊断 `data-room-environment=procedural-coastal-atmo-v203`、`data-room-lighting=coastal-atmo-ibl+csm-shadow+ssr`。
- [x] 验收：`pnpm -w run check` 0 errors/3 既有 warnings；空间单测 146/146（含新增海鸥/鱼群网格与采样 2 项）；空间 E2E 40 passed / 8 skipped（2.3m）；SSG E2E 76/76；全量单测 1015 passed / 4 既有无关失败（EventView 2 + publish-helper 2）；Rust 113/113；构建预算 HTML 48,361/51,200、CSS gzip 23,538/25,600、入口 gzip 7,761/8,192、递归 gzip 925,516/1,048,576；生产产物预览 1440×900 60.20 fps、0 console/page error、画布 2880×1800。
- [x] 提交：`82ff6db6`（代码/资源/依赖/测试）+ `9302ae54`（文档 OpenSpec/README）+ `ff7870b1`（TODO 收口），推送 main 触发 `deploy-docker.yml`（CI run `50620682411` 成功，GHCR 与 Docker Hub 双推）。
- [x] 上线与生产冒烟（2026-12-20）：watchtower 已更新香港源站 `gaubeeos`（线上 `spatial-room.js`/引擎/加载屏/游戏 chunk 均指向新产物，last-modified 11:46:54 GMT，游戏 chunk 10,009 B Worker 版）；1440×900@2x headless Chrome：`environment=procedural-coastal-atmo-v203`、`lighting=coastal-atmo-ibl+csm-shadow+ssr`、`decor` 含 `fused-coast-study/iffth-ocean/seabirds`、`coast=terrain:61952,rocks:11,palms:30,bushes:46,trees:58,fish:45`、`birds=12`、`ocean=webgpu-iffth-shore`、`dpr=2.0000`、画布 2880×1800、三轮 60.4 fps；加载屏 11→19→34(0/18)→…→90 全程显示，小游戏 Worker 可玩（pointer 74 次、最高 24 分），冷缓存就绪 43.7s；文章深链 `?view=3d` 5.5s 就绪、`book-format=book`/`phase=reading`；0 console/page errors。

## 书房渲染升级、Ultra Water v2.0.2 跟进与加载小游戏（2026-12-19）

- [x] 渲染升级：`mountViewer` 开启 `ssr:true`；environment `ssrStrength:1.0`、`ssaoStrength:0.8`、`shadowStrength:1.15`；VSM `shadowBounds` 扩为海岸 ±26 m（`center:[0,1.2,3]`、`back:40`、`near:0.5`、`far:90`、`singleCascade:true`）；地形 `receiveShadow` + 128² 程序化法线贴图；礁石/棕榈/灌木/云林投射阴影，礁石与近景棕榈接收阴影；玄武岩改为中性深色矿物分层 + 苔藓顶点色。
- [x] 上游跟进 Ultra Water v2.0.2（`b65fd6de6ed5cb34e34c9e109b7c2a8f0b7ce17b`，`LICENSE`/`THIRD_PARTY_NOTICES.md` 与上游字节一致）：新增 `coast-gulls.ts` 适配上游 `gull-flight.mjs` 的连续滑翔—扑翼/向心 bank/高度微分，生成 9 条本地跨海航线并驱动 `mint_seagull` 实例（总鸟数 47）；新增 `buildCoastCanopyTree` 云林冠层树共 58 棵（近/远合并网格），棕榈 30、灌木 46；诊断 `data-room-coast=terrain:61952,rocks:11,palms:30,bushes:46,trees:58,fish:30`、`data-room-decor` 增加 `cloud-forest`。
- [x] 加载进度屏：`RoomEngineOptions.onProgress` 贯穿 `index.ts → engine.init → loadRoomAssets` 的真实阶段（5/11/19/27 → 32 → 34..80 按 22 项资源逐项计数 → 82/87/90/98 → 100），两处 rAF 让帧避免长任务；WebGPU adapter 探测通过后才动态加载 `loading-screen.ts`，成功/失败/停止都销毁 DOM 与游戏；`reading.css` 删除旧伪元素加载文案。
- [x] 等待小游戏「潮汐拾贝」：`loading-game.ts` 纯 Canvas 2D 接贝壳(+1)/金贝壳(+3)、躲海胆(-1/清连击)、连击奖励、粒子/震动、pointer/触摸/方向键或 A/D、ResizeObserver + DPR、`destroy()` 回收 rAF/监听；加载屏与游戏为独立动态 chunk：4,638 B / 8,901 B raw（gzip 2,150 B / 3,244 B），均 ≤ 10 KiB，不占入口/CSS 预算。
- [x] 验证：`coast.test.ts` 4/4；空间 E2E 40 passed / 8 skipped（4.3m；含融合首页单世界、加载屏真实进度与 ≤10KB 小游戏、目录 404 不加载引擎 chunk、`/coast/` 重定向、原有全部阅读/钓鱼/风铃/OS/深链用例）；最终构建复验融合首页/加载屏/无 WebGPU/目录 404 4/4；SSG E2E 76/76；全量单测 1013 passed / 4 既有无关失败（EventView 2 + publish-helper 2）；Rust 113/113；`pnpm check` 0 errors/3 既有 warnings；构建预算 HTML 48,361/51,200、CSS gzip 23,538/25,600、入口 gzip 7,760/8,192、递归 gzip 904,759/1,048,576。
- [x] 最终构建预览（1440×900）三轮 60.33 fps、就绪 5.15s、0 console/page error；诊断 `renderer=webgpu/quality=high/antialias=msaa/engine=gelatin/ocean=webgpu-iffth-shore/birds=47/interactive=true`；桌面/移动加载屏截图与内外景截图验收通过。
- [x] 发布：`dd6b306f`（代码）+ `ee53912a`（文档）推送 main；CI run `50458067019` 成功；watchtower 更新生产容器 `gaubeeos`（ghcr.io/gaubee/gaubee.com:latest，Up），线上 `index.html`/`spatial-room.js`/两个加载小 chunk 与构建产物哈希一致，`/sw.js` 为 `gaubee-sw-v10`，`/coast/` 200 且 meta refresh 回 `/`。生产 1440×900 冒烟：加载屏实际显示 11%→19%→34(0/22)→…→78(21/22)→90 并全程可玩小游戏 chunk，最终 60.33 fps、`ocean=webgpu-iffth-shore`、`coast=terrain:61952,rocks:11,palms:30,bushes:46,trees:58,fish:30`、`birds=47`、`decor` 含 `cloud-forest`、loader 清理、0 console/page errors；当前跨境冷缓存首次就绪约 82s（本地/线上实测资产链路约 150–240 KB/s，加载屏与真实阶段进度全程覆盖），暖缓存/本机预览 5.15s。

## 融合海岸与书房为单一世界（2026-12-19，Owner：要融合，不是两个）

- [x] 清除双场景：删除 `coast-overlay.ts`、`static/reader3d/ultra-water/` 独立 3MB HTML、`data-room-state=coast`、`data-room-coast=open`、HUD/首页「海岸漫步」按钮与覆盖层样式；`/coast/` 改为静态重定向到 `/`；首页 `/` 直接启动唯一 WebGPU 场景（无 iframe、无覆盖层）。
- [x] 移植 Ultra Water 真实海岸（MIT，`coast-upstream/` 保留许可证）：`coast-terrain.ts` 真实岛屿高度场/噪声/沙滩起伏/地形网格（61,952 tris）；`coast-rocks.ts` 玄武岩裂隙礁石与 3 座海蚀柱；`coast-flora.ts` 写实棕榈与灌木；`coast-scene.ts` 合并静态几何 + 26 条浅水鱼 + 4 条跃水鱼。
- [x] 海面升级为引擎内置三阶 iFFT（256²）并烘焙岸线水深：浅水色、破浪、湿沙、焦散、太阳高光；径向海面网格 + `layer:'water'` 材质；诊断 `data-room-ocean=webgpu-iffth-shore`、`data-room-coast=terrain:61952,rocks:11,palms:24,bushes:30,fish:30`、`data-room-decor=fused-coast-study,...`。
- [x] 默认书架机位抬高至 `(0.65,1.98,-3.5)`，首屏同时可见书架/书桌/阅读区与沙滩破浪、海蚀柱、棕榈、海鸟；海鸟改绕真实海蚀柱，天空全景转向蓝天海面；阅读/电脑/钓鱼/风铃/翻页/杂志/年卷/分享/深链全部保留。
- [x] 验证：`coast.test.ts` 3 项；空间 E2E 39 passed / 8 skipped；SSG E2E 76/76；空间/阅读/SW 单测 150/150；全量单测 1012 passed / 4 既有无关失败；生产预览 1440×900 约 60.2 fps、就绪 4.3s、0 错误（既有 studio fog 警告除外）；构建预算 HTML 48,493/51,200、CSS gzip 23,538/25,600、入口 7,514/8,192、递归 895,478/1,048,576。
- [x] 提交 `f3904f8e`（代码）+ `8ba51cbf`（文档）推送 main；GitHub Actions `deploy-docker.yml` run `50450455595` 成功；生产容器重建中短暂出现 502（compose 中途留下的 Created 临时容器、旧容器已停），在 `gaubee-cloud:/etc/edge/gaubeeos` 执行 `docker compose up -d --no-deps gaubeeos` 恢复（新容器 41c9a86efb6d Up）。线上冒烟：首页 200（`/` 无覆盖层/iframe/coast 按钮，`renderer=webgpu`、`ocean=webgpu-iffth-shore`、`coast=terrain:61952,rocks:11,palms:24,bushes:30,fish:30`、18 条目、interactive、约 60fps、0 错误仅既有 studio fog 警告）；`/coast/` 200 且脚本跳回 `/`；跨洋首次就绪约 15.8s（本地预览 4.3s）。

## 书房全量迁移 Gelatin 原生 WebGPU 与海岸世界（2026-12-18）

- [x] 彻底移除 Three.js：删除 `three` / `@types/three` 依赖与全部源码导入；`three-*.ts` 重命名为 `scene-*.ts`；新增 `@gelatin/engine@1.7.3` 作为唯一 3D 渲染栈。
- [x] 本地 Gelatin 场景层：`gelatin-math/geometry/materials/scene/renderer.ts` 提供 BufferGeometry/几何体/CanvasTexture/PBR & Basic 材质/灯光/透视相机/射线拾取/GLTF 加载；`RoomRenderer` 用 `mountViewer({preferredBackend:'webgpu',strictBackend:true,quality:'high',msaa:4})` + `viewer.advance(0,{waitGpu:false,resumeRealtime:false})` 驱动既有 ticker，动态 CanvasTexture 书页/封面随翻页更新。
- [x] 功能保持：书架/取书/3D 纸页、4 开 3 列杂志滚动镜头、年卷、双向翻页、电脑 OS、钓鱼、风铃物理、鸟群/鸟岛、A* 寻路、主题与移动端全部通过 E2E；WebGPU 不可用仍直接 2D，无 WebGL 回退。
- [x] Ultra Water 海岸世界：vendor MIT 上游 `docs/index.html`（commit `bd84ec7ee1d5c4525a9dbdda163841950f4a801a`，15 场景全部程序化 WebGPU：海水/沙滩/礁石/山/鱼群珊瑚/棕榈/瀑布河流等）+ `LICENSE`/`THIRD_PARTY_NOTICES.md`；书房 HUD“海岸”全屏覆盖层（打开暂停房间、关闭恢复）；`/coast/` 独立页与首页“海岸漫步”入口；上游无鸟模型，书房保留 Mint 信天翁/海鸥。
- [x] 验证：`pnpm check` 0 errors；空间 E2E 38 passed / 8 opt-in skipped；SSG E2E 76/76；空间/阅读单测 140/140；全量单测 1009 passed（4 个既有无关失败：EventView/publish-helper）；Rust 113/113；原生 Chrome 硬件定向 4/4；M6 生产预览 60.0–60.3 fps、就绪 3.9s、319 draw calls/987k tris、0 GPU 校验错误；视觉收据含 390/744/1024/1440 明暗书架与阅读（背景/3D 页面/海岸截图）。
- [x] 预算门禁：空间递归依赖由 Three 栈 365 KiB 变为 Gelatin 原生栈 886,657 B（866 KiB），上限由 512 KiB 调至 1,048,576 B；其余通过（HTML 49,232/51,200、CSS gzip 23,565/25,600、入口 8,115/8,192）。
- [x] 提交 `54fb6dbb` 推送 main；GitHub Actions `deploy-docker.yml` run `50285846209` 成功；香港源站自动更新完成。生产冒烟：首页 `renderer=webgpu` / `quality=high` / `antialias=msaa` / `engine=gelatin` / 18 条目 / 海岸入口与覆盖层（iframe 加载 Beach walk 60fps、1,103,786 tris）正常、关闭恢复 `interactive=true`；`/coast/` 200 且含返回链接；`?view=3d` 深链正常；0 console/page errors。
- [x] 修复“线上仍是原版”的缓存根因：Service Worker v9 把 `/` 头版按 stale-while-revalidate 缓存，旧 HTML 缺「海岸」按钮/新 HUD；升级 `gaubee-sw-v10` 并将 `/` 移出 SSG 缓存与预缓存（直连网络），旧缓存随激活清理，`/pages/**` 离线加速保持不变；SW 单测 7/7。
- [x] 构建并复验 SW/SSG E2E（SW 单测 7/7、离线 `/pages` 用例通过），提交 `304bcf4d` 并推送；生产 `/sw.js` 已更新为 `gaubee-sw-v10`。

## 首页默认海岸主体验（2026-12-19，Owner：一步到位用上库）

- [x] 首页 `/` 默认直接呈现 Gelatin Ultra Water 海岸世界（15 场景全屏，Beach walk 60fps），`data-room-state="coast"`、顶部栏醒目「进入海景书房」；不再把库藏在书房按钮后。
- [x] 「进入海景书房」关闭海岸、push `?view=3d`、按需加载 Gelatin 原生书房并进书架；书房内「海岸」可切回，关闭恢复；`?view=3d` 深链/文章 2D 入口跳过默认海岸。
- [x] 无 WebGPU/adapter 拒绝仍直退 2D（无海岸 iframe、无房间引擎）；catalog 404 进入书房失败回落静态首页；`coast-overlay.ts` 动态 chunk 守住入口预算。
- [x] 验证：空间 E2E 39 passed/8 skipped（含首页默认海岸→进入书房）；SSG 76/76；空间/阅读/SW 单测 147/147；原生 Chrome 定向 4/4；预算 HTML 49,232/51,200、CSS gzip 23,565/25,600、空间入口 7,975/8,192、递归 887,335/1,048,576。
- [x] 提交 `7442f326` 推送 main；CI run `50368741280` 成功；生产已更新。冒烟：`/` 2.5s 打开海岸 overlay（`data-room-state=coast`、Beach walk 60fps、1.10M tris、0 errors）；点「进入海景书房」跳 `/?view=3d` 并进入 Gelatin 书房（`renderer=webgpu`/`items=18`/`interactive=true`、0 errors）；SW v10 已上线（旧窗口刷新一次即可拿到新的海岸首页）。

## 书房 WebGPU 单一 3D、杂志构图与 gaubee OS 电脑（2026-12-17）

- [x] 杂志滚动相机：列顶/初始视口保留 24% 上方外景并聚焦列上半部，列底停在 HUD 上方（底沿 26% 外景安全区），继续滚动超过阈值才平滑切到下一列顶部并重置；反向滚动对称；隐藏杂志上沿深色封套带；E2E 断言负 scroll 顶部外景与列切换。
- [x] WebGPU-only 渲染路径：Three.js `WebGPURenderer` 替换 `WebGLRenderer`（`PMREMGenerator`、VSM 静态阴影、原生 MSAA、`backend.device.lost` 监听）；启动前探测 `navigator.gpu.requestAdapter`，初始化后校验 `isWebGPUBackend`，失败直接回落 2D 并隐藏 3D 入口，不运行 WebGL；诊断 `data-room-renderer=webgpu` / `quality=high` / `antialias=msaa`。
- [x] 3D 笔记本仿真：`raycastLaptop` 命中屏幕/键盘/底座/机身，`data-room-laptop-hit` 投影诊断；点击进入电脑专注视角并显示 `800×500` 投影 OS（matrix3d 对齐屏幕）；点击不穿透地板寻路/取书；离桌恢复原视角。
- [x] gaubee OS：顶部菜单栏/时钟、桌面图标、底部 Dock；写作应用（草稿 localStorage 持久化、字数、Markdown 预览/复制/导出 `.md`、新建/切换/删除）、藏书检索（`/api/search` + 目录降级，可直接读书）、浏览器（新标签打开 x.gaubee.com）；OS 字号放大后视觉复核可读。
- [x] x.gaubee.com 调研：Rust + NSH wasm 仿 OS Web 桌面；登录跳转 `https://auth.gaubee.com/auth/github?origin=https://x.gaubee.com` → GitHub OAuth（scope `repo user read:org`）→ 回调 `auth.gaubee.com/auth/github/callback`，token 存 `gaubee_x_token`；iframe 内 NSH 读取 localStorage 被拒，改为新标签外链并说明授权链路；实际 GitHub 账号授权需用户浏览器会话完成。
- [x] 写实模型：Mint CC0 `mint_albatross`（38 只实例化飞群）、`mint_seagull`（2 只露台停栖）、`mint_wind_chimes`（檐下风铃视觉，保留 7 管物理碰撞 sim 与合成音）；程序化 fallback 保留；来源与 CC0 记入 `static/reader3d/README.md`。沙发来源确认：Poly Haven CC0 `mid_century_lounge_chair`（阅读躺椅/沙发）与 `modern_arm_chair_01`（书桌扶手椅）；GitHub 1904 starred 收藏中未发现更合适的鸟/风铃 GLB 仓库。
- [x] 验证：`pnpm check` 0 errors；空间/阅读相关单测 140/140；空间 E2E 37 passed / 8 opt-in skipped；SSG E2E 76/76；Rust 113/113；原生 Chrome 硬件定向 3/3（杂志/双向翻页/笔记本 OS）；预算 HTML 48,168/51,200 B、CSS gzip 23,538/25,600 B、空间入口 7,512/8,192 B、递归 365,735/524,288 B；M6 WebGPU 1440×900 三轮 60.00–60.33 fps、0 console/page errors；视觉收据 `/tmp/room-check/models-default2.png`、`chime-crop.png`、`os-desktop-el.png`、`os-writer-el.png`、`os-browser-el.png`。
- [x] 提交 `b2e9054f`、推送 main；GitHub Actions `deploy-docker.yml` run `49887262977` 成功推送 GHCR + Docker Hub（digest `sha256:8f3117a8a797c55a7959be96e370d5598be8f4c133076996588075bf54a3360b`）；1Panel 通知触发拉取，19:59 UTC 香港源站上线新 `spatial-room.js` 与 Mint 模型（均 200）。
- [x] 官网冒烟（Playwright WebGPU）：首页 `renderer=webgpu` / `quality=high` / `antialias=msaa` / 38 鸟 / laptop 可点 / 0 console/page errors；`/pages/article/articles/0061.5g6g-apps?view=3d` 直接进入年卷阅读（phase=reading）并可分享 `https://gaubee.com/pages/article/articles/0061.5g6g-apps?view=3d`；截图 `/tmp/room-check/prod-home.png`、`prod-article-3d.png`。

## 海景书房体验打磨、生灵氛围与 3D 深链（2026-12-17）

- [x] 翻页交互重做：inline-start（左半）上一页 / inline-end（右半）下一页；横屏左右页对应、竖屏当前页 50/50、画布空白区按可见书页中心；选区/链接/拖动不误翻。
- [x] 纸叶数学与反向动画：脊线原点按弧长积分生成保弧长连续曲面（不拉伸、端点平直），非对称起翻回落节奏；前进 `0→-π`、后退 `-π→0` 双向纸叶动画，正反面/背景页物理映射无缝提交。
- [x] 书页开本密度：桌面 20/27（投影约 15.6 CSS px，约 30 行 × 30 字，约 900–1000 字/页）、平板 23/31、手机 36/46（390×844 实测 17.66 CSS px ≥17）；收紧页边距/页眉页脚/段距，消除大字报观感。
- [x] events 4 开杂志：1440×2000 版心、3 列流式排版；杂志单页模式（隐藏书籍封面/右页/书叶、深色封套）；滚轮/触摸纵向拖动驱动相机沿列移动，列底继续滚动平滑移到下一列顶部（3 列后下一张第 1 列顶），反向同理；`data-room-book-format=magazine`、`data-room-magazine-column/scroll`。
- [x] 文章年卷：articles 改为一年一本（`/articles/year/YYYY` SSG + catalog `annuals` + 3D 书架年卷 + sitemap），events 保持月刊一月一本；文章 canonical 深链解析到年卷章节，原文章 2D 页面与 canonical 保留。
- [x] 鸟与鸟岛：+Z 海面程序化玄武岩双子鸟岛/远礁（高度场、程序岩纹、植被/鸟粪/沙滩、浪花、灌木实例）与 38 只 InstancedMesh 海鸟（绕岛、近景、屋顶停栖，确定性轨道/侧倾/扑翼/滑翔）。
- [x] 渔业休闲：露台双竿架、两根鱼竿、渔具箱、水桶、抄网（按材质合并 draw call）；钓鱼状态机 idle/casting/waiting/bite/reeling/caught/escaped、活动鱼竿/鱼线/浮漂/涟漪/渔获跃出；后台独立推进、阅读条内抛竿/提竿/收竿，支持一边钓鱼一边看书；`data-room-fishing*`。
- [x] 风铃物理与声音：檐下 7 管黄铜风铃；2D 摆动/阵风/阻尼/撞锤-管体冲量与冷却物理；Web Audio 非谐波金属棒合成音（五声调音、速度响度、声像、限幅、手势解锁、声音开关、轻摇/点击冲量），无外部音频文件；`data-room-chime-audio/hits`。
- [x] 2D↔3D 深链与分享：文章/月刊/年卷 2D 页新增「在 3D 海景书房中阅读」；`?view=3d`（兼容 `3D`）动态进入 3D overlay 并自动打开对应年卷章节/月刊，支持 `page` 定位与浏览器前进后退；普通文章首屏不加载 3D 引擎，且不引入静态共享 chunk；3D 分享（Web Share / 剪贴板回退）始终输出含 `view=3d` 的规范路由。
- [x] 验证：类型检查 0 errors（3 既有 warning）；空间/阅读相关单测全绿（新增 `page-leaf` 9、`room-link` 4、`fishing` 4、`wind-chime-physics` 4、`wind-chime-audio` 2、`yearly-articles` 2 等）；Rust 113/113；SSG E2E 76/76；原生 Chrome 硬件定向 4/4（原生 HTML 活页/4 开杂志/双向翻页/深链分享）；生产构建预算通过（HTML 48,211/51,200 B、CSS gzip 23,538/25,600 B、空间入口 7,416/8,192 B、递归 260,515/524,288 B）；视觉收据 `tests/jules-scratch/spatial-room/three-hawaii-final-2026-12-17`。
- [x] 最终完整空间 E2E 34 passed / 8 opt-in skipped（6.3m）；硬件 M6 Metal 1440×900 DPR1.75 复测 60.2 fps、38 鸟 / 3 岛、`antialias=msaa`、0 page errors。
- [x] 提交、推送分支、rebase origin/main、快进推送 main（`201bc311`）；GitHub Actions `deploy-docker.yml` run `49854794242` 成功推送 GHCR + Docker Hub，香港源站 watchtower 自动更新完成。
- [x] 线上冒烟：首页新静态资源 200；`/articles/year/2026` 200；`/pages/article/articles/0061.5g6g-apps?view=3d` 生产 3D 打开 `/articles/year/2025`（137 页、38 鸟/3 岛、`msaa`、0 page errors）；分享路由 `https://gaubee.com/pages/article/articles/0061.5g6g-apps?view=3d`；`/events/month/2026-12` 与 `/reader/catalog.json`（含 annuals）200。

## 海景空间书房（2026-12-16 Three.js 全面重做）

- [x] 废弃全部旧 PixiJS 程序化场景（岛屿、棕榈、海面、房间盒体、旧材质与 HTML-in-canvas 绑定）及 pixi/@pixi3d 依赖；改用 Three.js WebGL2 重写空间引擎。
- [x] 真实 CC0 资产：Poly Haven glTF 家具/植物（休闲椅、办公椅、书架、柜、边桌、盆栽、蕨）与 PBR 木露台/柚木/麻编毯；主家具与植物升级为 2K AVIF，其余贴图与 4K Hawaii 全景观测天空统一 AVIF，首次带宽显著下降。
- [x] 半开放夏威夷房间：米色灰泥墙体（轻量程序化颜色/粗糙度微纹理）、柚木框与百叶顶棚围合书房，整面开向海景；书架、电脑桌与笔记本移入室内，阅读躺椅面向海面，露台仍有热带盆栽。
- [x] 书册物理尺寸与木纹：阅读页改为 0.21×0.286 m（摊开约 A4），书架实体书高 0.24–0.31 m、厚 0.022–0.045 m；书架与书本占位/碰撞改用统一尺度，补齐伴书。木梁、椽、百叶、立柱采用按物理米制的盒子投影 UV，并让纹理 U（木纹方向）对齐构件最长轴，修复百叶/梁木纹拉伸横切。
- [x] 自制铝合金笔记本（MacBook 风格，无 Apple 标识），带键盘/触控板贴图、海景壁纸与站点圆形 LOGO；开盖滑屏、电脑搜索与 HUD 投影继续可用。
- [x] 光照与性能（M6 反馈修正）：4K AVIF 天空 + 1K HDRI PMREM IBL/PBR 反射、太阳 VSM 柔和阴影（`shadowMap.autoUpdate=false` 静态按需更新）、家具接触阴影、暖色反弹补光；移除高开销的 GTAO、平面镜反射 Water 与 EffectComposer（此前同时拖低帧率并使默认帧缓冲原生 MSAA 失效），海面改为单通道 PBR 动画法线 + PMREM 反射；原生 MSAA `antialias: true` 已通过 `getContextAttributes()` 与 `data-room-antialias` 实测，硬件 Retina DPR 起始 1.75 并按帧时间自适应，软件 WebGL 保持轻量直出与预算。
- [x] HTML-in-Canvas 可交互书页：Chrome 157+ 主路径 `content="drawable"` + `drawable` + `requestPaint()`/`paint` + `ctx.drawElementImage()`（1.5× 画布）直接把 live HTML/CSS 书页画进 canvas 并作为 Three `CanvasTexture`；页面覆盖层按 3D 书页四角投影单应矩阵（CSS matrix3d）对齐，支持点击书内链接（站内当前页跳转/站外新窗口）、鼠标拖选文本、移动端长按选择；实测 `data-room-page-backend=native-html-canvas`、`data-room-page-interaction=native-html-canvas`。无原生 API 时回退投影 DOM 覆盖层（`dom-fallback`）保持交互，纹理才走 SVG `foreignObject` 光栅化/Canvas2D；隐藏时 `inert`+`aria-hidden` 并清除隐藏选区，销毁/回退/上下文丢失移除层与注入样式。不伪称原生。
- [x] 书页排版三档字号：桌面 body 24/38（投影约 18.75 px）、平板 28/42（约 19.75 px）、手机 36/52（17.62 px ≥17）；修正 `<p>` 内嵌套块级元素导致的重排（行改为 `span.line display:block`），scoped CSS，英文单词不在中间硬切；桌面版式收密、页眉页脚比例重调。
- [x] 翻页与镜头：纸叶改 24 段弯曲 + 离面深度压缩并在纹理就绪后开始翻开；桌面点击左右页（非链接、非拖选）或 HUD 按钮翻页，竖屏按焦点页点击区左右分区前后翻/切焦点；翻页、焦点切换、缩放、看海、专注均使用平滑 `cameraTransition`，打开书不再瞬跳；章节标题搜索修正空页/短行反向包含误命中。
- [x] 2D/3D 切换与 FPS 单模式：退出空间或 WebGL2 失败后显示固定「进入/重试进入 3D 海景书房」按钮，点击可重新进入；加载期间全屏遮罩。移除沉浸模式/模式切换（HUD 不再有沉浸/自由按钮，V 不再切换），只保留 FPS 自由视角：拖动环视、双击画面或「FPS 视角」请求 Pointer Lock、WASD + Shift 加速、左键取书、Esc 释放；Pointer Lock 不可用时显示明确回退提示并保留拖拽/WASD。
- [x] 自由视角点击地板 A* 自动寻路：点击/轻触地板或 Pointer Lock 准星点击地板 → 射线与地面求交（家具遮挡/越界忽略）→ 2D 栅格 A*（家具按相机半径外扩、8 邻域 octile、禁穿角、占位目标取最近可走点）→ 通视贪心平滑 → 自动沿路径平滑转向行走并显示目标地面标记；WASD/拖动/鼠标环视/滚轮/Esc/取书/电脑/暂停立即取消；手动移动碰撞盒也拉伸至头顶避免穿过桌椅；新增 7 项寻路单测与 E2E 点击移动/取消用例。
- [x] 文章独立成书，事件按 UTC 月编全量月刊；轻量目录派生，`/events/month/YYYY-MM` 为单 `.read-body` 静态正文；书架 12 篇文章 + 6 期月刊实体化，HUD/电脑搜索/章节定位/触控翻页链路保留。
- [x] 视口与主题：默认桌面 FOV 60、手机竖屏字号投影 ≥17 CSS px（390×844 实测 17.62 px）；阅读相机按真实页角与安全区拟合；WebGL2 预检与静态回退、主题/传感器/暂停/销毁生命周期保留。
- [x] 验证：类型检查 0 errors、3 个既有 Svelte warning；空间单测 114/114；静态服务器 Rust 113/113；生产构建通过预算门禁；最终生产预览空间 E2E 30/30（8 项 opt-in 视觉收据另跑）；原生 Chrome 159 硬件路径定向 E2E 4/4 通过（FPS 单模式/Pointer Lock 回退、地板 A* 自动寻路、WASD 取消寻路、原生 HTML 活页链接/选区/指针与 HUD 翻页）；Chrome 159 四视口明暗视觉收据 8/8（目录 `tests/jules-scratch/spatial-room/three-hawaii-final-2026-12-16-v4`）；硬件 M6 Metal 探针 1440×900 DPR1.75 约 60.2 fps、`antialias: msaa`。
- [x] 生产构建与预算：首页 HTML 47,035/51,200 B；单 CSS gzip 23,538/25,600 B；空间入口 gzip 4,656/8,192 B；空间递归依赖 gzip 238,585/524,288 B。3D 静态资产全部 AVIF（主家具/植物 2K）+ glTF 共约 11.6 MB。
- [x] ~~WebGPU 当前未启用（当时为 Three.js WebGL2）~~ —— 2026-12-18 已全量迁移 `@gelatin/engine` 原生 WebGPU（`data-room-renderer=webgpu`、`strictBackend:true`，无 WebGL 回退）；Pointer Lock 与姿态传感器交互已由空间 E2E 覆盖。
- [x] 留在隔离 worktree；未提交、未推送、未合并、未部署。最终预览在专用端口 HTTP 200：[http://127.0.0.1:43217/](http://127.0.0.1:43217/)。
- [x] 房间按有限范围实体化 12 篇文章 + 6 期月刊（目录可见范围）；全量目录 63 篇文章 + 117 期月刊 / 1484 篇章仅存在于静态 2D / 电脑检索，不常驻房间（保持该口径）。

## 事件优先沉浸阅读（2026-12-14）

- [x] 首页改为最近事件日期流，事件与文章分别进入 `/events`、`/articles` 静态索引；来源过滤和分页无 JS 可用，旧 canonical 与 `/pages` 路径兼容。
- [x] 轻页头、暖白／暖黑阅读色板、统一排版与留白；以宋体标题、栏宽、细规则线和日期眉标恢复报纸的编辑层级，移除厚框/假版次/首字下沉，保留目录、阅读进度、图片和代码增强。
- [x] 原生跨文档 VT、组件反馈、滚动条与移动 44px 热区；尊重减少动态效果，已复现冻结问题的 Chromium 149 及更旧版本保守降级导航 VT。
- [x] 事件同源前后期、稳定排序和 UTC 日历日；摘要剔除引用原文及结构文字、受控解码实体；X 原／译切换支持键盘。
- [x] 独立审查后修复返回锚点误退、对比度、首页侧栏嵌套滚动、摘要重复和日期时区问题。
- [x] `pnpm -w run check`：0 error、3 个既有 warning；完整 `pnpm build` 与最终增量构建成功。
- [x] 全量单测执行：779 条中 775 通过、4 失败；4 个断言失败与 `vfs.test.ts` 的 `window is not defined` 已在干净 `78793b41` 工作树原样重现，非本次引入；另一次 browser session timeout 单独记录为运行异常，不计作测试通过。
- [x] 追加返工：宋体标题与报纸编辑层级、统一链接状态、规范 SVG、首绘无 LOGO、年/月归档目录、双向共享标题 VT、有界意图预取与 ProgressiveBlur。Chrome 159 已实测双向共享伪元素、稳定页头和真实预取请求去重。
- [x] 新增聚焦验证：138 条单测通过；阅读页 CSS 预算回归后已恢复首页 1 条、全部详情最多 2 条 `_app` 样式。上一冻结产物 94/94 E2E 通过。
- [x] 最终默认动效 E2E：95/95 通过，归档最后短月与所属年份位置高亮正确；Chrome 159 实测双向共享标题 ready/finished、header 零动画与结束后命名清理，预取真实请求与去重通过。
- [x] 桌面明暗首页、事件详情、归档年/月目录、真实月锚点击与返回路径已走查；手机长文首屏、长段、行内代码、宽表和无页面级横溢已走查。
- [x] 移动滚动合成差异已对照：Playwright Chromium 149 与 Chrome 159 在同一篇长文、同 viewport/scrollY 的 4 张图中均显示正文；纯黑像素 0%、最大连续背景横带 56px，正文无媒体遮挡或页面横溢。内置浏览器曾有一张空白合成帧，跨引擎未复现，归为 IAB 截图/滚动工具异常，不是可复现页面问题。移动页面本身仍按截图明确标注视觉满意度，而非只靠 DOM 通过。
- [x] `5f24f9fe` 已从 `feat/immersive-reader-release` 部署到生产供验收（[发布记录](https://github.com/Gaubee/gaubee.com/actions/runs/49205660444)）；线上已验证首页、事件索引、文章索引和归档。
- [x] 已合并上线（`201bc311` 起进入 `main` 并部署；2026-12-19 后融合为单一 WebGPU 书房+海岸）。

## 历史阶段：Astro 静态博客时期（已完成，代码保留在 git 历史）

旧版本基于 Astro 5 + React，在 `388208c` 处归档。

## 第一阶段：Svelte 编辑器（普通模式，已完成）

将站点从静态博客升级为 Svelte 实时协同编辑器（普通模式）。8 个阶段全部完成。

## 第二阶段改造：SSG 阅读站 + 异步 VFS + Bug 修复（已完成）

### ✅ 批次 1：异步虚拟文件系统（VFS）核心

- `src/lib/vfs/vfs.ts`：扁平 IndexedDB + Unix API（readFile/writeFile/unlink/readdir/stat/fetch/commit）
- 三层读取优先级（本地修改 > 远程缓存 > 在线拉取），统一旧的 stagedChanges + contentCache
- Trees API 增量同步（sha 比对），并发池限速
- 修复 commit 删除分支（tree 省略 path）
- 19 个单元测试

### ✅ 批次 2：视图层迁移至 VFS

- EditorView/FilesView/ChangesView/SearchView/MetadataEditor/GitView 全部改用 vfsStore
- 修复：暂存读取（Bug #1）、竞态（#3）、新建文章（#5）、索引刷新（#7）、YAML 丢字段（#8）

### ✅ 批次 3：Worker 匿名回退 + 安全加固

- `/api/proxy/*` GET 无 token 匿名请求 GitHub（公开仓库可读）
- 写操作必须 token；路径限定 `repos/gaubee/gaubee.com/`（防 SSRF）
- CORS 生产严格白名单（dev 才允许 localhost）

### ✅ 批次 4：根 layout 中性化 + URL 分离

- 根 layout 简化为中性壳（不 import NavController）
- SPA 骨架下沉到 `[...path]/+layout.svelte`（ssr=false）
- 为 SSG 路由铺路

### ✅ 批次 5：SSG 阅读站（`/pages/*`）

- 构建时从本地 `src/content` 预渲染静态 HTML
- 文章详情、归档、标签、首页 feed、raw markdown 端点
- SEO 完整（title/description/og/canonical），no-JS 友好，AI 友好
- SPA ↔ SSG 互链（在编辑器打开 / 公开预览）

### ✅ 批次 6：验证 + 文档

- agent-browser 走查：SPA 编辑器 + SSG 阅读站 + 互链全正常
- 18 个 E2E 测试（10 桌面 SPA + 2 移动 + 6 SSG 含 2 个 no-JS）
- 73 个单元测试（nav + frontmatter + VFS）

### ✅ 批次 7：纯前端 bash 工具 + Bug 修复 + 体验打磨 + SW

#### Bug 修复

- `--radius: 0rem → 0.5rem`（shadcn luma style 正确值，圆角全部失效已修复）
- SSG 代码块 Shiki 高亮失效：根因是 `render.ts` 的 renderer 只实例化未 `marked.use`
  注册，修正后 44 篇含代码块文章全部正确高亮（Kotlin/Mermaid 走 plain fallback）
- `MarkdownViewer`/`render.ts` 图片 renderer 补 HTML 转义（防 XSS 属性逃逸）
- 清理 `frontmatter.ts` 死代码 `FRONTMATTER_RE`（用了 JS 不支持的 `\A`）

#### 体验打磨（UI 规范 + a11y）

- Feed/Tags 卡片补 `role=button` + `tabindex` + Enter/Space keydown（键盘可达）
- Editor/Pop Dialog 补 `Dialog.Description`（消除 aria 警告）
- 全局 `:focus-visible` 焦点环（自定义可点击元素兜底）
- 注：CodeMirror 暗色联动经实测**早已通过 CSS 变量自动跟随**，无需 Compartment，划掉此项

#### 纯前端 bash 工具（基于 VFS，接入 bottom 区）

- `src/lib/terminal/shell.ts`：命令内核 + tokenizer（空格/单双引号/转义）
- 15 个命令：ls/cat/echo/rm/touch/write/stat/find/pwd/cd/clear/help + git status/commit/pull
  （git 复用 `vfs.commit`/`dirtyFiles`，一行完成提交闭环）
- 设计：git 子命令不进通用 registry（避免 Tab 补全污染），由 runLine 的 git 分发器路由
- `src/lib/terminal/TerminalController.ts`：xterm readline 循环
  （光标移动、历史 ↑↓、Tab 补全、Ctrl+A/E/U/K/W/L/C）
- `src/lib/views/TerminalView.svelte`：bottom 区视图 + Svelte 移动端输入条
  （文本框 + Tab/^C/Clr/↵ 快捷键，弥补触屏 xterm 输入体验）
- 路由：替换占位的 `/preview-server` 为 `/terminal`（TabId/ALL_TABS/nav-items/placeholders）
- 删除未实现的 `PreviewServerView.svelte`（5 行占位）
- `/_test/terminal` 独立全屏测试页（Playwright 验证用）
- 50 个单元测试覆盖 tokenize/resolvePath/各命令/git/补全

#### Service Worker（仅加速 SSG 阅读站，无 PWA manifest）

- `static/sw.js`：stale-while-revalidate，仅缓存 `/pages/*`（跳过 raw）
  预缓存 `/pages` + `/pages/archive`，保证首次离线可用
- `src/lib/sw/register.ts`：仅 production + browser 注册（dev 不注册避免破坏 HMR）
- 支持 `VITE_DISABLE_SW=true` 应急禁用
- E2E 离线测试：`context.setOffline(true)` 后 `/pages` 仍返回 200

#### 验证

- 类型检查 0 错误，单元测试 130 个（+50 bash），E2E 19 个（+1 SW 离线）
- Playwright 截图验证：终端命令执行、暗色主题、圆角恢复、SSG 高亮全部正常

### ✅ 批次 8：响应式布局严重 bug 修复 + 终端布局修复 + E2E 补全

#### agent-browser 走查发现的严重预存 bug（生产桌面布局完全损坏）

- **根因 1（容器查询自循环）**：`.app-layout` 既是容器（`container-type: inline-size`），
  又是 `@container app (min-width: 768px)` 规则改变自身 `flex-direction` 的目标。
  浏览器为避免循环依赖，**忽略了对容器自身尺寸相关属性的声明**（实测 `!important`
  也无效）。结果桌面视口下 `.app-layout` 始终是 `flex-direction: column`（移动布局）。
- **根因 2（内联样式覆盖容器查询）**：`MobileHeader`/`MobileTabBar`/`StatusBar`
  三个组件有 `style="display: flex"` 内联样式，优先级高于容器查询的 `display: none`，
  导致桌面视口下移动端组件（汉堡菜单、底部 tab bar）与桌面侧栏**同时显示**。
- **影响**：生产环境桌面端 sidebar + mobile-header 重叠、app-body 被挤压到视口底部
  1/3、终端展开后 xterm 溢出覆盖 StatusBar（暗色按钮无法点击）。

#### 修复

- `app.css`：`.app-layout` 的 `flex-direction: row` 改用 `@media (min-width: 768px)`
  （视口级，不依赖容器查询自循环）；`display` 切换仍用 `@container`（组件级）。
- `MobileHeader.svelte`/`MobileTabBar.svelte`/`StatusBar.svelte`：移除 `style="display: flex"`
  内联样式，完全交给 `app.css` 的容器查询控制。

#### 终端布局修复（批次 7 遗留）

- `BottomAreaRouter.svelte`：bottom-area 加 `shrink-0`（原作为 flex item 默认
  `flex-shrink:1`，被 main 压缩成 1px，导致 xterm 溢出覆盖 StatusBar）。
- `AreaOutlet.svelte`：给 view 注入 `{area, tabId, isActive}` props。
- `TerminalView.svelte`：只在 `area === 'bottom'` 渲染 UI + 挂载 xterm（修复 AreaOutlet
  跨 area 常驻渲染导致 2 个 xterm 实例冲突）；容器加 `min-h-0` 约束 xterm 不溢出。

#### E2E 补全（+14 个测试，共 33 个 E2E）

- `tests/layout.e2e.ts`（4 个）：桌面/移动布局切换断言、组件不重叠、bottom 展开后
  暗色按钮可点击（历史 bug 回归保护）。
- `tests/terminal.e2e.ts`（10 个）：xterm 单实例、命令执行、收起/展开恢复、
  移动端抽屉切终端、输入条交互等。

#### 验证

- 类型检查 0 错误，单元测试 130/130，E2E 33/33
- agent-browser 截图：桌面 row 布局 + 侧栏 + 移动端组件正确隐藏；移动 column 布局正常

## 第四阶段：报纸式内容站 Milestone A（2026-12-08）

> 2026-12-13：PR #12 squash 合并（`5ffa410a`）并部署生产。线上验收：`/` 25,120 B（头版）、`/pages` 50,714 B、文章页/`/app`/字体/`sw.js` 均 200；未知路径仍走 SPA 兜底（B 起缺失静态资产改 404）。

目标：解决「长文被 1469 条短评埋没」与「阅读站样式被 SPA 工具税拖累」。

### ✅ 阅读层（不引入 Tailwind）

- `src/lib/styles/reading.css`（gzip 7.7KB）：米黄纸 `#f7f0dd` / 墨 `#171512` /
  次级墨 `#6d6353` / 强调深红 `#8c1f14`；1220px 纸面、1.5px 外框、4px double 刊头线、
  1px 实黑分隔线；圆角 ≤2px；正文 17px/1.9、首行缩进 2em、中文两端对齐；移动端 16px。
- 暗色「夜间版」：深墨纸 `#14120f` + 米色墨 `#ece2c8`，强调红提亮到 `#d99070`，
  不是简单 invert；跟随系统（app.html 首屏脚本）+ 手动切换（`[data-theme-toggle]`）。
- `src/lib/components/reading/`：Masthead、MastheadFooter、ArticleHeader、ArticleBody、
  ArticleFooter（上一篇/下一篇/相关阅读）、StoryCard、BriefList、Toc（side/inline 双形态）、
  ThemeToggle、shared.ts。

### ✅ CSS 拆分（阅读页不为工具付样式税）

- 根 `src/routes/+layout.svelte` 不再 `import app.css`，只做元信息/启动屏/服务注册。
- `app.css`（Tailwind + shadcn）下放到 `src/routes/[...path]/+layout.svelte`（SPA 工具）。
- 新路由组 `src/routes/(reader)/`：`+layout.svelte` 只加载 `reading.css`，
  `+layout.ts` 维持 `prerender=true / ssr=true / csr=dev`（生产不 hydration）。
- `_test/terminal` 独立页自行引入 `app.css`（它用 Tailwind 类）。

### ✅ 根路径静态头版

- 新增 `src/routes/(reader)/+page.server.ts` + `+page.svelte`：`prerender/ssr=true, csr=false`。
- 复用 `loadSeoPosts()`（与 /pages、RSS、sitemap 同源）：头条长文、二三条卡片、
  最新短评简报（12 条）、侧栏（近期文章 10 / 标签 18 / 归档 12 个月）。
- 头版自 canonical（`https://gaubee.com/`）；`/pages` 保留「全部内容」时间流，
  文章 URL `/pages/article/<collection>/<stem>` canonical 不变。

### ✅ 阅读页改造

- `/pages`（FeedPage）→ 报纸列表版式（日期左栏 + 标题 + 摘要 + 标签），分页 URL 不变。
- 文章页：ArticleHeader + `.article-cols` 两栏（正文 + 右侧 sticky TOC），
  窄屏 TOC 折叠为 `<details>`；上一篇/下一篇/相关阅读（共享标签排序，构建期算好）。
- 归档 / 标签索引 / 单标签 / 关于页改用报纸类名，每页一个视觉隐藏 h1。
- 表格与宽代码块包 `.read-scroll` 横向滚动容器；正文内 h1 统一降为 h2（页面唯一 h1）。

### ✅ 内容修复

- `createExcerpt`：去表格行/分隔行、去 X 归档的 `x-arch-orig` 原文段与元信息头、
  去「译 / 原」重复段、去残留链接片段与管道符、去首尾标点。
- `renderMarkdown`：表格包 `.read-scroll`、代码块包 `.read-scroll`、
  图片输出 `figure` + `figcaption`（title 作说明）+ `width/height` 占位（1200×675，`height:auto`）
  - `loading=lazy` / `decoding=async`；`h1→h2` 后处理保留 GFM heading id（TOC 依赖）。

### ✅ 字体（自托管 MiSans 子集）

- `scripts/build-fonts.py`：从官方 `MiSans_Global_ALL.zip` 取 `MiSans VF.ttf`，
  用 pyftsubset 生成静态 Regular(330)/Bold(630) 子集，按全站真实用字（2815 汉字）分三片：
  latin 23.2KB + han-common 57.7KB（首屏 81KB）+ han-extra 313KB；
  Bold 仅收标题层用字（额外片 36KB）。`unicode-range` 由各片真实 cmap 导出、互斥。
- `src/lib/styles/fonts.generated.css` 由脚本生成；`reading.css` `@import` 它。
- `font-display: swap` + 根 layout 预加载首两片；页脚署名「字体：MiSans」。
- 生成器默认从 `/tmp` 取源字体：**不入库全量字体**，CI/新机器需按脚本提示重新下载。

### ✅ 工具迁出第一步

- 公共阅读导航移除「编辑器」；页脚不再有「在编辑器打开」（文章页保留直达链接）。
- 根 `/` 不再渲染 DesktopView：SPA 桌面移到 `/app` 兼容入口；
  `AreaOutlet` 的 `/` 特判改为 `/app`，`DesktopSidebar` / `SystemStatusBar` 的
  桌面入口与最小化、`TagsView.back`、`NotFoundView` 的「回到桌面」全部指向 `/app`。
- `app.html` 启动屏退场条件扩到 `/`；`sw.js` v7：`/` 归入阅读路由（SSG 缓存）。

### ✅ SPA fallback 改名（关键，不可回退）

- `adapter-static` 的 `fallback` 从 `index.html` 改为 **`app.html`**：
  根 `/` 现在是预渲染的静态头版（产物 `build/index.html`）。旧 fallback 会在
  构建末尾用 SPA 壳覆盖同名预渲染产物，线上根路径变成空壳（实测被覆盖成 7613B）。
- 全链路同步：`vite.config.ts`、`static-server/src/main.rs` 阶段三兜底、
  `deploy/nginx.conf` 的 `try_files` 末项、`agents.md` 的 fallback 说明。

### ✅ 320px 折行修复

- 期号条（`.mast-strip`）：item 内部 `white-space: nowrap`，整条可换行 +
  收紧字距/内边距，避免「全部内/容」被压断。
- 头版 kicker（`.front-kicker`）：窄屏改竖排两行、日期禁折行，
  避免 `2026-12-06` 被 flex 压成三行。

### ✅ 独立复核修复（P1 × 4 + P2）

- **P1-1 reader island grammars**：microlighter 运行时 `import("./grammars/<lang>.js")`
  是相对动态导入，产物路径 `/reader/grammars/<lang>.js`。构建脚本原先没产出该目录，
  请求落到 SPA fallback 的 HTML（MIME text/html）→ 模块被拒、高亮静默失效。
  `scripts/build-reader-island.ts` 现在在 Vite 构建后拷贝 microlighter 的
  40 个 grammar（66.5 KiB）到 `static/reader/grammars/`，缺失即构建失败。
- **P1-1b `::highlight()` 着色**：Range 算对了但仓库里**没有任何 `::highlight()` 规则**，
  颜色不可见（等于高亮失效）。`x-archive.css` 补齐 token 着色规则；第二轮复核后
  扩展到 **26 个 highlight 名 / 37 条选择器**（对齐 microlighter 官方 github 主题），
  并改为显式亮/暗两套变量（站点 `.dark` 覆盖），不再依赖 OS `color-scheme`。
- **P1-2 SPA 退出应用**：`QUIT_APP` / `CLOSE_TAB` / 初始态 / 深链接推断 / `MOVE_TAB`
  曾把 `mainLocation` 回 `/`，而 `AreaOutlet` 只认 `/app` → 「退出应用后 URL 变 `/`
  并 404」。新增 `DESKTOP_PATH = "/app"` 常量并在上述全部路径统一使用，
  `AreaOutlet` / `DesktopSidebar` / `SystemStatusBar` / `TagsView` / `NotFoundView`
  同步改为引用常量（不再有 `/app` 字面量散落）。
- **P1-3 `.html` 直链入口卡启动屏**：`/index.html`、`/pages.html`、`archive.html`
  的 pathname 不匹配 `/pages` 前缀，启动屏永久覆盖。`app.html` 与 `static/reading.js`
  都改为「DOM 里存在 `.paper-root` 即阅读站」，对任意入口形态成立。
- **P1-4 阅读页 UA reset**：`reading.css` 补 `html, body { margin:0; padding:0 }`
  - `body { background: var(--paper-bg) }` + 全局 `box-sizing: border-box`
    （只在阅读路由加载，不影响 SPA）。
- **P2 字体 preload / theme-color 下沉**：从根 layout 移到 `(reader)/+layout.svelte`，
  SPA 工具不再请求 MiSans。
- **P2 Masthead active**：原先从未传入，`aria-current="page"` 永远落在「头版」。
  改为布局按路由推导（含 `.html` 入口归一），归档/标签/关于/文章页各自正确高亮。
- **P2 TOC h1 兜底**：正文 h1 已降级为 h2，目录却只收 level 2–3，
  导致「整篇只有 `#` 标题」的文章（0002）目录为空。`extractMarkdownHeadings`
  现在把源 h1 归一为 level 2 收进来，h4+ 仍排除。
- **P2 代码块字体**：`MiSans Read` 曾排在 `ui-monospace` 之前，代码列对齐随回退字体
  漂移。等宽族提到首位，MiSans 只做最后兜底。
- **P2 figure 非法嵌套**：marked 把图片放进段落，产出 `<p><figure>…</figure></p>`
  （HTML 规范不允许）。`renderMarkdown` 新增后处理：整段只有图 → 拆掉 p；
  行内混排 → 拆成「文字段 + figure + 文字段」。
- **P2 sitemap / llms / schema / SW**：sitemap 与 llms.txt 收录 `/`；
  WebSite 节点 `@id` 由 `/pages#website` 改为 `/#website`、`url` 改为 `/`
  （与头版 canonical 一致，about 页的 `isPartOf` 同步）；SW 预缓存补 `/`。
- **P2 excerpt 括号与空摘要**：不再删除所有人写括号，只删 URL/mailto/path 形态；
  清理后为空时返回可读兜底句（不返回空串）。

### ✅ 视觉复核修复（1 P0 + 5 P1 + 3 P2）

- **P0 摘要硬截断无省略号**：`createExcerpt` 的 `slice(0,max)` 不补省略号，且
  `load-content.ts` 与文章页 `+page.server.ts` 又各做一次 `.slice(0,160)` —— 导语停在
  「…更具适应性的人工」。现统一：`createExcerpt` 内新增 `truncate()`，只在**真的截断**时
  补「…」，优先在标点/空格处断开；调用方一律传 `max=160` 不再二次切片；
  frontmatter `preview` 走同一个 `truncate()`。全站审计 1534 篇：超上限 0、空摘要 0、
  真实截断样本无「。…」/「……」（原文自带的「……」按语义保留）。
- **P1-1 头条导语量度**：`.story-standfirst` 加 `max-width: 46rem`，1440 下实测
  宽 736px / 2 行（原为单行 80 汉字 + 孤行），4px 竖线保留。
- **P1-2 题头与正文左缘错位**：`.article-head` 加
  `max-width: calc(var(--paper-measure) + 15rem + 40px); margin-inline: auto`。
  实测 1440/1024/768/390 四档 `bodyX - h1X = 0`（原 1440 下差 212px）。
- **P1-3 `--paper-ink-faint` 对比度**：亮 `#9c9081`(2.75:1) → `#75695c`（实测 4.70:1）；
  暗 `#776b58`(3.59:1) → `#a3967c`（实测 6.42:1）。层级靠 11–11.5px 字号 + 0.1em 字距维持。
- **P1-4 触控目标**：`.mast-sections a`、`.section-head > a`、`.story-more a` 全部
  `inline-flex + min-height: 44px`（负 margin 抵掉额外高度，不影响版式）。
  实测 390/1440 下五类热区均为 44px。
- **P2-5 行尾孤立「·」**：kicker 分隔点改为每项自带的 `.sep`，`.kicker-item`
  `white-space: nowrap`，实测 390 下 5 项全部 nowrap、无行首「·」。
- **P2-6 刊名字距**：`Gaubee` 单独 `.mast-name-latin`（0.06em / 3.36px），
  「日报」`.mast-name-cjk` 保留 0.3em（16.8px），不再拆成「G a u b e e」。
- **P2-7 暗色卡片层级**：`--paper-bg-deep` `#1b1814`(1.06:1) → `#241f19`，
  并给 `.story-card` 加 inset 高光/暗边（`#fffdf6` 55% + 墨 12%），靠边缘对比建层次。

### 验证

- `pnpm check`（svelte-check）0 错误；3 个 warning 来自未触动的既有文件；
- 新增单元测试：`excerpt.test.ts` 6 条 + `render.test.ts` 6 条，全绿；
- `pnpm build` 通过（EXIT 0）：`build/index.html` 为头版、`build/app.html` 为 SPA 壳；
- `tests/ssg.e2e.ts` 17/17 通过（头版结构、SEO canonical、h1 降级、no-JS、
  不加载 hydration JS / SPA app.css、SW 离线）；
- 截图 `tests/screens/newspaper/`：320/390/768/1024/1440 明暗 + 文章宽屏/移动 + no-JS；
- 体积基线（gzip）：头版 8.2KB、/pages 15.6KB、文章页 23.1KB、
  阅读层 CSS 13.1KB、reading.js 1.9KB、首屏字体 81KB（六片合计 513KB）；
- **遗留**：`tests/core.e2e.ts` / `layout.e2e.ts` / `terminal.e2e.ts` 的部分用例
  在 origin/main 上已陈旧（「说说」早已改名「事件」、`/app/shout` 已改 `/app/event`、
  `.mobile-header`/`.mobile-tabbar`/`.desktop-status` 类名已随组件删除），
  失败与本次改动无关，未在本提交范围内修正。

### ✅ 最终复核收尾（3 项低成本 P2，2026-12-08）

- **P2-1 摘要「.…」叠用（影响 144/1534 篇）**：`truncate` 的句末剥离只认
  `。！？!?`，漏 ASCII 句点，英文正文在 `.` 处截断会输出 `history.…`。
  修复：抽出 `SENTENCE_END = /[。！？!?.]/`，同时用于截断循环与
  `stripTrailingSentenceEnd` 的字符类；补 2 条单测（ASCII 句点、六种句末标点归一）。
  重建后按码点（U+002E + U+2026）扫描 1618 个 HTML：`.…` 由 144 降到 **0**
  （残留 17 处全在 X 归档原文块 `.x-arch-orig` 内，属源内容自带的原推省略号）。
  摘要字段（meta / og / twitter / ld+json / dek）里 `.…` = **0**；仍有 2 处 `。…`
  经逐串比对确认是源文原样（探针串在正文逐字命中），非本算法产生。
- **P2-2 栏目头被 44px 热区抬高**：`.section-head > a` 加 `margin-block: -14px`
  （44 − 16 = 28，上下各抵 14）。实测 `.section-head` 行高 35px（修复前 59px），
  链接热区仍 44px；DOM 命中测试越界 2/7px 处仍命中 `a`，且 1440/768/390/320 四档
  三页（`/`、`/pages`、文章页）可交互元素零重叠。
- **P2-5 320 行尾孤立「·」**：头条 `.story-meta` 的「`·` + tags」包成
  `.meta-with-sep`（`inline-flex + gap:10px + nowrap`），实测 320/390/768/1024/1440
  五档分隔点均与 tags 同行、位于 tags 左侧、间距 10px。
- **顺手**：`ArticleHeader` 的 frontmatter `preview` 导语改走 `truncate(preview,160)`，
  与 `description` 同口径；`shared.ts` 的 `clip()` 委托 `truncate()`（原先自己
  `slice + "…"` 会硬切且可能叠用标点），并合并该文件被拆散的两段文档注释。

### 验证（P2 收尾后重建）

- `svelte-check`：**0 errors, 3 warnings**（warning 全在未触动的 `json-viewer/*`）；
- `excerpt.test.ts` **14/14**；server 全量单测 **631 passed / 2 failed**
  —— 失败仅 `publish-helper.test.ts` 两条（`buildHrefById` 在单测环境路由表未注册
  而回落 `/`），已用 `git stash` 移除本次全部改动后复现，与本次无关；
- `pnpm build` **EXIT 0**；`tests/ssg.e2e.ts` **24/24 passed**；
- 体积（gzip）：`build/index.html` 24.6KB raw、阅读层 CSS 46.0KB raw / **13.0KB gzip**、
  `reading.js` **2.1KB**、首屏字体 preload 81.0KB（latin 23.2 + han-common 57.8）；
- 截图更新：`front-320/390/1440(.dark)`、`front-768/1024-dark`、`article-1440/390-mobile`。

### ✅ 视觉终检修复（2 P1 + 3 P2，2026-12-08）

- **P1-1 代码块配色坏**（两条根因，都在 CSS 层）：
  1. `.shiki, .shiki span { background-color: var(--shiki-*-bg) }` 给**每个 token**
     上了不透明底 —— 亮色下 GitHub 的 `#ffffff` 在米色纸上变成白底片，暗色下整块
     落到 `#0D1117` 冷蓝。改为 token 与 `.shiki` 自身 `background-color: transparent`，
     底色只由 `pre` 容器提供。
  2. `[data-syntax-theme="gaubee"] .read-body pre` 要求属性出现在**后代**链上，
     但属性挂在 `.read-body` **自身**（`ArticleBody.svelte`），该规则从未命中。
     改为 `.read-body[data-syntax-theme="gaubee"] pre`。
     实测四组合（站点明/暗 × OS 明/暗）：token 背景全部 `rgba(0, 0, 0, 0)`；
     pre 背景亮 `rgb(246,248,250)` / 暗 `rgb(18,22,28)`，只随站点 `.dark` 变，
     OS 偏好完全不参与。
- **P1-2 摘要 CJK 标点旁空格**：`**`、`#`、HTML 标签替换成空格后未清理，
  出现「摘要： 本文」「(AiNeuron) 、」「前文 ，后文」（60/63 篇 dek 命中），
  渲染后逗号还会被推到行首。新增 `normalizeCjkSpacing()`：收尾/闭合类
  （`，。！？；：、）】》」』〕〉…`）前不留空白、开启类（`（【《「『〔〈`）后不留空白、
  全角冒号两侧不留空白；只动全角标点，ASCII 与西文词间空格不受影响。
  全站扫描 1618 个 HTML：dek/standfirst 中「空格+收尾标点」**0**、
  「开启标点+空格」**0**；0060 已变成「摘要：本文……(AiNeuron)、」。
- **P2 行尾/行首孤立「·」**：`·` 只有在「`·`+tags 组整组落到新行」时才会成为
  行首字符，换行与否由内容总宽度决定（实测 361px 复发，320/360 的断点治不干净）。
  取舍：`@media (max-width: 960px)` 隐藏 `.meta-sep` 字形（父容器 `gap:10px`
  已提供分隔，tags 串自身也用 `/` 分隔），宽屏（>=961px，实测 1440 下
  `.story-meta` 宽 1342px、tags 组仅 158px，必然同行）保留装饰。
  丢失的是装饰字形不是信息，分类/日期/标签全部保留。
- **P2 小图被正文放大**：`render.ts` 为降 CLS 输出 `width="1200" height="675"` 占位，
  配合 `max-width:100%` 把 333px 图拉到 640px（正文糊、灯箱却 1:1）。
  `.read-body img` 加 `width: auto` 覆盖 width 属性，由自然宽度决定。
  实测 0026：正文 333→335px（+1px 边框），灯箱 333×309，比例一致。
- **P2 `<br>` 拆断裸 URL**：新增 `.replace(/((?:https?|ftp):\/\/|mailto:)\s+/gi, "$1")`，
  全站扫描 `https?:\s+` 在 dek 中 **0**、img src 中 **0**；
  `/pages.html` 的 `https:// groups.google.com` 已拼回为可读 URL。

### 验证（视觉终检后重建）

- `svelte-check` **0 errors / 3 warnings**（均在未触动的 `json-viewer/*`）；
- 单测：`excerpt.test.ts` **17/17**（新增 CJK 标点归一、西文空格保留、URL 协议头 3 条）、
  `render.test.ts` **10/10**；server 全量 **631 passed / 2 failed**
  （仍只有 `publish-helper.test.ts` 两条既有失败，stash 后复现，与本轮无关）；
- `pnpm build` **EXIT 0**；`tests/ssg.e2e.ts` **24/24 passed**；
- 截图更新：`code-highlight.png`（滚到真实代码块）、`front-320.png`、`article-1440/390-mobile`。

### ✅ 详情页「报纸编辑部级」重做（Owner PR #12，2026-12-08）

Owner 反馈：**详情页才是真正要阅读的内容，要按报纸风格重做，大胆点；高亮也要和报纸一致。**

- **版面头**（`ArticleHeader`）：报头横条（`GAUBEE 日报 · 第 01 版` + 日期，3px 双线压顶）
  - section 眉标（`头版 / SECTION 01 · 文章 · ESSAY`）+ 大标题（clamp 30–46px，可跨栏）
  - 4px 朱红竖线导语 + byline 信息条（文/作者 · 日期 · 约 N 分钟 · N 字 · 更新 · 标签）。
    正文仍收在 **640px 量度**（实测 `bodyWidth=640`，`headX=bodyX=258`）。
- **首字下沉**：构建期把首字包进 `<span class="dropcap">`（`render.ts`），包含三条实测判定：
  跳过 blockquote/列表/表格内段落、穿透 `**加粗**` 等行内包裹取字、
  跳过「摘要：」「AI …」这类标签/缩写开头。桌面 **5.6em ≈ 3 行**（实测 95px / 行高 32px = 2.97 行），
  移动端 5.2em。文章集合 63 篇中 49 篇生效；X 归档短评（卡片流）显式关闭。
- **h2/h3 编号题**：构建期标注 `data-sec="lead"`（有 h2 标 h2，整篇只有 h3 时标 h3），
  CSS counter 出 `SEC. 01 / 02…` + 3px 实黑开栏线；h3 用小型大写 + 左细线。
- **编号一致性**（本次重点修复）：抽出纯函数 `numberHeadings()`，**没有 h2 时 h3 当小节**，
  杜绝 `00.x`。0060（全 h3）目录实测 `01…07`，正文 `SEC. 01…07` 与之一一对应；
  0038（h2+h3）为 `01 / 01.1 / 02`。单测覆盖「只有 h3」「h2+h3」「h4 不进编号」三种形态 + 边界。
- **引用**：朱红 4px 竖线 + 大引号水印（`::before` 44px Georgia 引号，38% 不透明）。
- **表格**：报纸账目表样 —— 顶线 2px、表头下线、细行线、底线 2px 收口，无网格；
  外层 `.table-block` 用 counter 出「表 01」，且编号在滚动容器**外**（宽表横滚不带走编号）。
- **图注**：`图 01 ·` 编号 + 1px 细分隔线 + 左对齐（在 `.read-scroll` 外同表格逻辑）。
- **代码块**：语言标签（`JAVASCRIPT` 等，位于滚动容器外）+ 2px 实黑顶线/细底线 + 纸底；
  行内代码用纸面深一档 `#efe4c4`。
- **侧栏 `ArticleAside`**（宽屏 sticky，≤960px 整栏隐藏）：本期目录（`01` 编号 + 当前高亮）、
  本文信息（字数/阅读/更新）、标签、前后篇。
- **页脚**：`— 全文完 —` + 版权版次行（`Gaubee 日报 · 第 01 版 · 日期 · © 年 作者`）+ 上下篇 +
  延伸阅读**双栏**（实测 `grid-template-columns` 2 轨）。
- **阅读进度**：纸框顶部 2px 朱红线（`reading.js` 以 rAF 合并滚动），无 JS 时保持 0 宽。
- **TOC 高亮修复**：原 IntersectionObserver 的 `rootMargin: -20%/-70%` 只有视口中 10% 可触发，
  实测程序化滚动整段跳过、大纲恒空。改为「视口上方 34% 线之上的最后一个标题」，
  实测滚动推进为 `01 → 03 → 05`。

### 报纸 Shiki 主题（`src/lib/markdown/shiki-themes.ts`）

- `gaubee-paper`（纸 `#f3ead2` / 墨 `#171512`）：keyword `#8c1f14`、string `#2f6f4f`、
  number `#7a5c14`、function `#315c2b`、type `#5c2a20`、comment `#6d6353` 斜体。
- `gaubee-night`（纸 `#1b1814` / 墨 `#ece2c8`）：keyword `#d99070`、string `#9cc08a`、
  number `#d6b36a`、function `#b7d3a8`、type `#c9a27a`、comment `#a3967c`。
- 替换 `github-light-default` / `github-dark-default`；`x-archive.css` 的
  `--syntax-*` 同步到同一套值，`::highlight` 26 分类与 inline code 一并换色。
- **踩坑**：Shiki 只读 `settings`，把规则写在 `tokenColors`（VSCode 别名）+ 空 `settings`
  会导致「有高亮但不分色」（全退回默认前景色）。本次已改为 `settings` 并加单测锁定；
  构建产物实测 7 种色相齐全（`#8C1F14 / #315C2B / #2F6F4F / #7A5C14 / #5C2A20 / #6D6353 / #171512`）。

### 验证（详情页重做后）

- `svelte-check` **0 errors / 3 warnings**（warning 全在未触动的 `json-viewer`/`HistorySettingsSection`）；
- 单测：新增 `heading-numbers.test.ts` 5 条、`reading-stats.test.ts` 5 条、
  `shiki-themes.test.ts` 5 条；`render.test.ts` 15 条（含首字下沉/语言标签/表块/section 角色）；
  server 全量 **654 passed / 2 failed**（仍是 `publish-helper.test.ts` 两条既有失败）；
- `pnpm build` **EXIT 0**；`tests/ssg.e2e.ts` **34/34 passed**（原 24 + 新增 10：
  报头/眉标/byline、首字下沉跨 3 行、编号无 `00.x`、h2+h3 混排、侧栏 sticky、页脚全文完/双栏、
  进度条推进、TOC 滚动高亮、移动端 16px/1.85 + 无横向溢出、移动端全部热区 ≥44px）；
- 移动端实测：`scrollWidth == clientWidth`（320/390/768/1440 均无横向溢出）、
  正文 16px/1.85、侧栏 `display:none`、折叠目录热区 64px（768 下 44px）、
  互链/标签/上下篇/延伸阅读热区 44px；
- 四组合（站点明/暗 × OS 明/暗）：代码块 pre 底 `rgb(243,234,210)` / `rgb(27,24,20)`，
  token 背景全 `rgba(0,0,0,0)`，OS 偏好不参与；
- 截图：`article-1440.png`、`article-390-mobile.png`、`article-nojs.png`、
  `article-body-sec.png`（SEC 编号）、`article-quote.png`（引文）、`article-table.png`、
  `article-toc.png`（目录高亮）、`article-footer.png`（全文完/双栏）、
  `code-paper-light.png` / `code-paper-dark.png`。

## 当前架构（第二阶段改造后）

```
gaubee.com/
├── /                    # SPA 编辑器（一站式 IDE 体验，NavController 多区域 tab）
├── /pages/*             # SSG 阅读站（SEO + no-JS + AI 友好，构建时静态化）
│   ├── /pages                          # 首页 feed
│   ├── /pages/article/[c]/[stem]       # 文章详情（含 SEO + raw md 链接）
│   ├── /pages/archive                  # 归档
│   ├── /pages/tags/[tag]               # 标签
│   └── /pages/raw/[...path].md         # 原始 markdown（text/markdown）
├── /editor /files /changes ...  # SPA 编辑器路由（catch-all 兜底）
└── SPA ↔ SSG 互链
```

数据层：

- **VFS（前端）**：IndexedDB 扁平存储 + Unix API，三层读取（本地修改 > 缓存 > 在线）
- **构建时（SSG）**：直接读本地 `src/content/*.md`，不走 GitHub API
- **Worker 代理**：未登录可匿名读公开仓库，写需登录

## 后续阶段（未来规划）

### 纯前端 bash 工具（批次 7 已完成基础，可继续扩展）

- [x] 基于 VFS 的 bash 命令（ls/cat/echo/rm/touch/stat/find/git 等，15 个）
- [x] 终端 UI（xterm.js + Svelte 输入条，接入 bottom 区）
- [ ] 管道 `|` / 重定向 `>` `>>`（批次 7 范围外，后续按需）
- [ ] grep、脚本执行（.sh 文件批处理）
- [ ] 更完整的 shell 语义（环境变量 `$`、通配符 `*`、命令链 `&&` `||`）
- [x] 安全沙箱（纯前端，无后端执行 —— VFS 天然沙箱）
- [ ] 升级为 openspecui 原版 xterm-input-panel（触屏虚拟键盘/触控板，需引入 lit+pixi）

### 实时协同（第三阶段）

- [ ] Yjs/CRDT 多人实时编辑
- [ ] WebSocket 服务（Cloudflare Durable Objects）
- [ ] 光标/选区共享、在线状态

### i18n 多语言（第四阶段）

- [ ] 英文翻译系统（增量翻译 + hash 去重）
- [ ] 多语言路由（/pages/en/...）
- [ ] AI 翻译（Gemini）

### 体验打磨（持续）

- [x] ~~CodeMirror 暗色模式联动~~（实测已通过 CSS 变量自动跟随，无需额外工作）
- [ ] 图片 LQIP / 响应式 srcset / PhotoSwipe（SSG + SPA 通用）
- [ ] 移动端 bottom 区浮层化（Sheet/Drawer 承载，支持 touch resize）
- [x] shadcn-svelte 规范修正（focus-visible 焦点环、Dialog Description 已补）
- [x] 可访问性（Card onclick 键盘可达已修；aria-live 动态通告待补）
- [ ] 性能（view 懒加载、Feed 虚拟滚动；Shiki 已是构建期一次性 + 客户端懒加载）
- [x] ~~--radius 确认~~（已修复为 0.5rem）
- [ ] PWA（manifest；批次 7 已实现 SW 加速，manifest 待补）
- [ ] 扩展 Shiki CORE_LANGS（加 Kotlin/Rust/Go 等减少 fallback）

### 部署

- [x] Cloudflare Pages（静态主体）+ Workers（OAuth）正式部署
  - 前端静态站 → GitHub Pages（`gaubee.com`）；OAuth Worker → Cloudflare Workers
  - Worker 经 Workers Custom Domain 暴露为 `auth.gaubee.com`（zone `gaubee.com` 迁至 Cloudflare 托管，自动签边缘证书）
  - ⚠️ 不可用裸 CNAME 指向 `*.workers.dev`：workers.dev 默认域证书不覆盖自定义主机名，会触发 `ERR_SSL_VERSION_OR_CIPHER_MISMATCH`
- [x] GitHub OAuth App 配置（Client ID/Secret）
- [x] CI/CD（替换旧的 Astro workflow）

## 第三阶段：GaubeeOS 应用系统架构重构（已完成）

### 架构理念

- **虚拟文件系统**：只读层（构建时静态数据）+ 可写层（IndexedDB）+ 授权机制
- **Everything is File**：应用通过 VFS 路径共享数据
- **硬装（静态）+ 软装（应用）**：前端框架固定，应用按需加载
- **应用即文件**：每个应用 manifest 声明 VFS 所有权、CLI 命令、路由

### 应用分类

| 类别                 | 应用                         | 状态            |
| -------------------- | ---------------------------- | --------------- |
| 系统内置（不可卸载） | 文章、说说、搜索、设置、通知 | ✅ 全部完成     |
| 默认安装（可卸载）   | Github、Terminal             | ✅ 全部完成     |
| 可选安装             | 写作                         | ✅ 基础框架完成 |

### 已完成工作

#### 1. 应用基础设施

- `src/lib/apps/types.ts`：AppManifest、CliCommand、AppEntry 类型
- `src/lib/apps/AppManager.svelte.ts`：应用安装/卸载/持久化/按需加载
- `src/lib/apps/registry.ts`：统一注册所有应用
- `src/lib/apps/PathManager.ts`：PATH/bin 命令注册管理

#### 2. NavController 动态化

- TabRegistry 注入机制（setTabRegistry/getTabRegistry）
- 动态 TabId（从静态枚举改为运行时字符串）
- 新旧路径兼容（localStorage 旧数据过滤 + POP_ROUTES 兼容）

#### 3. 路径统一

- 旧路径 `/feed`、`/editor`、`/git`、`/terminal` 等 → 新路径 `/app/*`
- 仅保留 `/app/articles`、`/app/shout`、`/app/settings`、`/app/search`、`/app/notifications`、`/app/github`、`/app/terminal`、`/app/writer`

#### 4. 文章应用（纯只读）

- `ArticlesView`：从 `ReadonlyVFS`（构建时静态数据）读取
- 无需登录，零延迟加载
- 按日期排序，卡片式布局

#### 5. 说说应用（纯只读）

- `ShoutView`：从 `ReadonlyVFS` 读取 events 目录
- 无需登录，零延迟加载

#### 6. Github 应用（基于 isomorphic-git）

- `GitStore.svelte.ts`：封装 isomorphic-git（clone/pull/commit/push）
- `GithubView.svelte`：支持绑定任意仓库、查看提交历史
- 内存文件系统适配器（MemFS）
- CORS 代理处理 GitHub 请求

#### 7. Terminal PATH 机制

- `shell.ts`：新增 `registerPathCommand`/`unregisterPathCommand`
- `AppManager`：安装/卸载时自动注册/注销 CLI 命令
- 应用 manifest 声明 `cliCommands`，安装后自动暴露到 PATH

#### 8. 视图注册系统

- `placeholders.ts`：统一注册所有 tab/pop/deep-link 视图
- 支持新旧路径双轨运行（已废弃旧路径）

#### 9. 组件测试

- `ArticlesView.svelte.spec.ts`：挂载 + 标题验证
- `ShoutView.svelte.spec.ts`：挂载 + 标题验证
- `WriterView.svelte.spec.ts`：挂载 + 标题验证
- `GithubView.svelte.spec.ts`：挂载 + 标题验证
- 共 **138 个测试全部通过**

#### 10. 内容阅读与搜索体验（2026-07-21）

- [x] 文章列表按年份分组，桌面侧栏与移动 Sheet 使用同一组年份入口。
- [x] 长文目录复用 GFM heading id；桌面固定目录与移动 Sheet 均可定位正文。
- [x] 短评改为时间线，完整渲染 Markdown，长内容可原地展开。
- [x] 搜索以应用服务协议扩展；构建期生成按应用和时间排序的 MiniSearch 分片。
- [x] 移动抽屉改为读取 AppManager，已安装应用在移动端可访问。
- [x] Playwright 测试通道使用 pnpm 生产预览，并支持 `PLAYWRIGHT_BASE_URL` 复用既有服务。

#### 11. 文章详情右侧目录（2026-07-22）

- [x] 宽桌面将文章目录放在正文右侧；拉伸侧栏承载吸顶，内部目录独立滚动。
- [x] 正文列以 `72ch` 控制行宽；中等宽度及移动端回退到可访问的目录 Sheet。
- [x] E2E 覆盖右侧几何关系、吸顶行为和 Sheet 回退，且完成生产预览走查。

#### 12. 文章列表右侧年份目录（2026-07-22）

- [x] 宽桌面将年份目录放在文章流右侧；拉伸侧栏承载吸顶，内部目录独立滚动。
- [x] 列表正文限制为 `44rem`；中等宽度及移动端回退到年份 Sheet。
- [x] E2E 覆盖年份目录的右侧几何关系、吸顶行为和 Sheet 回退，且完成生产预览走查。

### 架构图

```
GaubeeOS/
├── 硬装（静态框架）
│   ├── SPA 布局（DesktopSidebar / MobileHeader / MobileTabBar / StatusBar）
│   ├── NavController（多区域 tab 路由）
│   └── VFS 分层（只读层 + 可写层）
│
├── 软装（应用系统）
│   ├── 系统应用：文章、说说、搜索、设置、通知、账户
│   ├── 默认安装：Github（isomorphic-git）、Terminal（PATH/bin）
│   └── 可选安装：写作
│
├── 数据流
│   ├── 只读层：构建时 → ReadonlyVFS → 文章/说说
│   ├── 可写层：IndexedDB → VFS → 写作/Github
│   └── 提交器：GitHub API → 异步任务编号
│
└── 扩展点
    ├── CLI：PATH/bin 注册（gh、git、自定义命令）
    ├── VFS 授权：应用间路径权限共享
    └── 应用服务总线：manifest.services → gaubeeos.getAppService
```

#### 13. 账户系统应用 + 应用服务总线（2026-07-23）

深度优化登录模块，参考 macOS/Windows 系统账号登录，建立 OS 级应用服务总线。

- [x] **应用服务总线基础设施**（`src/lib/os/services/`）：
  - `types.ts`：AppService 契约、ServiceDeclaration（manifest.services 声明项）。
  - `registry.ts`：AppServiceRegistry 单例（serviceId → { appId, factory }），生命周期由 AppManager 驱动。
  - `bus.ts`：`gaubeeos.getAppService(id)` / `requestAppService(id)` 全局入口，类型安全（ServiceTypeMap），按需启动应用。
  - 自定义错误 `AppServiceNotInstalled`、`NotAuthenticatedError`。
  - 这是现有 searchService 扩展点范式的自然泛化（单一能力 → 任意命名 service）。
- [x] **AccountApp（账户系统应用）**：
  - `builtin/account/`：manifest（system 应用，hiddenFromNav 深链接）、service（封装 authStore）、AccountView（参考 macOS 账户面板）。
  - AccountService 暴露 state/login/logout/refresh/requireAuthenticated，其它应用经总线获取，不再直接 import authStore。
  - 修复技术债：`vfs.ts` 读 httpOnly cookie 误判（恒 false）改用 accountService.isAuthenticated；GitStore 失效的 require() token 获取清理。
- [x] **Settings 解耦**：
  - `settings-sections.ts`：SettingsSectionRegistry，设置面板入口动态注册（link 跳转 / render 内联）。
  - SettingsView 从硬编码账户卡片改为遍历 registry 动态渲染；AccountApp 自行注册「账户」入口。
  - 谁提供能力谁注册入口；设置应用不反向依赖业务应用。
- [x] **迁移 authStore 消费者**：StatusBar/WriterView/GithubView/FeedView/FilesView/+layout 全部改用 accountService，登录入口跳转 `/app/account`。
- [x] **GitService（GitApp 服务化）**：
  - `installable/github/service.ts`：GitService 接口（readFile/writeFile/dirtyFiles/commit/revert/sync），委托 VFS（认证有效路径）。
  - commit 内部 require account 鉴权；统一收口写仓路径。
- [x] **WriterApp 发表功能**：
  - EditorView 工具栏新增「发表」按钮：保存 → 经 GitService commit → 错误处理（未登录引导 /app/account，未装 GitApp 提示安装）。
  - WriterView 新增「批量发表」入口（VFS dirty 文件统一提交）。
  - 三方松耦合：写作 → git service → account service，经总线通信。
- [x] 验证：类型检查零新增错误（22 个预存错误不变）；142 个单元测试全过；Playwright 视觉验证设置页/账户页/编辑器发表按钮均正常。

#### 14. 路径分裂修复 + NotificationService（2026-07-23）

修复迁移到 /app/* 新路径体系时遗留的导航/编辑器/pop 三处路径分裂 bug，并建立 NotificationService。

- [x] **导航层路径分裂修复**（移动端 tab 栏空白等）：
  - 根因：`nav-items.ts` 用旧路径（/feed、/editor），而 mainTabs 是 /app/* 新路径，`getNavItem()` 恒返回 undefined。
  - 删除 `nav-items.ts`，MobileTabBar/MobileHeader/StatusBar/BottomAreaRouter 改用 `appManager.findByRoute()`（对齐 AreaNav 已有范式）。
  - 修复后：移动端 tab 栏显示「文章/说说/设置」，顶栏标题随应用变化（不再恒为 "Gaubee"）。
- [x] **编辑器路由断链修复**：
  - 根因：`/editor/...` 既非 tab 也未注册深链接，所有「打开编辑器」入口指向死路径。
  - 新增 `registerDeepLinkView("/app/editor", EditorView)`，EditorView 正则改为 `/app/editor/...`。
  - 统一 WriterView/FilesView/ArticleView/SSG 文章页的跳转为 `/app/editor/{collection}/{stem}`。
  - 修正 `/app/writer` tab 归属：渲染 WriterView（文件列表），`/app/editor/...` 深链接渲染 EditorView。
- [x] **pop 弹层路径分裂修复**：
  - 根因：`POP_ROUTES` 硬编码旧路径 /search、/notifications，但 pop view 注册在 /app/search、/app/notifications。
  - `POP_ROUTES` 改为 `["/app/search", "/app/notifications"]`；search/notifications manifest 的 defaultArea 改 "pop" + hiddenFromNav。
  - controller.ts 默认 tabRegistry 移除 search/notifications（它们是浮层，不进 main tab）。
  - 修复后：桌面侧栏「浮层」分区显示搜索/通知入口，移动端铃铛弹层正常。
- [x] **NotificationService（架构演进）**：
  - `builtin/notifications/service.svelte.ts`：NotificationService（push/markAllRead/clear/history/unreadCount），即时 toast + 持久化历史（localStorage）。
  - 导出便捷函数 notifySuccess/notifyError/notifyInfo/notifyWarning（经 service，不可用时降级直接 toast）。
  - notifications manifest 声明 services.notification；bus.ts ServiceTypeMap 注册。
  - NotificationsView 从空壳改为渲染 service.history（未读角标、全部已读、清空）。
  - 迁移 19 处散落 toast：登录/发表/安装/提交等重要事件走 notify*（进历史），暂存/撤销等高频操作保留直接 toast（不噪音化历史）。
- [x] **健壮性修复**：
  - `requestAppService` 删除空 `loadView`（对 account/git 都是空操作且有负作用，改为只保证已安装 + 工厂懒构造）。
  - 降级快照语义修复：6 处 `?? { loaded: true }` 改为共享常量 `ACCOUNT_UNAVAILABLE`（loaded:false，显示骨架态而非伪装未登录）。
  - `vfs.ts` commit 空 dirty 改抛 `NoChangesError`（统一错误类型，单一可信源）。
- [x] 验证：类型检查零新增错误（20 个预存错误）；142 个单元测试全过（含更新的 controller pop 路径测试）；Playwright 视觉验证移动端 tab 栏/顶栏、桌面侧栏浮层、编辑器深链接、通知中心均正常。

#### 15. 统一 commit 路径 + git 命令正式声明（2026-07-23）

消除「两条 commit 路径」（GitService 带鉴权 vs 直接调 vfsStore 无鉴权），统一所有写操作经 GitService；把 git 命令正式声明为 github 应用的 cliCommands。

- [x] **git 命令迁移到 cliCommands 声明**：
  - 新建 `installable/github/commands.ts`：git status/commit/pull 实现为 CliCommand，内部走 `gaubeeos.requestAppService('git')`（鉴权守卫 + 类型化错误）。
  - github manifest 的 `cliCommands` 从空数组改为 `gitCommands`；删除指向不存在的 path.ts 的死注释。
  - shell.ts 删除 95 行硬编码 git 命令实现；runLine 的 git 分发器改为动态 import github/commands 的 gitSubcommandMap（延迟 import 避免循环依赖）。
  - 未登录时 `git commit` 提示「需要先登录账户」，而非裸 GitHub API 错误。
- [x] **ChangesView 走 GitService**：
  - handleCommit 从 `vfsStore.commit`（无鉴权）改为 `gaubeeos.requestAppService('git')` + `git.commit`（带鉴权）。
  - 复用 `handlePublishError` 统一错误处理（未登录引导 /app/account）。
  - 至此所有写操作（EditorView 发表、WriterView 批量发表、ChangesView 提交、shell git commit）统一经 GitService.commit，都带鉴权守卫。
- [x] **vfsStore.commit 并发互斥**：
  - 加 `commitInFlight` 锁（仿 sync 的 inFlight 模式），并发 commit 合并为同一 Promise，消除重复提交竞态。
  - 连点发表/提交按钮时，第二次调用复用第一次的 Promise（同一批变更只提交一次）。
- [x] **代码卫生**：writer manifest 删除「提供 CLI 命令：write」的矛盾注释（cliCommands 实为空）。
- [x] 验证：类型检查零新增错误（20 个预存不变）；142 个单元测试全过（含 mock gaubeeos 的 shell git 测试）；Playwright 验证终端 git status 正常、git commit 未登录提示登录。

#### 16. 核心测试补齐 + 401鉴权映射 + GitStore清理 + 编辑器修复 + diff预览（2026-07-23）

审视后合并 P0（测试/401/文档）与 P1（GitStore清理/编辑器修复/diff），补齐核心架构的测试保障并修复多个真实 bug。

- [x] **核心单元测试补齐**（新增 51 用例，142→193）：
  - `os/services/registry.test.ts`（10）：同步/异步工厂、懒构造缓存、register/unregisterApp、覆盖。
  - `os/services/bus.test.ts`（4）：getAppService/hasService/requestAppService 委托与 AppServiceNotInstalled。
  - `os/services/publish-helper.test.ts`（5）：四个 instanceof 错误分支契约。
  - `github/client.test.ts`（6）：401/403→NotAuthenticatedError 映射、各阶段失败。
  - `builtin/settings-sections.test.ts`（4）：order 排序稳定性。
  - `builtin/account/service.test.ts`（7）：requireAuthenticated 守卫、state 委托、ACCOUNT_UNAVAILABLE。
  - `installable/github/service.test.ts`（8）：commit 鉴权+空dirty守卫、读写委托。
  - `vfs/vfs.svelte.test.ts`（3，client 浏览器）：commitInFlight 互斥、sync inFlight 合并。
- [x] **401→NotAuthenticatedError 映射**：client.ts 加 assertOk 辅助函数，401/403 转成 NotAuthenticatedError。会话过期时 handlePublishError 的鉴权引导分支终于命中（之前显示通用「失败:401」，现在引导重新登录）。
- [x] **GitStore 死代码清理**：删 add/commit/push/changedFiles/hasRepo（无消费方且 push 因无 token 不可用）；clone 简化为匿名；GithubView 加只读说明（指向写作/变更应用）；顺带修预存 defaultBranch 类型错误。
- [x] **EditorView 保存逻辑修复**：提取 flushSave() 共享函数；handleSave 改为立即落盘（之前只是重启 1s debounce）；loadPost 切文章前 flushSave（避免丢未保存内容/写错路径）。
- [x] **ChangesView diff 预览**（VFS base 快照方案）：
  - VfsRecord 加 baseContent 字段（首次 dirty 时保存原始内容，commit/revert 清除）。
  - 新建 `utils/diff.ts`（LCS 行级 diff，大文件截断）。
  - ChangesView 改为 diff 渲染：新建/删除/修改三种类型标签 + 行级彩色 diff（绿增红删）+ 增删行数统计。
- [x] **AGENTS.md 更新**：修正技术栈（react→svelte）、类型检查命令（pnpm ts→pnpm -w run check）、补应用服务总线架构说明（声明三步流程、依赖方向、contentStore 例外）。
- [x] 验证：类型检查零新增错误（19 个预存）；193 个单元测试全过；Playwright 验证编辑器保存、GithubView 只读说明正常。

#### 17. 健康扫雷 + 补完半成品功能（2026-07-23）

经三轮深度审查（测试/类型健康、架构耦合、TARGET.md 对比）发现真实风险与半成品，按「先扫雷、再补功能」推进。

- [x] **CI/CD 修复**（最高优先级，原 Astro action 对 SvelteKit 项目无效）：
  - 重写 `.github/workflows/main.yml`：用 pnpm + setup-node + `pnpm build`（adapter-static 输出 build/）+ upload-pages-artifact + deploy-pages；注入 `VITE_AUTH_BASE`（生产 Worker 域名）。
  - 新增 `.github/workflows/deploy-worker.yml`：worker/ 目录变更时部署 Cloudflare Worker（wrangler-action@v3，--env production）。
  - 补 `worker/wrangler.toml` 生产配置（`[env.production.vars]` APP_ORIGIN/ENVIRONMENT 取消注释）。
- [x] **类型错误清零（19→0）**：
  - controller.test.ts 18 个 readonly 错误：测试里 `[...DEFAULT_*_TABS]` 复制（NavLayout 期望可变数组）。
  - placeholders.ts:52 registerDeepLinkView 类型缺口：ArticleView 有 pathname props 但注册函数期望无 props；受 Svelte Component 逆变特性限制，用 `as Component` 断言 + 文档说明契约（AreaOutlet 运行时保证传 pathname）。registry.ts 补 DeepLinkViewProps 文档类型。
- [x] **死代码清理 + /app/changes 路由断链修复（真实 bug）**：
  - **bug**：GithubView「变更」按钮跳转 /app/changes，但 ChangesView 从未注册到该路由 → 点击落空白（刚做完 diff 预览的视图完全不可达）。注册 `/app/changes` deep link 修复。
  - 注册 `/app/files` deep link 让文件管理可达；GithubView/WriterView 加「文件」入口。
  - 删 4 个死文件：GitView/ArchiveView（placeholders 死 import）、FeedView/PlaceholderView（零引用孤儿）。placeholders.ts 清理所有未使用 import。
- [x] **终端写命令鉴权收口**：
  - shell.ts 的 rm/touch/write 之前直接调 vfs.writeFile/unlink，绕过鉴权（未登录可污染暂存区）。
  - 加 `requireWriteAuth` 守卫（动态 import gaubeeos 避免）：service 可用且明确未登录时拦截；不可用时放行（无法判定不阻塞）。
  - 扩展 shell.test.ts：5 个鉴权用例（未登录拦截 rm/touch/write、已登录放行、service 不可用放行）。
- [x] **核心测试补齐（+27 用例，193→220）**：
  - `views/registry.test.ts`（16）：tab/pop/deepLink 注册查询、前缀匹配、注册顺序、activeTabIdForLocation 分支。
  - `nav/path-utils.test.ts`（6）：pathToTabIdSafe 精确/子路径/无匹配/相似前缀不误判。
- [x] **通知中心跳转 + action**：
  - NotificationRecord 加 `action?: {label, href}` 字段；push/notifySuccess/Error/Info/Warning 加可选 action 参数。
  - NotificationsView 卡片加 onclick：有 action 跳转 + 标记已读；可点击视觉提示（cursor/箭头/action label）。
  - 迁移关键通知：发表成功→action 指向 /app/changes；鉴权失败→/app/account；未装 Github→/app/settings。
- [x] **FilesView 草稿支持 + 打开最近文章**：
  - filesInCollection 扩展支持 'draft'；EditorView 路径正则支持 draft collection。
  - FilesView 加草稿分区 + 「新建草稿」按钮（时间戳命名，无序号规范）。
  - 加「最近文章」按钮：取序号最大的文章直接跳转编辑器（TARGET.md：最近文章按序号即可知道）。
- [x] 验证：类型检查 0 错误（从 19 清零）；220 个单元测试全过；Playwright 验证 /app/changes 路由修复、/app/files 四按钮齐全、通知弹层正常。

#### 18. 双端 UI 走查 + 移动端布局/入口修复（2026-07-23）

用 agent-browser（headless Chromium）对桌面端（1440×900）和移动端（390×844 iPhone 12/13）做基础功能可用性走查，两个子代理并行执行。桌面端基本健康（仅 P2 瑕疵），问题集中在移动端，按用户决策分三批修复。

**走查发现的问题（移动端为主）**：

- P0：移动端无主题切换入口（唯一入口在桌面 StatusBar）
- P0：bottom 区（Terminal/Github）被 tab 栏遮挡，输入条/表单不可达；拖拽只有 mouse 事件
- P0：bottom 区 `display:block`（app.css）覆盖组件的 `flex flex-col`，导致内容溢出父容器
- P1：登录入口深埋（设置→账户）；MobileHeader 顶部缺 safe-area；TOC 浮钮与 tab 栏间距临界

- [x] **批次 A — 入口可达性（用户决策：入口由 SettingsApp 提供）**：
  - 新增 `builtin/appearance/`：AppearanceSection.svelte（复用 mode-watcher 的 toggleMode）+ index.ts 注册到 settingsSectionsRegistry（render 型，order:1）。
  - registry.ts import 触发注册；设置页现含「外观」面板，移动端/桌面端均可切换明暗主题（与桌面 StatusBar 联动同一主题状态）。
  - app.html viewport meta 加 `viewport-fit=cover`（让 env(safe-area-inset-*) 生效）。
  - MobileHeader 顶部 `py-1` → `pt-[calc(env(safe-area-inset-top)+0.25rem)]`（处理刘海/灵动岛遮挡）。
- [x] **批次 B — bottom 区共存（用户决策：共存+让出空间）**：
  - app.css `.bottom-area` 删除 `display:block`（与组件 flex flex-col 冲突，导致内容溢出）；保留 border/background。
  - app.css 移动端规则：`.bottom-area-content` 加 `padding-bottom: calc(3.5rem + env(safe-area-inset-bottom))`（让出 MobileTabBar 高度）。
  - BottomAreaRouter resize 从 mouse 事件改为 pointer 事件（pointerdown/pointermove/pointerup），手柄加 `touch-action:none`，兼容鼠标/触屏/触控笔。
- [x] **批次 C — 瑕疵**：
  - TocTree 浮钮移动端 `bottom-20` → `bottom-[calc(4.5rem+env(safe-area-inset-bottom))]`（移动端避开 tab 栏，md: 以上回到 bottom-20）。
  - pop 入口按钮（DesktopSidebar + MobileHeader）补 `aria-haspopup="dialog"`（a11y，与 radix popover 规范一致）。
  - ArticleDetailView 前后文章导航 nav 补 `aria-label="文章导航"`。
- [x] 验证：类型检查 0 错误；220 单元测试全过；agent-browser 双端复验——桌面端无回归（三栏/TOC吸顶/跳转链路/resize 正常），移动端 5 个修复点全部生效（主题切换/bottom区让出空间 display:flex 修复/触屏拖拽/TOC浮钮/safe-area）。xterm 不再溢出 tab 栏（bottom 686 vs tab top 790，余量 104px）。

#### 19. 应用脚手架 + iPadOS 模型路由改造（2026-07-23）

**痛点**：应用只是「路由入口」而非「应用入口」——(1) 进文章详情时 Dock 高亮丢失（前缀匹配只认入口路由）；(2) 切换应用重置到入口（无 per-app 记忆）；(3) 布局零隔离（bits-ui Portal 默认挂 body，应用内 fixed 串区重叠，z-index 散乱无规范）。

**核心抽象（iPadOS 模型）**：

- App = 完整应用身份；Activity = 屏幕场景（路由域+视图）；DeepLink = 对外拉起契约；Dock = 任务栏（与场景形态正交）；area = Split View/Slide Over/模态。
- `AppManifest` 破坏性重构：删 `route`/`supportsDeepLink`，新增 `activities`/`deepLinks`/`settingsSections`。入口路由 `getEntryRoute(manifest)` 派生自 entry activity。
- 新建 `workflow` 应用：把 editor/files/changes 从 articles/writer 抽离成独立编辑闭环应用。

**路由身份（解决聚焦激活 + 切换不重置）**：

- `src/lib/apps/route-domain.ts`：路由域表，path → 归属应用 entry route（最长前缀匹配）。
- NavController `FOCUS_APP` 事件 + `appScenes` per-app 场景记忆：切焦点用 REPLACE 不入栈，应用内导航才 PUSH。
- 注入式 `appRouteResolver`：controller 纯逻辑不依赖 AppManager，由桥接层注入闭包。
- AreaNav/MobileTabBar/MobileNavDrawer/path-utils 激活判定全部改查路由域。

**布局隔离（AppShell）**：

- `src/app.css` z-index token：shell-base(10)/app-content(20)/app-overlay(30)/shell-overlay(40)/global-toast(50)。
- `src/lib/app-scaffold/AppShell.svelte`：`isolation:isolate` 建独立堆叠上下文，内嵌 `app-portal-root`。
- `portal-context.svelte.ts`：svelte context 下发 portal 目标 getter；6 个 bits-ui portal 组件透传 `{to}`。
- AreaOutlet 用 AppShell 包裹每个 main/bottom/deepLink 视图；FAB `fixed`→`absolute`。
- `defineApp` 工厂 + `AppSurface` 语义布局 + `useApp` 上下文。

**settings 收编**：从模块副作用注册改为 `manifest.settingsSections` 声明式，AppManager install/uninstall 联动（修复卸载残留 bug）。account/appearance/about 迁入各自 manifest。

**验证**：类型检查 0 错误；224 单元测试全过（含新增 FOCUS_APP + per-app 记忆测试）；Playwright 走查 3 项全过——①详情页 Dock「文章」高亮 ②切设置再切回恢复详情URL ③app-portal-root 存在。

#### 20. 引入 DesktopApp —— 系统级桌面 + 浮动应用模型（2026-07-23）

**理念**：桌面是常驻背景层，应用浮于其上（为未来 View Transitions 动画铺路）。

**路由**：`/desktop` 成为系统级默认首页（根路径 `/` 重定向目标，取代原 `/app/articles`）。DesktopApp 是系统应用（SYSTEM_APP_IDS 首位，mainTabs[0]）。

**渲染模型改造**（AreaOutlet main 分支重构）：

- 桌面（/desktop）常驻底层背景层（desktop-layer，z:1），始终可见。
- 激活的非桌面应用以浮层（app-overlay-layer，z:10，背景色覆盖）形式叠加在桌面之上。
- 切回桌面 = 无应用浮层时桌面成为顶层（desktop-layer-top）。

**Widget 声明式扩展点**（仿 settingsSections 范式）：

- `src/lib/apps/widget/`：WidgetDeclaration 类型 + widgetRegistry 单例。
- AppManifest 增 `widgets?: WidgetDeclaration[]`，AppManager install/init/uninstall 联动投影。
- 三个 widget：最近文章（articles 声明，readonlyVfs 数据）、最近说说（shout 声明）、标签云（articles 声明）。

**DesktopView**：应用图标网格（启动器，容器查询自适应列数）+ Widget 瀑布流（容器查询自适应）。数据源 appManager.allInstalled + widgetRegistry.all()。

**任务栏**：保持 shell 级（DesktopSidebar/MobileTabBar 始终可见），桌面作 main 区背景层。打开应用时任务栏始终可见、布局协调（移动端 sticky 底栏 + padding 天然成立）。

**验证**：类型检查 0 错误；224 单测全过；agent-browser 双端走查——

- 根路径 → /desktop，9 图标 + 3 widget
- 点应用 → 浮层覆盖桌面，任务栏可见，应用视图渲染
- 切回桌面 → 浮层消失，图标网格恢复
- 移动端：4 列图标网格、widget 单列自适应、header/tabbar 固定中间滚动
- widget 数据正确（最近文章5条/最近说说5条/标签20个）

#### 21. 任务栏模型重构 + 系统级动画 + 桌面清理（2026-07-23）

**任务栏模型重构**（从"所有已安装应用"→"打开+固定应用"）：

- controller：废 mergeLayout 全覆盖不变量；mainTabs/bottomTabs 默认空；新增 OPEN_APP（打开=进任务栏+聚焦）、QUIT_APP（退出=移除+销毁，pinned 拒绝）、PIN_TAB/UNPIN_TAB；pinnedTabs 状态 + 持久化（localStorage）；废 ensureMainHasActivePlugin（location / = 桌面合法态）。
- desktop shell 化：hiddenFromNav:true，从 mainTabs 移出；AreaOutlet 桌面改为 shell 级直接渲染（不经 tab 机制），桌面背景层 + 应用浮层（visibility/opacity 过渡，保活）。

**任务栏 UI**：

- DesktopSidebar：顶部固定桌面入口（左栏时桌面在顶部）；任务栏=打开+固定应用（默认空，空态提示）。
- MobileTabBar：中心固定桌面按钮（移动端桌面在中心），左右分布应用。
- TabContextMenu：长按(pointerdown 500ms)/右键菜单，pin/unpin + quit（pinned 时退出禁用）。

**前后台区分**：前台（main/bottom，有桌面 AppActivity，可进任务栏）vs 后台（pop 浮层服务 search/notifications，不进任务栏）。account 是 hiddenFromNav 前台深链接。

**系统级动画**（纯 svelte 内置）：

- src/lib/utils/motion.ts：reduced-motion 兜底 + fade/fly/scale/flip 工厂。
- 应用浮层切换：visibility/opacity/transform CSS 过渡（保活前提下动画）。
- 桌面图标 stagger（in:motionFade delay 递增）+ flip；widget flip。
- 全局 scrollbar-thin（Firefox scrollbar-width + Webkit ::-webkit-scrollbar，透明 track + 半透明 thumb）。

**桌面清理**：删除"应用"/"小组件"分组标题（图标/widget 自由组合）。

验证：类型检查 0 错误；231 单测全过；agent-browser 双端走查——空任务栏、openApp 进任务栏、X 退出回桌面、右键 pin、刷新后 pinned 保留、移动端中心桌面按钮全部通过。

#### 22. 顶部系统状态栏（macOS 风格）+ appMenus 扩展点（2026-07-23）

引入 macOS 风格顶部系统状态栏，桌面/移动统一，当前应用信息和菜单挂载顶部左上角。

## appMenus 声明式扩展点

- `src/lib/apps/menu/`：AppMenuDeclaration（placement: system/app/tray）+ AppMenuItem（link/onClick/separator）+ appMenuRegistry（forPlacement 过滤）。
- AppManifest 增 appMenus 字段，AppManager install/init/uninstall 投影（复刻 widgets 范式）。

## SystemStatusBar 组件

- 三段布局：左 LOGO 系统菜单（苹果菜单）/ 中 当前应用主菜单（含最小化+退出）/ 右 tray 快捷入口。
- 取代 MobileHeader（移动端顶栏）+ 废除底部 StatusBar（功能上移顶部）。
- 桌面/移动统一，容器查询自适应（移动端 LOGO 无文字、紧凑）。

## 各应用注册菜单

- settings：system 菜单（设置入口/主题切换/关于）
- account：system 菜单（账户设置/登录/退出登录）
- search/notifications：tray 菜单（右上角快捷入口，activatePop）
- articles：app 菜单示范（文章列表/按标签浏览）

## 布局重构

- +layout：插入 SystemStatusBar 顶部，删 MobileHeader/StatusBar。
- app.css：废弃 .mobile-header/.desktop-status 类，SystemStatusBar 始终显示。

验证：类型检查 0 错误；231 单测全过；agent-browser 双端走查——
LOGO 系统菜单（6项）、应用菜单（自注册+最小化/退出）、tray 搜索通知、最小化回桌面、移动端清爽布局 全部通过。

## oxfmt 格式化工具链 + 视图异步加载 + 状态栏启动进度条（2026-07-24）

### oxfmt 格式化（替代 prettier）

- 安装 oxfmt@0.60.0（Rust 实现，Prettier-compatible，内置 import 排序），移除 prettier + prettier-plugin-organize-imports。
- `.oxfmtrc.json`：开启 sortImports，排除 build/、.svelte-kit/、生成产物。
- `pnpm fmt` / `pnpm fmt:check` 脚本（兑现 agents.md 约定）。
- 全量格式化 284 文件（统一缩进/import 排序）。

### 视图异步加载（首屏 bundle 优化）

- registry.ts：ViewEntry.component → loader（ViewLoader 懒加载工厂）。
- placeholders.ts：15 个静态 import → 动态 `() => import(...)`，与 manifest 的 activity.view 同源。
- AreaOutlet.svelte：$effect 触发 loader 异步加载 + loadedSlots 缓存保活（加载后常驻 DOM，编辑器/终端会话不丢）+ 骨架态。
- deep link / pop view 同样异步加载。

### 状态栏启动进度条

- app-load.svelte.ts：AppLoadStore（start/done/isLoading），独立于 navStore 的纯函数 reducer 模型。
- SystemStatusBar.svelte：header 加 relative，底边内嵌 .app-loading-bar（absolute 2px 细线，var(--primary) 主题色，indeterminate 滑动动画，不占布局高度）。
- prefers-reduced-motion 适配。

### 验证

- `pnpm fmt`（284 文件）、`pnpm check`（0 错误）、`pnpm test:unit`（238 全过）、`pnpm build` 成功。
- Playwright E2E：进度条 CSS 规则（absolute/2px/background）+ header 高度不变 + 慢速网络下进度条 108 次出现确认链路生效。

## 主题应用（自定义 primary 色相 + 桌面背景）（2026-07-24）

引入「主题」系统应用，支持自定义主题色相（亮度锁定）和桌面背景（4 种类型）。

### app.css 重构（计算式）

- 引入 `--primary-h` 唯一运行时旋钮，橙红系变量（primary/chart-*/sidebar-primary）改为基于它的 calc 计算式。
- L/C 字面量固定（锁定亮度 = 可访问性保证），仅色相旋转。
- calc 偏移保留 chart 间约 6° 色相微差（设计精度零误差还原）。

### 两个独立 service

- themeService（`builtin/theme/service.svelte.ts`）：hue 状态 + setProperty('--primary-h') 注入 + gaubee:os:theme 持久化。
- desktopService（`builtin/desktop/service.svelte.ts`）：background 状态 + gaubee:os:desktop 持久化，5 种背景类型（默认/纯色/渐变/图片/SVG 模板）。

### 主题应用（独立路由 /app/theme）

- ThemeView：色相滑块（彩虹渐变直观呈现）+ 预设色板 + 桌面背景类型切换（Tabs）。
- 实时预览：滑块拖动即时全 OS 换色。

### SVG 动态壁纸模板（`builtin/theme/svg-templates.ts`）

- 3 个内置模板（极光/网格/波浪），通过 var(--primary-h) 引用主题色，支持 SVG animation（脉动/流动）。

### 桌面背景渲染（`builtin/desktop/background-render.ts`）

- backgroundToCss：DesktopBackground → 内联 CSS。纯色/渐变用 oklch(L C hue)（L/C 锁定）；SVG 用 data URL 内联。

### 验证

- check 0 错误、238 单测全过、build 成功。
- Playwright：--primary-h 注入（16.935→250）+ chart calc 计算式 + 纯色桌面背景 oklch(0.514 0.222 200) + 持久化恢复 全部通过。

## GithubApp v3：列表页 + 详情页导航架构（2026-07-23）

GithubApp 从「单仓库 4-Tab 控制台」升级为「列表页 + 详情页导航架构」，支持多仓库浏览、收藏、搜索、Issues。

### 核心决策

| 维度     | 决策                                                            |
| -------- | --------------------------------------------------------------- |
| 导航模式 | main 区 tabView + 单组件 pathname 二级分发（参考 AppStoreView） |
| 区域     | defaultArea 从 bottom 改 main，去掉 hiddenFromNav（主屏应用）   |
| 编辑策略 | 扩展 EditorView 支持任意路径（raw 模式，复用 CodeMirror）       |
| issues   | 仓库内列表 + 站内搜索（searchIssues 限定 repo）                 |
| 收藏     | 本地 meta-store（v4 新增 repo_favorites store）                 |
| README   | hosted-git-info fromUrl + info.file 重写相对路径为 raw URL      |

### 路由

```
/app/github                       → 列表页（聚合卡片）
/app/github/repo/{owner}/{repo}   → 仓库详情页（5 Tab）
/app/github/list/{type}           → 分页列表（展开全部）
/app/github-edit/{owner}/{repo}/{...path} → 任意文件编辑（EditorView raw 模式，归属 writer）
```

### 文件树 BUG 修复

旧实现 `{#each [...expanded].sort() as dir}` 按路径字符串字典序遍历扁平 Set，子目录渲染到列表末尾。改为递归组件 RepoFileTree，子目录渲染在父目录 DOM 内部，缩进自然产生。

### 列表页（RepoListView）

聚合卡片：收藏（本地，置顶）+ 我的仓库（listUserRepos）+ 各 org 仓库（listUserOrgs → listOrgRepos）。每卡片限 3 个，支持「展开全部」进入分页列表。顶部搜索框（searchRepos，登录时限定 user:{login}）。

### 详情页（RepoDetailView）

元数据栏（owner/repo + 收藏星标 + 仓库统计 + GitHub 外链 + 仓库快速搜索）+ 5 Tab：

- 文件：递归文件树 + README 渲染（默认），点击文件 → FilePreviewDialog
- 历史：listCommits REST API
- 变更：仅主仓库（vfsStore dirty + gitService.commit）
- Issues：listIssues + 站内搜索（searchIssues），详情 IssueDetailDialog
- 日志：activityLog 过滤当前 repo

### Worker 白名单扩展

从单一 `repos/` 前缀扩展为白名单数组：`repos/`、`user/repos`、`user/orgs`、`users/`、`orgs/`、`search/repositories`、`search/issues`。保持写操作守卫（无 token 拒绝）。

### EditorView raw 模式

新增 `/app/github-edit` 路由解析（target.kind: 'raw'），无 frontmatter 解析/序列化，无发表按钮。可写判定：仅主仓库（owner===OWNER && repo===REPO）允许写。只读仓库显示提示。

### 死循环修复

RepoDetailView 的 $effect 调用 loadAll → loadDir 同步读+写 loadingDirs state，被 effect 追踪为依赖导致死循环。修复：用 untrack 包裹 loadAll 调用。

### 验证

- 类型检查 0 错误；277 单测全过（含新增 9 个 repo-api 单测 + 3 个 GithubView 分发器测试）；build 成功。

### 走查修复（2026-07-26）

agent-browser 双端走查（手机 390x844 / 平板 834x1194 / 桌面 1280）发现并修复：

- **收藏图标冲突**：收藏用 StarIcon 与 GitHub star 数统计混淆，改用 TagIcon（标签语义）。
- **GithubApp 桌面不可见**：DEFAULT_HIDDEN 硬编码 "github"（bottom 区遗留），导致去掉 hiddenFromNav 后仍不在桌面网格。从 DEFAULT_HIDDEN 移除 github + 桌面布局 schema 版本迁移（v1→v2，持久化数据补充 github）。
- **详情页文件树 grid 溢出**：`md:grid-cols-[minmax(0,280px)_1fr]` 第一列被 `1fr` 压成 0px（平板），且移动端单列时子元素无 `min-w-0` 被内容撑到 1389px 溢出视口。修复：`minmax(200px,280px)` 保底 + grid 容器及子元素加 `min-w-0` + README `overflow-hidden break-words`。
- **搜索框移动端过宽**：placeholder 缩短 + `w-32 sm:w-56`。

## 路由重构：URL-first 渲染 + NotFound 中间件（2026-07-26）

### 问题本质

「任务栏（mainTabs）决定渲染」与「URL 是一等公民」冲突：直接访问应用 URL 时 mainTabs 为空 → 白屏（靠 bootstrap 补丁勉强修复）；路径匹配不到任何 view 时静默落桌面，无 404。

### 方向一：URL-first 渲染解耦

渲染决策纯 URL 驱动，不查 mainTabs：

- **resolveMainView（resolver.ts）**：统一视图解析器。路由域反查 → tabView / deepLink 前缀匹配 / not-found。纯函数，不依赖任务栏状态。
- **AreaOutlet 改造**：main 区用 `resolveMainView` 替代 `activeTabIdForLocation(loc, tabIdsInArea)`。activeTabId 只看 URL；deepLinkLoader 从 resolution 派生；tabView 浮层渲染条件 `inThisArea = tabIdsInArea.includes || activeTabId === tabId`（直接访问的应用也能渲染）。
- **syncTabsFromUrlPlugin（controller.ts）**：新增 behavior plugin，每次 transition 后把 main location 命中的 tabView 应用自动加入 mainTabs（系统性取代 bootstrap 补丁，覆盖运行时导航）。
- **sanitizeMainLocation 改造**：移除 mainTabs 白名单清洗（URL-first：合法性交给 resolveMainView 判断，无效 URL 走 NotFound）。
- **删除 bootstrap 深链接拉起补丁**（被 syncTabsFromUrlPlugin 取代）。

### 方向二：NotFound 中间件链

错误链接优雅处理，应用可自定义接管：

- **not-found-registry.ts**：NotFound 处理器注册表 + 中间件链。`resolveNotFound(path)` 按归属应用优先 → 全局 → 默认 render 执行。handler 可返回 redirect（重定向）/ render（默认 404）/ pass（放行）。
- **NotFoundView.svelte**：系统默认 404 页（404 + 错误路径 + 双按钮：回到应用首页[若路由域可推断归属] / 回到桌面）。
- **AreaOutlet 集成**：resolveMainView 返回 not-found 时，跑中间件链；redirect 触发导航，否则渲染 NotFoundView。桌面判定 `isNotFound` 排除，`/` 路径优先显示桌面。

### 验证

- 类型检查 0 错误；308 单测全过（新增 resolver 6 + not-found-registry 7）；build 成功。
- agent-browser 走查：① 直接访问 `/app/github/repo/Gaubee/gaubee.com` → 详情页正常 ② `/app/nonexistent` → 404 + 回到桌面 ③ 桌面 openApp + 列表页 → 正常无回归。

## Token 架构调整：前端直连 GitHub API（2026-07-27）

### 问题

原架构：所有 GitHub API 走 CF Worker 代理（token 在 httpOnly cookie）。前端拿不到 token，每次 API 消耗 Worker 额度，Worker 白名单成维护负担。

### 新架构（前端直连）

- token 存前端内存（`$state`，刷新需重登），非 httpOnly cookie
- `fetchGithub` 直连 `https://api.github.com`，带 `Authorization: Bearer ${token}`
- Worker 仅保留 OAuth 发起（/auth/github）+ 回调（/auth/github/callback）
- OAuth 回调改为重定向 `/#auth_token=xxx`（hash fragment，不发服务器），前端消费后清除地址栏

### 安全模型

⚠️ token 存前端内存，XSS 可读。防护要求（必须遵守）：

- 严禁第三方 JS 注入（无 CDN script、无 eval）
- 推荐在 CI 中加 CSP 检查，第三方 JS 必须白名单
- 这是 token 安全的唯一防线

### 改动

- `worker/src/index.ts`：OAuth 回调不再设 httpOnly cookie，改为重定向带 fragment；/api/proxy、/auth/me、/auth/logout 标记废弃
- `src/lib/auth/session.svelte.ts`：token 存内存 $state；fetchGithub 直连 api.github.com；refresh 用 token 直调 /user；consumeTokenFromFragment 消费回调 token
- `scripts/dev-login.sh`：改为构造 `#auth_token=xxx` URL 让浏览器消费（取代 cookie 注入）

## 类型安全路由系统重构（2026-07-27）

### 问题

旧路由方案的类型安全缺口：

- `navController.navigateMain('/app/github/repo/...')` 是裸字符串，改路径所有调用点编译期不报错
- pathname 段靠 `path.match(/.../)` 裸正则 + `match[1]`，无 schema
- query 全是 `string|null`，靠 `as` + `Number()`，`NaN` 风险
- `asView()` 用 `as unknown as` 绕开 Svelte Component 逆变
- `NotificationAction.href` 是任意 string，拼错只渲染 NotFound
- GithubView.svelte 手工正则分发列表/详情，散落在每个应用内

### 新架构（RouteContract + zod + ActivityRouter）

```
URL ─► NavController(黑盒) ─► AreaOutlet ─► <AppShell activity>
                                            └► <ActivityRouter>
                                                 └► matchRouteTree 解析 RouteContract 树
                                                      └► <View params search/>  类型安全
```

核心数据结构：

- `RouteContract`：声明式路由节点，携带 id + pattern + zod schema + component + children（无限嵌套）
- `defineRoute` / `defineActivity` / `leafRoute`：类型安全工厂
- `matchRouteTree`：纯函数解析（段数组模型 + zod parse）
- `routeRegistry`：运行时自描述（defineRoute 时自动注册 + defineActivity 时回填 absolutePattern）
- `nav.go` / `nav.goById` / `targetById` / `buildHrefById`：替代 `navigateMain(string)`
- `useParams` / `useSearch` / `useRoute`：Svelte 5 runes 风格 hooks

### 改动

**新增**（`src/lib/router/`）：

- contract.ts / define-route.ts / define-activity.ts / leaf-route.ts：类型安全工厂
- match.ts / path-pattern.ts / search.ts：纯函数解析（段数组模型）
- navigate.ts / registry.ts：导航 API + 全局注册表
- hooks.svelte.ts：useRoute/useParams/useSearch（context getter 模式保证响应式）
- ActivityRouter.svelte：Activity 内部渲染组件（按 RouteId 缓存保活）
- `__tests__/`：49 个单测（path-pattern 13 + match 12 + search 11 + navigate 9 + define-route 4）

**升级**：

- `types.ts`：AppActivity 从 `{route, view}` 改为 `{pattern, root}`；删除 asView；ViewLoader 标 @deprecated
- `AppShell.svelte`：内置 ActivityRouter，从隔离容器升级为通用范式承载者（5 个正交意图，达上限警告）
- `AreaOutlet.svelte`：resolveActivityForPath 替代 resolveMainView；按 tabId 常驻 AppShell DOM
- `nav-controller-instance.ts`：注入 NavControllerAdapter，让 nav.go/goById 委托 NavController
- `notifications/service.svelte.ts`：NotificationAction.href 改为 `to: IdTarget`（类型安全）
- `publish-helper.ts`：用 targetById 替代裸字符串 href
- 13 个应用 manifest 全部迁移到 `{pattern, root}` 结构

**删除**：

- GithubView.svelte（手工正则分发器，被 RouteContract 嵌套树取代）
- GithubView.svelte.spec.ts（被 match.test.ts 单测覆盖）
- placeholders.ts 简化为只保留 pop 浮层注册

**关键迁移范例**：

- GithubApp：root index（RepoListView）+ `repo/:owner/:repo`（RepoDetailView，带 5 字段 search schema）+ `list/:type`
- ArticlesApp：`/article/:collection/:stem` 用 zod enum 校验 collection
- RepoDetailView：props（owner/repo）→ useParams；searchParams.get('tab') as ... → useSearch（zod 已校验）

**待办（阶段 3/5，未完成）**：

- `vite-plugin-gaubee-routes`：codegen 生成 RouteId 联合类型 + RouteParamsMap（骨架已建，扫描逻辑待补）
- pop/bottom 区应用（search/notifications/terminal）统一到 ActivityRouter（当前走 AreaOutlet 旧机制）
- 删除 `ViewLoader` / `placeholders.ts` / `resolver.ts`（阶段 5 清理）

### 验证

- 类型检查 0 错误 0 警告（`pnpm check`）
- 路由单测 79/79 全过（`pnpm test:unit src/lib/router src/lib/views`）
- 8 页 dogfood 全绿（home/github-list/github-detail/articles/settings/shout/files/theme）：
  - URL-first 渲染正确（直接访问深链接可渲染）
  - 嵌套路由 params/search 解析正确
  - 跨应用跳转类型安全（NotificationAction.to）
  - 应用内/跨应用保活模型正常
- `mobile.e2e.ts` 失败 2 项为预存问题（重构前已失败，与本改动无关）

## GithubApp：history/files ref 切换 + IssueDetail 视觉精修（2026-07-27）

继路由系统重构后，集中提升 GithubApp 仓库详情页的两个核心体验。

### 一、history/files tab 的 ref 切换器（2026-07-27）

痛点：history tab 只能看默认分支的 commit 列表，files tab 只在 `?ref=` 存在时被动提示「历史版本」，体验割裂。

#### API 扩展

- `client.ts` 的 `listCommits` 补 `since`/`until` 参数（GitHub ISO 8601 时间过滤）。
- `repo-api.ts` 新增 `listBranches`/`listTags`（`GET /repos/{owner}/{repo}/{branches,tags}`）+ `BranchSummary`/`TagSummary` 类型。

#### 新组件 `RepoRefSelector.svelte`

封装 branch/tag 列表 + SHA 直跳，history tab 与 files tab 共用：

```
[main ▾]  ← 触发按钮（当前 ref + 箭头）
  ┌──────────────────────────┐
  │ 🔍 [输入 branch/tag/SHA]  │  ← 搜索框（同时过滤列表 + 接受 SHA 直跳）
  │ ── Branches ──            │
  │   main（默认分支置顶）     │
  │   dev                     │
  │ ── Tags ──                │
  │   v1.0.0                  │
  └──────────────────────────┘
```

- 数据懒加载：首次打开 Popover 时才请求 branches/tags。
- 输入 ≥7 位 hex（SHA 格式）→ 回车直接 `onSelect(sha)`（直跳 CommitDetail）。
- 否则按输入过滤 branch/tag 列表。

#### history tab 改造

- RepoRefSelector 常驻（切换 branch 触发 loadCommits）。
- 「过滤」按钮带 badge 显示激活数量，点开 Popover（author input + since/until 原生 `<input type="date">`）。
- commit 列表项重构为 GitHub 风格：横向布局，左 avatar + 中标题（粗）+ body 摘要 + author · 相对时间，右 SHA 短码。

#### files tab 改造

- 用 RepoRefSelector 替代被动提示条，常驻文件树容器头部。
- 切换 ref → `navigateSelect('files', 'ref', newRef)`；ref ≠ 默认分支时旁边显示「历史版本」badge。

### 二、IssueDetail 视觉精修（2026-07-27）

对比 GitHub 官方 issue 详情页，timeline 从「漂浮节点」升级为「卡片化 timeline + 元信息 Dialog 化」。

#### Timeline 卡片化

- issue 正文 + 评论统一为 `border rounded-lg` 卡片，header 用 `bg-muted/50` 灰条作视觉锚点，body + footer（reactions）独立分区。
- 全局左侧 2px 轴线穿过所有节点中心，头像用 `ring-2 ring-background` 遮断轴线 → 视觉上「坐」在轴线上。
- event 行用圆形彩色背景小图标（closed=紫底 / reopened=绿底 / 其它=灰底）遮断轴线。
- 标题字号 `text-base`(16px) → `text-xl`(20px) 更醒目。

#### 元信息 Dialog 化（参考用户给的 GitHub sidebar 截图）

痛点：title 下方「作者头像+名字+时间」meta 行与第一条 timeline 卡片 header 重复；labels 占两行。

新组件 `IssueMetaBar.svelte`：

- **缩略行**：title 正下方独立一行，整行可点（trigger 是 button，hover 有背景色反馈）。
  - 基础信息（永远显示）：opened 时间 · 评论数（无 meta 字段时也兜底展示，避免 title 下方视觉断层）。
  - meta 字段（有值时叠加）：assignees 叠加头像 · labels 彩色圆点 + 计数 · milestone 图标+标题。
- **Dialog**：Assignees / Labels / Milestone / Participants（从 events.actor 聚合）/ 创建时间 / 评论数 / GitHub 链接。
  - 无值字段显示占位（No assignees / No milestone），保持结构完整。

#### API 扩展

`IssueDetail` 补 `assignees: Array<{login, avatar_url}>` + `milestone: {title, html_url?} | null`，`toIssueDetail` 透传。

#### 底部评论编辑器

加左侧当前用户头像（`size-7 ring-2 ring-background`，与 timeline 风格对齐）。

### 验证

- 类型检查 0 错误 0 警告。
- issue-api 单测 13/13 全过（补 getIssue 的 assignees/milestone 投影测试）。
- Playwright DOM 验证：
  - 标题 text-xl(20px) ✅、卡片 count=6 ✅、header bg-muted/50 ✅、左侧轴线渲染 ✅、event 圆形彩色图标 ✅、底部编辑器头像 ✅
  - IssueMetaBar 触发文本正确：空 meta = `opened 28 天前 · 5 详情`，有 labels = `opened 2 天前 · 3 · 2 labels 详情`
  - Dialog 6 区块全过（Assignees/Labels/Milestone/Participants/时间/GitHub 链接）

## GithubApp：加载状态机抽象（2026-07-28）

### 问题

GithubApp 所有视图各自手写 `loading + error + data` 三元组（15+ 处重复），仅覆盖 3 种状态，缺失全部中间态：

- 切换 issue/commit SHA 时清空旧数据闪烁（无 refreshing 态）。
- 网络抖动失败时 `data = []` 清空已加载数据（无 stale-error 态）。
- 静默失败的资源（repoInfo/changes/events）异常不可观测。
- 竞态防护（searchSeq）、去重（inFlight）散落各处无统一收口。
- 错误/空态视觉不一致（padding、图标、role=alert 各异）。

### 新架构：createResource + AsyncBoundary（8 态拓扑）

升级到 8 种拓扑状态：idle/loading/refreshing/success/empty/error/stale-error。核心是 `refreshing`（背景刷新保留旧数据）和 `stale-error`（刷新失败保留旧数据 + 错误条）。

```
src/lib/apps/installable/github/state/
├── status.ts                  状态机派生纯函数（server project 可测）
├── resource.svelte.ts         createResource runes 工厂（内置 seq 竞态/silent/isEmpty/setData）
├── AsyncBoundary.svelte       状态机渲染边界（ReadonlyResource<out T> 协变接口）
├── EmptyState / ErrorState / RefreshIndicator   统一占位组件
└── index.ts
```

### 迁移的视图（6 个）

- `CommitDetailPanel`：commit 单值资源，切换 SHA 时 refreshing 保留旧内容。
- `RepoFileContent`：文件内容资源，媒体短路（reset 跳过 loading）。
- `RepoRefSelector`：branches/tags 懒加载（silent 静默失败）。
- `IssueContentPanel`：issue/comments/events 三路并发，评论 CRUD 用 setData。
- `RepoDetailView`：repoInfo(commits/issues/issueCounts/repoSearch/changes) 6 路并发。
- `RepoListView`：search 用 createResource（替代手写 searchSeq 竞态）。

### 不迁移（形态不匹配）

- 文件树 `loadingDirs`（多路增量加载）、listCache 缓存层（分页/增量渲染）、activities（本地派生无网络）。

### 验证

- 类型检查 0 错误 0 警告。
- state 抽象层单测 29/29 全过（status 派生 13 + resource runes 行为 16）。
- 前端走查（agent-browser）：列表页/详情页/历史 Tab/commit 详情/Issues Tab/issue 详情/搜索/ref 选择器全部正常渲染，无白屏无错误。

## Markdown 正文链接样式统一（2026-07-28）

文章（articles）/说说（events）正文里的 `<a>` 链接之前走 marked 默认渲染（裸 `<a href>`），无外链标识、无内链拦截。统一为外链/内链两套行为。

### 决策

| 维度       | 决策                                                                        |
| ---------- | --------------------------------------------------------------------------- |
| 外链视觉   | 尾部 external-link 图标（CSS `::after` + mask，DOM 零增节点，SSG 同步生效） |
| 外链行为   | `target=_blank` + `rel="noopener noreferrer"`                               |
| 内链判定   | 仅站内绝对路径（`/` 开头，排除 `//host`）                                   |
| 内链行为   | click 委托拦截 → SPA 应用内导航（修饰键/中键放过走原生）                    |
| SSG 一致性 | `render.ts` 同步处理，SEO 产物与客户端一致                                  |

### 改动

- 新建 `src/lib/markdown/link.ts`：`classifyLink`（external/internal/anchor/other）+ `renderLinkTag`（共享纯函数，客户端 + SSG 复用，XSS 转义）。
- `MarkdownViewer.svelte`：加 `renderer.link` + 容器 click 委托（`a[data-internal-link]` → `navigateMain`，`role=presentation`）。
- `render.ts`：SSG 加 `renderer.link`。
- `app.css`：`.md-link-external::after` 用 mask + currentColor 渲染图标（自动跟随暗色/hover），`.shout-markdown a` 补基础链接样式。
- 单测 12/12 全过（分类边界 + XSS 转义）。

## 渲染 bug 修复：应用市场 + 文件编辑器空白（2026-07-28）

修复两个「页面不渲染内容」的 bug，均为类型安全路由系统重构遗留问题。

### Bug 1：`/app/store` 应用市场空白

**根因**：`app-store` 是 `hiddenFromNav:true` 且唯一 activity 是 entry activity，AreaOutlet 三层渲染全部排除它（entry 浮层过滤 hiddenFromNav；deep-link 层要求 `!isEntry`；desktop/notfound 不满足）。

**修复**（`AreaOutlet.svelte`）：放宽 `nonEntryActive` 判定，hiddenFromNav 应用的 entry activity 也走 deep-link 层。一并修复同类应用（account/notifications/search）。

### Bug 2：`/app/github-edit/...` 与 `/app/editor/...` 编辑器空白

**根因**：`leafRoute`（index route，pattern `""` 无 children）无法匹配多段深路径。剥前缀后剩余段非空 → `matchChain` no-match → 渲染空 div。路由库不支持 splat。

**修复**（迁移到 search query，与 `github.repo.detail` 既定模式一致）：

- `leaf-route.ts`：增强 `leafRoute` 支持可选 search schema。
- `writer.ts`：`/app/editor`（collection/stem）和 `/app/github-edit`（owner/repo/file）都加 search schema。
- `EditorView.svelte`：`target` 从正则解析 pathname 改为 `useSearch()` 取参。
- 调用方更新：`FilesView`（3 处）、`WriterView`、`RepoFileContent`、SSG `+page.svelte`。

### 验证

- 类型检查 0 错误 0 警告；单元测试仅预存 `shell.test.ts` 环境噪声失败（无关）。
- agent-browser 走查：`/app/store` 渲染完整应用列表；`/app/github-edit?...&file=README.md` CodeMirror 加载 README.md 完整内容。

### Bug 3：`/app/store/writer` 应用详情页空白（2026-07-28）

**根因**：与前两个 bug 同源（路由重构遗留）。`AppStoreView` 用组件内 pathname 正则（`/^\/app\/store\/(.+)$/`）二级分发列表/详情，但 `app-store` 的 activity root 是 `leafRoute`（index route），`/app/store/writer` 剥前缀后剩余段非空 → no-match → 组件根本没加载。

**修复**（迁移到嵌套子路由，与 `github.repo.detail` 范式一致）：

- `app-store.ts`：`leafRoute` → `defineRoute`，root index（列表）+ child `:appId`（详情）。
- `AppStoreView`：去掉正则分发，只保留列表渲染。
- `AppStoreDetailView`：从 prop `appId` 改为 `useParams<{ appId: string }>()` 取参。

### Bug 4：`/tags/{tag}` 标签筛选页空白（2026-07-28，全面走查发现）

**根因**：与前三个 bug 同源。`TagsView` 用组件内 pathname 正则（`/^\/tags\/(.+)$/`）分发标签云/筛选，但 `/tags` 的 activity root 是 `leafRoute`（index route），`/tags/javascript` 剥前缀后剩余段非空 → no-match → 空白。影响面比前三个更广：TagsWidget（桌面默认 widget）、标签云自身点击、markdown 内链均可触发。

**修复**（与 app-store 范式一致）：

- `articles.ts`：`/tags` 的 `leafRoute` → `defineRoute`，root index（标签云）+ child `:tag`（筛选）。
- `TagsView`：去掉 pathname 正则，用 `useParams<{ tag }>()` 区分两种视图（index 返回 undefined，child 返回 tag）。

### 全面走查结论（2026-07-28）

对全部 13 个应用逐一排查「`leafRoute` + 组件内 pathname 正则分发」的系统性 bug 模式：

- **已修复**：app-store、writer(editor/github-edit)、tags 共 4 处。
- **安全确认**：articles（详情走 defineRoute）、shout、settings、theme、files、search、notifications、account、desktop、terminal、github（defineRoute + children）——均不做 pathname 子路径正则分发。
- **风险（有兜底，非渲染 bug）**：deepLinks 死字段（未落地，建议清理）；NotificationsView 消费 localStorage 持久化 routeId（失效时跳桌面兜底）；markdown 内链 href 无白名单（错误路径走 NotFound 兜底）。

## GithubEditor 工作区交互重构（2026-08-02）

一次性交付三块能力：图片上传闭环 + 文件树操作升级 + 变更页升级。按「底层 → 抽象层 → UI 层」自下而上改造。

### 关键技术修正

探索结论曾以为 GitHub Trees API 的 `content` 字段支持 base64——**错误**。Trees API 的 tree 项 `content` 只接受 raw UTF-8 文本；提交二进制（图片）必须先用 Blobs API（`POST /git/blobs {content, encoding:"base64"}`）建 blob 拿 sha，再在 tree item 里只传 `sha`（不带 content）。这是方案 B（VFS commit 二进制）的核心。

### 阶段 1：打通 VFS 二进制（`src/lib/github/client.ts`）

- `StagedChange` 加 `encoding?: "utf-8" | "base64"`（默认 utf-8，向后兼容）。
- 新增 `createBlob(content, encoding, opts)`：`POST /git/blobs` → 返回 blob sha。
- `commitChanges` 改 tree 构造：先并发为 base64 条目建 blob 拿 sha，再合并进 tree items（带 sha 不带 content）；utf-8 走原逻辑。文本 + 图片可合并在同一个 commit。

### 阶段 2：EditorVfs + meta-store 二进制支持

- `EditorFileMeta`（`meta-store.ts`）加 `encoding?: "utf-8" | "base64"`；content 保持 string（base64 时存纯 base64，无 `data:` 前缀）。
- `editor-vfs.svelte.ts`：`writeLocal(path, content, opts?)` 透传 encoding；`commit()` 构造 StagedChange 时透传 encoding；新增 `renameLocal(old, new)`（重命名/移动，含冲突检测）+ `exists(path)`（冲突检测用）。

### 阶段 3：CodeMirror 命令式 insertText API

- `CodeMirror.svelte` 用 `<script module>` 导出 `CodeMirrorApi` 接口；新增 `api` prop（父组件创建传入，组件 onMount 时填充 `insertText`）。
- 内部用 `view.dispatch({changes, selection, scrollIntoView})` 在光标处插入，**不重载文档、不丢光标**。解决 `CommentEditor.svelte:165` 久悬 TODO（本次未改 CommentEditor）。

### 阶段 4：图片上传核心逻辑（双方案）

- 新建 `github-editor/image-upload.ts`：`fileToBase64`（剥离 data: 前缀）、`uploadImageAsAsset`（方案 A：经 Worker 单文件即时 commit）、`uploadImageToVfs`（方案 B：base64 写 local 层随 commit 提交）、`pickFirstImage`/`hasImageFiles`/`buildImageMarkdown` 辅助。属性检测替代 instanceof 避免 Node 环境报错。
- Worker `/upload/image`（`worker/src/index.ts`）：新增可选 `path`（目录前缀）+ `branch` 参数；有 path 用自定义目录，无 path 保持 `.github-issue-assets/`（**向后兼容** Issue 评论）；有 branch 时 PUT 带 `?ref=`。
- `uploadIssueImage`（`issue-api.ts`）加可选 `{path?, branch?}`（向后兼容，CommentEditor 不传仍走原逻辑）。

### 阶段 5：文件树升级为递归组件

- 新建 `github-editor/views/FileTree.svelte`：真正递归渲染（替换 EditorWorkspace 内联的简化版「根+一层」）；节点支持 draggable + drop 接收 + oncontextmenu + 内联重命名 input。
- 新建 `github-editor/file-ops.svelte.ts`：`createFileOps(vfs)` 工厂，封装 rename/remove/copy/cut/paste/moveByDrop（基于 vfs + fileClipboard）。
- 新建 `github-editor/clipboard.svelte.ts`：内存剪贴板单例（copy/cut mode）。
- 新建 `src/lib/utils/clipboard.ts`：`copyText` 封装 `navigator.clipboard.writeText`。

### 阶段 6：右键菜单 + 文件操作

- `npx shadcn-svelte add context-menu`（与 dropdown-menu 共用 bits-ui，无新依赖）。
- 新建 `github-editor/views/FileTreeContextMenu.svelte`：受控菜单（父组件管 open + target），项含重命名/复制路径/复制/剪切/粘贴（目录+剪贴板非空）/上传图片到这里（目录）/删除。

### 阶段 7+8：EditorWorkspace 接入

- 替换内联文件树为 `<FileTree>` + `<FileTreeContextMenu>`。
- 顶部工具栏加两个图片按钮：「插入图片（资产）」+「上传图片到仓库（VFS）」，各走各链路。
- 拖拽遮罩分流：拖到 fileTree 区域 → VFS 上传（遮罩提示「随下次提交 commit」）；拖到 code-editor 区域 → 资产上传（遮罩提示「即时插入链接」）。drop 事件按 dataTransfer.files 类型分流。
- 编辑器区域支持 paste 上传图片（资产方案）。
- 变更 tab：每项 hover 显示「定位到 fileTree」+「discard 撤销此文件修改」按钮。

### 阶段 9：验证

- 类型检查 **0 错误 0 警告**（`pnpm check`）。
- 单元测试新增 32 个全过：`client.test.ts` +7（createBlob、二进制+文本混合 commit、纯文本不调 createBlob）；`image-upload.test.ts` +16（fileToBase64/generateImageFilename/joinPath/buildImageMarkdown/事件提取）。
- 既有失败 `publish-helper.test.ts`（2 个）为预存问题（main 分支同样失败，route registry 未注册），与本次无关。
- `pnpm fmt` 格式化全量。

### 文件清单

```
新增:
  src/lib/apps/installable/github-editor/image-upload.ts          双方案上传逻辑
  src/lib/apps/installable/github-editor/image-upload.test.ts     16 单测
  src/lib/apps/installable/github-editor/file-ops.svelte.ts       文件操作 hooks
  src/lib/apps/installable/github-editor/clipboard.svelte.ts      内存剪贴板
  src/lib/apps/installable/github-editor/views/FileTree.svelte    递归文件树
  src/lib/apps/installable/github-editor/views/FileTreeContextMenu.svelte
  src/lib/components/ui/context-menu/*                            shadcn add
  src/lib/utils/clipboard.ts                                      copyText 封装

修改:
  src/lib/github/client.ts                       StagedChange.encoding + createBlob + commitChanges 二进制分支
  src/lib/github/client.test.ts                  +7 测试（createBlob + 混合 commit）
  src/lib/vfs/meta-store.ts                      EditorFileMeta.encoding
  src/lib/apps/installable/github-editor/editor-vfs.svelte.ts   writeLocal opts + renameLocal + exists + commit 透传
  src/lib/apps/installable/github-editor/views/EditorWorkspace.svelte  FileTree 接入 + 拖拽遮罩 + 工具栏按钮 + 变更页升级
  src/lib/editor/CodeMirror.svelte               CodeMirrorApi + insertText
  src/lib/apps/installable/github/issue-api.ts   uploadIssueImage 可选 path/branch
  worker/src/index.ts                            /upload/image 可选 path/branch
```

## 底部系统状态栏 + ICP 备案（2026-08-14）

页面底部新增跨路由常驻的系统状态栏（与顶部 SystemStatusBar 对偶），承载备案号等站点级信息。

### 改动

- 新增 `src/lib/site/site.ts`：站点级展示常量单一事实源（GitHub 源码地址 + ICP 备案号/工信部链接）。
- 新增 `src/lib/components/layout/SystemFooterBar.svelte`：
  - 视觉对齐顶栏（glass-surface 毛玻璃 + border-t + z-shell-base），高度减半（h-4.5 = 18px）。
  - 条目右对齐、分割线隔开：`GitHub | 闽ICP备17026139号-1`（均新窗口 + noopener noreferrer）。
  - iOS 安全区让位（viewport-fit=cover 下 env(safe-area-inset-bottom)）。
  - 头部注释记录未来演进（用户设想，未实现）：抽屉化（小手柄 + Sheet 向上展开）、
    方案一「数据中转站」（全站功能数据建模为类剪贴板结构，卡片化存储）、
    方案二「AI 入口」（个人 AI 助理对话，WebMCP 操作 GaubeeOS 内容）。
- SPA 布局接入：`[...path]/+layout.svelte` 在 app-workspace 之后渲染 SystemFooterBar。
- SSG 页脚（`/pages`）补备案号链接（国标要求：备案号链接工信部备案管理系统 beian.miit.gov.cn）。

### 验证

- 类型检查 0 错误 0 警告；单测 445 过（2 个 shell.test.ts 失败为预存环境噪声，已 stash 对照确认与本次无关）。
- 走查（`tests/jules-scratch/footer-bar/`）13 项全过：贴底全宽、半高（18=36/2）、右对齐、
  分割线、链接 href/target/rel、跨路由常驻、移动端贴底、SSG 页脚；亮/暗截图视觉确认。

## Docker 镜像发布通道（备案合规：国内服务器部署）（2026-08-14）

备案要求主域名指向国内服务器。新增「同一构建产物 → GHCR 镜像 → 服务器 docker compose」通道，
GitHub Pages 保留（域名 DNS 由用户自行切换）。

### 改动

- `Dockerfile`：多阶段构建（node:22-alpine + pnpm@10.22.0 install/build → nginx:alpine 托管 build/）。
  ARG VITE_AUTH_BASE 默认生产值 + 构建内防回退校验（与 CI 同逻辑）。
- `deploy/nginx.conf`：SPA/SSG 双格式兜底（`try_files $uri $uri/index.html $uri.html /index.html`）、
  server 级 no-cache（协商缓存）+ `_app/immutable` 永久缓存覆盖、raw md 显式 text/markdown、gzip。
- `docker-compose.yml`：服务器部署入口（ghcr.io/gaubee/gaubee.com:latest，PORT 默认 8080，healthcheck）。
- `.dockerignore`：排除 node_modules/.git/tests/worker 等；**严禁排除 md**（src/content 是内容本体）。
- `.github/workflows/deploy-docker.yml`：main push → buildx 构建推送 GHCR（latest + sha tag，amd64，GHA 缓存）。
- `agents.md` 部署架构段更新为双通道模型。

### 踩坑记录

- pnpm 10.x 新版 `--config.dangerouslyAllowAllBuilds` 与 `pnpm-workspace.yaml` 显式
  `onlyBuiltDependencies` 白名单互斥（ERR_PNPM_CONFIG_CONFLICT_BUILT_DEPENDENCIES）；
  容器内白名单已覆盖所需构建脚本，直接去掉 flag。
- nginx `try_files` 中间参数命中不重走 location 匹配 → no-cache 必须放 server 级而非 `.html$` location。
- GHCR 包默认 private：服务器拉取需 docker login ghcr.io（read:packages）或将 package 设 public。

### 验证

- 本地 arm64 构建 + 容器内全链路验证：SSG/SPA/深层路由全 200、备案号渲染、
  缓存头矩阵（内容 no-cache / immutable 1y）、md MIME、gzip、搜索索引可达。
- GHCR 生产镜像（amd64）拉取复验全过 + VITE_AUTH_BASE 注入抽查；包为 public 匿名可拉。

### Docker Hub 主通道（2026-08-14 追加，应对国内拉 ghcr 极慢）

- `deploy-docker.yml` 双仓库发布：GHCR（始终）+ Docker Hub（配置 `DOCKERHUB_USERNAME`/
  `DOCKERHUB_TOKEN` secrets 后启用，复用 GHA 层缓存，第二次构建秒级；未配置自动跳过）。
  踩坑：`secrets` context 不能直接用于 step `if`（Unrecognized named-value），经 job env 中转。
- `docker-compose.yml` 默认镜像切到 `docker.io/gaubee/gaubee.com:latest`（主通道），
  ghcr 备用注释保留。
- 服务器侧加速器：优先云厂商专属（阿里云 ACR 专属地址/腾讯云内网），公共兜底
  daocloud/南大（详见 agents.md 部署架构段）。

### 服务器自动拉取（1Panel，2026-08-14 追加）

- Webhook 即时（主）：1Panel 计划任务（Shell：pull 重试 + up -d）开 Webhook 触发，
  URL 配 secret `PANEL_WEBHOOK_URL`；CI 加「Notify server to pull」步骤（未配置跳过）。
- Watchtower 轮询（备）：compose 内 `profiles: [auto-update]` 可选服务，label 过滤只更
  web 容器，默认不启动；`docker compose --profile auto-update up -d` 启用。
- 验证：compose config 双模式 services 正确（默认仅 web / profile 加 watchtower）。

## 静态服务器 Rust 化：nginx → axum + tower-http（2026-08-15）

用户决策：主站容器内 nginx 换 Rust 自研（体积/自主可控）。经评估矫正：Pingora 是
代理/LB 框架（无静态文件模块），Rust 静态服务的正解是 **axum + tower-http**。

### 改动

- 新增 `static-server/`（Cargo.toml + src/main.rs，~150 行）：
  - `ServeDir`（path 穿越防护 + MIME + ETag/Last-Modified 协商缓存，全内置）
  - 两级 fallback 复刻 nginx 四级 try_files：`{path}.html`（SSG 扁平格式）→ SPA index.html
  - `CompressionLayer` gzip；middleware 缓存矩阵（默认 no-cache / `_app/immutable` 一年
    immutable / `.md` 显式 text/markdown）
  - `/healthz` 路由（scratch 镜像无 shell，探活走 HTTP）
- `Dockerfile` 三阶段重构：node 站点构建 → rust:1-alpine musl 编译（Cargo.lock 依赖层
  缓存）→ **scratch** 运行时（非 root 65532，容器内 8080）。镜像 ~15-25MB
  （nginx:alpine 的一半以下）。
- `docker-compose.yml`：容器内 8080（非 root 可绑）、去 exec healthcheck（scratch 无
  shell，注释指向 /healthz）、保留 watchtower label。
- `deploy/nginx.conf` 退役（语义逐条迁入 main.rs，文件暂留作对照）。

### auth 服务（同轮决策）

用户否决 bun runtime。auth 保持 Cloudflare Workers 部署不动（wrangler deploy 通道
保留）；容器化迁移待后续单独决策。

### 验证

- `cargo check` 通过；scratch 镜像全链路验证（SSG/SPA/缓存矩阵/md MIME/gzip/healthz）。

## GitHub Pages 部署退役（2026-08-15）

DNS 已切国内服务器（阿里云北京），国内容器（Rust scratch 版）上线并验证
（8080 /healthz 200）。Pages 通道的过渡期兜底价值消失，删除 `main.yml`；
Pages 上最后部署版本留作灾备快照（不再更新）。前端发布单通道 = docker 镜像。

## skill-graph 系统应用：技能图谱 osapp（2026-10-04）

kzf 指令：把 gaubee-skills 的技能 Graph 做成 gaubeeOS 的一个 osapp；数据静态、
由 gaubee-skills 管道维护；页面按 world-class-designer 重新设计，力导向布局
不得挤成一团；org（jixoai-labs 等）的项目必须入图。

### 改动

- 新增 `src/lib/apps/builtin/skill-graph.ts` + `src/lib/apps/views/SkillGraphView.svelte`
  （id: skill-graph，category: system，/app/skill-graph）：
  - 自绘 canvas 力导向引擎，针对「挤团」病灶的四处处方：星标层脱离弹簧系统
    （1640 条边汇入单点 = hairball 病根，改为外围确定性环带纹理）、项目按
    personal/org 角向聚簇（恒定强度锚力——锚力乘 alpha 会先于斥力死亡导致
    整图漂出画布，v3 实测）、斥力 1/d 衰减（1/d² 在工作距离弱两个数量级，
    v4 实测）+ 半径语义化碰撞力、默认只显示 usedBy>=2 的技术（长尾可开）。
  - 搜索为「邻域高亮」而非隐藏（搜索后是死路属反模式）：命中 + 一跳邻域
    常显带标签，其余压暗；过滤器为每帧拉取模式（effect 推送在 Svelte 5 下
    有同步时序问题，实测废弃）。
  - 交互：hover tooltip / 单击详情卡（毛玻璃）/ 双击取消 / 滚轮缩放 /
    过滤 chips / 复位 / 采用时间线滑杆（基线日空态文案）。
- 注册接线：`registry.ts` 四处、`AppManager.svelte.ts` SYSTEM_APP_IDS、
  `desktop-layout.svelte.ts` 版本迁移 v2→v3（老用户桌面补进 skill-graph）。
- 数据管道（gaubee-skills 仓库）：deps 抓取扩到 owner,collaborator,
  organization_member（org 项目 292 仓入档）；tech-graph 嵌入采用时间线；
  新增 sync-site-graph.ts 做 public 视图投影（私有仓节点/边整体剔除、
  usedBy 重算、发布断言零 private 节点）→ `static/skill-graph/data.json`
  （紧凑 JSON ~800KB，运行时 fetch，不进 bundle）。隐私红线：站点视图
  仅公开仓信号；本地 tech-graph.html 不变仍含私有（仅限本地）。
- `deploy-docker.yml`：服务器拉取通知双通道化（新增 WATCHTOWER_WEBHOOK_URL，
  保留 PANEL_WEBHOOK_URL；均未配则 skip）。

### 验证

- `pnpm check` 0 错 0 警；server 420 测试中 418 绿（2 失败为 main 存量，
  stash 实证与本次无关）；client 27/27 绿；`pnpm build` 绿。
- 浏览器走查（vite preview + 内置浏览器）：默认视图三簇可分不挤团、
  搜索 zod 邻域高亮正确；截图过 vision 子代理验收。
- 已知坑（记录给后人）：vite preview 的 sirv 会缓存 build 目录，重建后必须
  重启 preview；SW stale-while-revalidate 会让 reload 落后一个版本。

## json-viewer 应用 Phase 1：基础版（2026-10-06）

kzf 指令：开发 osapp jsonviewer，ZCode 做基础版，Codex 补充高级功能，目标
「高级工程师喜欢用、初级工程师零学习成本」（渐进披露）。

- 新增 `src/lib/apps/installable/json-viewer.ts` + `views/JsonViewerView.svelte` +
  `views/json-viewer/`（json-core 纯逻辑 + 递归树节点），路由 /app/json-viewer，
  category: default（默认安装可卸载）。
- 自研轻量 JSON 校验器做错误定位（新版 V8 常见错误不再给 position，引擎消息
  跨引擎不可靠）：行列精确 + 中文人话提示 + 出错行摘录；成功路径仍走 JSON.parse。
- 交互：粘贴即看树（250ms 防抖）、拖入 .json 文件（window 级命中）、示例数据、
  格式化/压缩/复制、树|预览双视图、统计条（大小/顶层类型/节点数/深度）、
  全部展开/收起、长字符串截断展开、暗色双模式 oklch 着色。
- CodeMirror 组件新增 lineNumbers/wide 可选 props（默认关，零回归）。
- AppManager 默认应用增量迁移机制（DEFAULT_APP_IDS 新增应用对老用户一次性
  补装，打标不覆盖主动卸载；修复 writeStorage 提前调用清空已安装列表的时序 bug）。
- 验证：json-core 28 + 迁移 4 单测全过，client 31/31，pnpm build exit 0；
  Playwright 走查 + vision 子代理两轮验收（首轮 4 fail 修复后 8/8 ALL PASS）。
- Phase 2（Codex）：openspec/changes/add-json-viewer-app/tasks.md（路径查询/
  转换/diff/历史/虚拟滚动/快捷键/CLI）。

### Phase 2 进度（2026-10-06）

- [x] 2.5 错误人话化：错误卡提供常见语法问题的中文修复建议，纯逻辑单测覆盖。
- [x] 2.1 路径查询：支持 JSONPath 子集、结果高亮与提取为新树。
- [x] 2.2 转换菜单：JSON/YAML、TypeScript 类型和 JSON Schema 推断。
- [x] 2.3 diff 对比：双栏 JSON 输入与键级新增/删除/修改结果。
- [x] 2.4 历史记录：localStorage 最近 10 条，空态和 Dialog 均可恢复。
- [x] 2.6 大文件虚拟滚动：超过 5000 节点切换窗口化树渲染。
- [x] 2.7 快捷键：格式化、压缩、复制、视图切换和清空均支持 Cmd/Ctrl+Shift 组合键。
- [x] 2.8 CLI：Terminal PATH 提供 json validate/format/minify，支持 stdin 和文件参数。
- [x] 2.9 自由发挥：本轮跳过额外能力，优先收敛已有功能与验收面。
- [x] 2.10：完成 Phase 2 聚焦单测（56/56）、`pnpm build`（exit 0）与桌面/390px 窄屏浏览器走查；
      另修复查询提取 `null` 值被错误回退到根 JSON 的边界问题。

### Phase 3 进度（2026-10-06）

- [x] 3.1：MoonBit 双 target RFC 8259 增量状态机、事件流、病态输入测试与经典 wasm shared-memory ptr+len ABI 已落地；Node 共享内存加载实测通过。
- [x] 3.2：Transferable Worker 桥、检查点、JS 状态机和取消/背压校验已落地。
- [x] 3.3：行模型保留 50 万行上限；新增按最近检查点二分恢复的 `readRowsIncremental` 源窗口重放，
      以及巨值字段 `readValueWindow` 受限懒读取；同步 `readRows` 行分页保持兼容。
- [x] 3.4：TanStack 窗口树、阈值/进度 UI 已落地；token 边界 Custom Highlight 尚未接入。
- [x] 3.5：完成 10/100/1024/3072MB 双谱形基准；MoonBit-wasm/native、JS fallback、JSON.parse
      分列记录耗时/RSS，3GB 两种谱形均验证 `bytes=3221225472`。浏览器主线程 Long Task、真实页面
      heap/打开耗时仍需专用 preview 性能机补测，详见 `phase3-performance.md`。
- [x] 3.6：COOP/COEP 影响评估完成，首发保持 Transferable，SAB 不随本轮部署。
- [x] 3.7：完成 Owner vision 回归修复；production preview 1.3MB 流式 e2e 验证虚拟行、`payload/items`、巨值预览和展开/收起，截图已落盘。

### Phase 3 Codex 变更记录（2026-10-06）

- 3.3 做了什么：流式行模型绑定原始 Blob；按源字节 offset 选择最近 Ctx 检查点，分块重放并只保留请求窗口；巨值通过 offset/end 读取不超过 1 MiB 的窗口。
- 为什么：碎片型输入不再要求主线程一次缓存所有行，巨值字段也不会因为预览以外的读取而整体复制。
- 初级用户为何无感：现有树组件和同步 `readRows` 接口不变，懒读取仅为大文件窗口和后续值展开提供能力。
- 3.5 基准补齐：新增 10/100/1024/3072MB 碎片型与巨值型临时文件生成器；MoonBit-wasm/native、JS fallback、JSON.parse 分列采样，native helper 用 UInt64 计算 3GB 尺寸并硬断言 `bytes=3221225472`。
- 基准边界：Node worker 记录的是分块处理峰值，不冒充浏览器主线程 Long Task；真实 preview 性能矩阵留作后续专用机任务。
- 流式树回归（2026-10-07）：Worker 分批事件曾只显示 root 行；已用 `streamVersion` 驱动行投影、延迟默认展开并接通 toolbar command。剩余 TODO：token 边界 Custom Highlight、专用 preview 性能机的 Long Task/heap 矩阵。

## 2026-12-03：gaubee-x 协作与权限

- [x] Owner 裁决 #2：gaubee-x 公开，与 gaubee.com 共用本仓库，放在 `./gaubee-x`
- [x] 将 gaubee-x 历史并入本仓库 `./gaubee-x`（subtree，保留提交历史；后续开发以此为准）
- [x] Owner 裁决 #3：桌面 OAuth scope 与 Web 一致（`repo user read:org`）
- [x] 部署 auth-server 新二进制（已验证桌面授权 scope=repo user read:org）
- [x] Owner 裁决 #4：SSG 去 hydration（`csr = dev`）+ events 媒体 island
- [x] OpenDesign 完成 gaubee-x「安静的个人命令台」重设计（`gaubee-x/design/prototype.html` + `DESIGN.md`）
- [x] NSH 落地设计系统与外壳：石墨/钴蓝主题、桌面侧栏、命令中心首页（搜索/最近/分组图标网格）、设置页、应用顶栏；cargo test 与 48 项 NSH 测试全绿
- [x] 应用面板第一轮细化：未加载空态居中（图标+说明+加载按钮），收藏/保鲜/Issues 筛选 chip 改胶囊 accent 样式（commit 012b8cb2）
- [x] Owner iOS 方向：首页 2×2 网格小组件 + 应用图标网格 + 底部固定 Dock（commit ab70e7bf）
- [x] Owner iPad/超椭圆/动画反馈：桌面改 iPad 分栏（左负一屏 + 右应用网格，去掉侧栏）、全站 squircle、transition + 按压缩放 + LayoutAnimation::SPRING（commit fb540100）
- [ ] 按设计稿继续细化各应用面板（列表行、加载脚注、剩余空态）
- [ ] 站点门禁遗留：`publish-helper.test.ts` 2 项失败（期望 `/app/account`、`/app/settings`，实际 `/`，与本次 gaubee-x 改动无关）；client project 因 Playwright chromium-1228 未安装未跑
- [x] 实施 SSG B+C（commit 4c74bad5）：`csr=dev` 去掉生产 hydration；reader island 打包 photoswipe/xvideo/xhighlight；app.html 补主题/启动屏/SW 无框架兜底
- [x] SSG 门禁：`pnpm build` 通过；文章页无 `_app/immutable/*.js` 请求；SSG E2E 11/11（含 no-JS、SW 离线、无 hydration、island 增强）
- [x] 线上验证 SSG B+C（2026-12-03 07:00 UTC）：生产 article 40.5KB、island=1、hydration JS=0；live Playwright 8/8（无 hydration/启动屏/island/video/深色/no-JS）
- [x] 修复自动更新（Owner #6 裁决：webhook 触发而非轮询）：新增 `gaubee-deploy-webhook` systemd（`GET /__deploy?token=…`）+ nginx location（`access_log off`）；移除 5 分钟 cron；compose 镜像改 `ghcr.io`；GitHub secret `PANEL_WEBHOOK_URL` 已配置
- [x] `auto-update.sh` 改为 pull 后总是 `docker compose up -d`（只靠 pull 输出会漏掉「镜像已被别的进程拉下、容器还在跑旧 ID」）；已实测把 6fe3bb23 部署上线
- [x] 修复 edge 无法 reload 的根因：`xmt.gaubee.com.conf` 的 `listen 443 ssl` 与 stream 443 冲突；改为 `18443 + proxy_protocol`，重启 edge 后 gaubee/auth/xmt/magpie 全部恢复 200/401
- [x] 自动更新端到端验证（2026-12-03 08:05 UTC）：push `e40f2cac` → CI `47062153099` 成功 → webhook 触发 → `gaubeeos` 自动重建到同 revision；线上 article 40.5KB、island=1、hydration=0；issue #6 已关闭
- [x] Owner 三项施工（2026-12-03 13:34 UTC）前两项落地：gaubee-x 加入 iOS 渐变壁纸（晨雾蓝紫 / 夜景靛蓝 + 三团柔光，AdaptiveColor 跟随明暗）；应用图标换成 Kubai Icons 彩色图标，底部玻璃底座（`GlassEffect::Regular` + 12px backdrop blur + 明暗对比补偿）；真实 macOS 截图见 `gaubee-x/tests/screens/kubai-home*.png`、`kubai-settings*.png`、`kubai-desktop-dark.png`
- [x] nshpkg 密钥与分发地基：`scripts/nshpkg-keyring.sh`（root/release/update 三把 key → `com.gaubee.x.*` 证书 → zip → AES-256-CBC/PBKDF2 加密到 `.keys/gaubee-x-nshpkg.zip.enc`，明文密钥只在临时目录）；口令仅存根目录 `.env` 的 `GAUBEE_X_NSHPKG_KEY_PASSPHRASE`；`scripts/nshpkg-publish.sh` 已用 smoke 包跑通 publish + verify
- [x] nshpkg 首个真实包：`gaubee-x/packages/llm-mem-fit`（`com.gaubee.x.llm-mem-fit` build 1）已发布并验签；`nsh test` 1/1，包 26KB；确认「一宿主 + 多包」架构
- [x] `x.gaubee.com` 已上线：NSH Rust→wasm Web 构建（5.9MB），edge 新增独立 server 块（复用 `*.gaubee.com` 证书），静态根 `/opt/sites/x.gaubee.com/index`；Playwright 线上验证 19 个应用渲染正常
- [x] Android APK：安装 SDK 35/build-tools 35.0.1/NDK 27 + OpenJDK 21；`nsh package --target android --abi arm64-v8a` 产出 22MB debug 签名 APK，已放 `https://x.gaubee.com/download/gaubee-x.apk`（sha256 f078d1a5…，apksigner v2/v3 通过）
- [x] Web 平台适配：新增 `platform/web.rs`（NSH fetch）、wasm 下禁用 Tokio runtime/chrono/SystemTime/桌面下载；`nsh package --target web` 与桌面 `cargo test` 均通过
- [x] nshpkg 宿主加载（桌面）：本地包扫描 + root 验签 + `--open-package` 独立进程/窗口（commit 08e93964）
- [ ] nshpkg 宿主加载（移动/Web）：Android 通用 MiniAppActivity、Web iframe/player

## 2026-12-04：gaubee-x Android 登录回跳

- [x] 根因：auth-server 只把 token 回跳 `http://127.0.0.1:<port>`，Android Chrome 拦截 HTTPS→HTTP 本机跳转，落地页兜底链接把 Owner 带回 gaubee.com
- [x] auth-server 新增移动端 scheme 登录：`/auth/github?scheme=gaubee-x&nonce=…`，state 编码为 `<uuid>:scheme:<scheme>:<nonce>`，回调渲染 `intent://auth?…#Intent;scheme=gaubee-x;package=com.gaubee.x;end` 落地页（自动尝试 + 可点按钮）；桌面 loopback 路径不变
- [x] gaubee-x 声明 `nsh.json schemes: ["gaubee-x"]`，APK manifest 已核实含 `VIEW`/`DEFAULT`/`BROWSABLE` + `scheme=gaubee-x`
- [x] App 端用 `next_url_scheme_open_for` 监听回跳（冷启动读 `app_url`），校验 nonce；拿到 token 后先调 `/auth/whoami` 验证 Owner，再保存并解锁（修复“任意 GitHub 账号可解锁”）
- [x] v0.1.1 APK（build 2，arm64-v8a，debug 签名）已更新到 `x.gaubee.com/download/gaubee-x.apk` 与 GitHub Release `gaubee-x-v0.1.1`，sha256 `657a0e3351b37e261f7d236a77a305da7dad33e6fe30c39a8e1c91ef20b534a5`
- [x] 验证：auth-server 29 项测试通过；`cargo test` 56 项（48 单元 + 8 无头 UI）通过；线上 `/auth/github?scheme=…` 302、非法 scheme 400、回调错误落地页含 intent URL

## 2026-12-04：gaubee-x 返回手势与过渡

- [x] Owner 反馈（#5，02:50 UTC）：打开应用后返回手势会关闭整个 App；动画距离 iOS 体验仍远
- [x] Android 返回接入 `on_back_press`：有应用页时消费返回并回首页，首页才交给系统退出；新增无头 UI 回归 `back_from_app_returns_home`（4/4 通过）
- [x] 应用页进出过渡改为 create 缩放淡入（EaseOut 240ms）/ delete 淡出（EaseIn 140ms）/ update 弹簧（damping 0.9，300ms），替换单一 `LayoutAnimation::SPRING`
- [x] v0.1.2 APK（build 3，arm64-v8a，debug 签名）已发布到 `x.gaubee.com/download/gaubee-x.apk` 与 GitHub Release `gaubee-x-v0.1.2`，sha256 `aeb1c474d9cbab738a1a61d034194c8b506e100bb8f9bb28ddc238708a200a29`
- [x] 验证：`cargo test` 57 项（49 单元 + 8 无头 UI）全过；`pnpm check` 0 error；下载站 APK sha256 与构建产物一致
- [x] Android 14+ 预测性返回：`on_back_progress` 让应用页跟手右移（22% 视口），取消时弹簧归位；v0.1.3 APK（build 4）已发布到下载站与 GitHub Release `gaubee-x-v0.1.3`，sha256 `33698b68747c66a3cc091230f1f2c4a6d268f255922b4e2a89b0d580c97b5fd3`
- [x] 应用页结构升级（v0.1.4）：首页常驻底层，应用页改为全屏 `dialog` 页面层（原生 slide 进出、`on_cancel` 处理返回），首页滚动/输入状态保留；`cargo test` 57 项全过，Web 构建部署成功；APK 已发布（sha256 `58ee4c2e577ce57fb3b60d2405404f85ef9ce1ef9957f5401e75571a095a97d4`，Release `gaubee-x-v0.1.4`）
- [x] 页面栈分层（v0.1.5）：首页/应用页成为 `nav_stack` 中独立的 `nav_page`，路由是唯一状态来源；系统返回/自定义返回都出栈，dock 只属于首页；`cargo test` 57 项全过，Web 构建部署成功；APK 已发布（sha256 `0d426bddae28ec63381be4bdd069b465114a5234b94b38624c82cc53f5044964`，Release `gaubee-x-v0.1.5`）
- [x] 视觉材质（v0.1.6）：改用真实的 iOS 26 Dusk 明暗壁纸（随系统外观切换）；卡片/导航条/输入框接入 Liquid Glass（`glassEffect` + `backdrop-filter` 半透明回退），移除根布局纯色背景；`cargo test` 57 项全过；APK 已发布（sha256 `461011d4fa8bd216b0c2656c8e084125d477e9e68e6561cd2a71fa2435c88539`，Release `gaubee-x-v0.1.6`）；Web 视觉重建因磁盘/并发构建待补
- [x] Web 登录门禁（v0.1.7）：auth-server 增加 `?origin=https://x.gaubee.com` portal 回跳与 x.gaubee.com CORS；Web 用 NSH Storage 持久化 token，锁屏强制登录，且仍由 `/auth/whoami` 验证 Gaubee Owner 身份；APK v0.1.7（sha256 `fdc90920c5b132cef75267253392e306d13473e5bbc7ea0036305476de539c81`，Release `gaubee-x-v0.1.7`）
- [x] 应用自动加载（v0.1.7）：RemoteState 面板进入即 `ensure_loaded()`，不再要求二次点「加载」；保留失败重试按钮
- [x] X 应用聚合（v0.1.7）：搜索/作者榜/收藏交叉合并为一个「X 动态」应用 + 内部分区 tabs，首页不再各占一格
- [x] Android 下载落盘（v0.1.8）：下载完成经纯 JNI `MediaStore.Downloads` 发布到公共 `Download/gaubee-x/`（API 29+），UI 显示 `下载/gaubee-x/<文件名>`；Android 10 以下保留应用内暂存并明确提示；NSH 全系升级 0.8.1；APK v0.1.8（sha256 `2e5ddd30dbccd086cc0b2d02efe14716b740f8c1f7ba0c8e408a1eadf7da8248`，Release `gaubee-x-v0.1.8`）；真机 API 33 自检落盘 + MediaStore 行验证
- [x] 更新中心 UI（v0.1.9）：新增 `UpdateState`（Idle/Checking/UpToDate/Available/Failed）与首页玻璃横条 + 设置页“关于”状态行；Android 打开 gh-proxy APK 下载、桌面打开发布页、Web 不展示；支持“稍后”/重试/手动检查；移除 v0.1.8 临时 `gaubee-x://selftest` 自检入口；APK v0.1.9（sha256 `206acea6bb69c80f37db5456980cd0f4be8bedb05920e6c84a78bfc722b08ed9`，Release `gaubee-x-v0.1.9`），Web 已部署，真机 API 33 安装启动正常
- [x] UI 细节（v0.1.10，issue #7）：暗色玻璃反转为 brightness 0.8 / contrast 1.2；APK 下载/升级入口移入设置；搜索框单层玻璃；网格与 Dock 图标 44px；Dock 去 label；Tabs 玻璃分段；首页去掉命令中心/全部应用/底部说明；APK v0.1.10（sha256 `7567013eecd339d7d8f661b7644e3e051ecf188575d2c008bb85cd0082619b8d`，Release `gaubee-x-v0.1.10`），Web 已部署，真机 API 33 安装启动正常
- [x] 登录体验（v0.1.11，issue #7 第 8/9 条）：验证账号期间隐藏登录按钮改 loading；Web 授权同标签跳转 + 清 fragment；APK v0.1.11（sha256 `500a5b9a447cf06795dde498dcbc3edc71674b0dcc464d7fd216b65e4ecb1473`，Release `gaubee-x-v0.1.11`），Web 已部署，真机 API 33 安装启动正常
- [x] 首页清理与压缩（v0.1.12，issue #7 收尾）：移除首页右上角设置入口；x.gaubee.com 启用 gzip（wasm 4.49MB→1.68MB，HTML 4.3KB→1.3KB），仓库 `deploy/x.gaubee.com.conf` 同步；APK v0.1.12（sha256 `3fa6751baeaa33d0030e89058a1a7ecc4a645b3e4f9c6b010335e2c3ad8b06d3`，Release `gaubee-x-v0.1.12`），Web 已部署，真机 API 33 安装启动正常
- [x] 收藏分区迁入「周流」「速览」（v0.1.13，build 14）：gaubee-x 收藏应用新增 star-flow-weekly（7/30/90 天按策展分类聚合）与 star-readme（GitHub README API，base64 忽略换行 + 4000 字截断）；同时修复 Web `today_ymd` 从 1970 起算导致时间线/漂移/周流向窗口错误（改用 js-sys）；APK v0.1.13（sha256 `1c5c79777af4065741ef4a5c720b6fb79a2a1c597eb6d5cbcf491f59f32f4dae`，Release `gaubee-x-v0.1.13`），Web 已部署并验证 7 天新增 16 个与 README 拉取，真机 API 33 安装启动正常
- [x] GitHub 编辑 v1（v0.1.14，build 15）：gaubee-x 新增「GitHub 编辑」应用，共用已选仓库，按路径读取 Contents API（带 blob sha）→ 编辑 → 提交；PUT 走 Bearer + GitHub 媒体类型，成功后显示短 sha 与提交链接；无头测试覆盖读取、编辑与 PUT 请求体（旧 sha、base64 正文、提交说明）；APK v0.1.14（sha256 `23c5c39192d7e83228b4d1cdacd8f69500db6c7ba076f4aa0121f6335c6bb71a`，Release `gaubee-x-v0.1.14`），Web 已部署并用真实 GitHub 登录读取 README 成功，真机 API 33 安装启动正常
- [x] GitHub 编辑文件选择器 v2（v0.1.15，build 16）：gaubee-x 编辑面板新增可展开「浏览文件」，复用已选仓库从根目录加载 Contents API，目录逐层进入并支持父级返回，点文件自动填入路径并触发读取；只读文件树，未选仓库/未登录只提示不发请求，加载/失败/空目录有文案且请求期间防重复；engine 新增目录优先排序与父目录纯函数并补单测；无头测试覆盖未选仓库提示与进入 src 读取 main.ts；不含新建/删除/图片上传/分支切换；APK v0.1.15（sha256 `d8c3c2b917e511aeb2ab39a1f896e949963b50130c673810605b06a950f11466`，Release `gaubee-x-v0.1.15`），Web 已部署并用真实 GitHub 登录从根目录进入 src 读取 app.html 成功，真机 API 33 安装启动正常
- [ ] 下一步：gaubee.com 剩余工具继续迁到 gaubee-x（GitHub 编辑文件选择器与终端已完成，完整编辑器/新建删除待做），gaubee.com 收敛为内容站；桌面自动安装包、iOS 转场与 nshpkg 移动/Web 宿主继续推进

## 2026-12-05：gaubee-x 终端应用命令面板

- [x] v0.1.16（build 17）新增「终端」应用（Group::Tools）：三端同构的应用命令面板，明确不是系统 shell；命令集 help / clear / repo / use / ls / cat / readme / json format|minify，其中 ls 复用 Contents API 与 sorted_entries（目录在前、显示类型与大小），cat 复用带 sha 读取并截断 4000 字，readme 走 README API，json 本地 serde_json；use 同时更新共享 Arc 槽与 github_selected；未登录/未选仓库只提示不发请求；桌面线程+槽+interval、Web channel+spawn；无头测试覆盖命令序列、未选仓库提示与 use 格式校验；`cargo test` 96 项（82 单元 + 4 app + 1 lock + 9 工具应用）全过，`cargo check --all-targets` 与 `cargo check --target wasm32-unknown-unknown --lib` 通过；APK v0.1.16（sha256 `1049d0a2561993c6e2374db75a4b719fb10f3d11310482eacca2f8ee1775089f`，Release `gaubee-x-v0.1.16`），Web 已部署并真实登录跑通 help/use/ls/cat/readme/json，真机 API 33 安装启动正常

## 2026-12-06：gaubee-x 应用页分层与 Dock 系统层

- [x] v0.1.17（build 18）：应用页 `nav_page` 改为不透明 `theme().background`（明暗跟随主题），首页壁纸只保留在首页页内，push/pop 时应用页像实体卡片覆盖左移的首页、壁纸不再跟入应用页；Dock 从首页内容移出，提升为 `nav_stack` 同级绝对定位系统层（z_index 30，低于锁屏 50），固定在底部安全区、仅页面栈只剩首页时渲染，空白区域事件透传、保留按压反馈；新增无头测试 `dock_opens_apps_from_home`；验证 `cargo check --all-targets`、`cargo check --target wasm32-unknown-unknown --lib`、`cargo test`（97 项）全绿；macOS 截图巡检见 `gaubee-x/tests/screens/`；APK v0.1.17（sha256 `7b80f74afe30336757542f359e2d836695bd9c689cf2a32baed6053c581da8d0`，Release `gaubee-x-v0.1.17`），Web 已部署并验证系统层 Dock 与不透明应用页，真机 API 33 安装启动正常
- [x] v0.1.18（build 19）：暗色应用页玻璃对比度修复。暗色 `glass_bar` 填充由 `#0f141c` 46% 提到 `#15181f` 70%，`glass_field` 由 `#10151d` 42% 提到 `#1c2029` 62%；应用页底色改由 shell 普通视图绘制（macOS 26 `NavPage` 会让出 `.bg()`），消除暗色应用页露出系统窗口灰（#1E1E1E）、卡片与背景几乎无层次的问题；亮色/首页壁纸玻璃/Dock/锁屏/Android 半透明实底回退不变；macOS 真实截图对比 `tests/screens/after-*.png`，`cargo test` 97 项、`cargo check --all-targets` 与 wasm lib check 全绿；APK v0.1.18（sha256 `788e71513500fea2b4019c7dda017bb2769a5e175a4c653795872a5b1b3012be`，Release `gaubee-x-v0.1.18`），Web 已部署并验证暗色设置页层次，真机 API 33 安装启动正常
- [x] v0.1.19（build 20）：Android 应用页 Edge-to-edge。`page_shell` 根视图不再统一加安全区 padding，改为内容层各自避让：应用页顶栏玻璃材质铺到状态栏下（返回/标题仍按安全区下移），正文滚动区直达窗口底边、底部安全区改为正文内边距，可滚动穿过系统导航栏；首页内容保留顶部安全区，壁纸/Dock/锁屏/亮暗主题不变；APK v0.1.19（sha256 `214c8cca3482725c1bfd9b1520d63760612f7e3d4b18d315f0aa9e248b8a7a3d`，Release `gaubee-x-v0.1.19`），Web 已部署并复验，真机 API 33 亮/暗首页与应用页截图验证

## 2026-12-06：gaubee-x GitHub 编辑新建文件

- [x] v0.1.20（build 21）：GitHub 编辑新增「新建文件」模式。`EditState` 增加 `new_mode`，路径行新增「新建」按钮（`github-edit-new`，与「读取文件」并列）；点击后清空正文/sha/提交链接，写入 `loaded_path`/`loaded_repo`，默认说明 `新建 <path>`，status 提示文件已存在会失败；提交侧新建模式允许空 sha，复用 `commit_file` 的空 sha 语义（PUT 体不含 `sha`），仍校验登录/仓库/路径/内容/说明及 loaded_repo/loaded_path；成功后更新为新内容 sha、显示短 commit 与链接并退出新建模式，读取任意文件也自动退出；路径/仓库变更提示改为「请重新读取或重新新建」。无头测试扩展 `github_edit_reads_and_commits_a_file`：原读取→编辑→提交断言保留，再新建 `docs/new.md` 提交，断言第二次 PUT 无 sha、说明为 `新建 docs/new.md`、base64 正文正确、状态显示 `已新建 docs/new.md（提交 …）`；`cargo test` 97 项（82 单元 + 5 app + 1 lock + 9 工具应用）全绿，`cargo check --all-targets` 与 `cargo check --target wasm32-unknown-unknown --lib` 通过；APK v0.1.20（sha256 `a95c4ade15766b16de084c06790c98188dfa7987ed1e9322cd24c6f77cc54084`，Release `gaubee-x-v0.1.20`），Web 已部署并验证新建模式入口，真机 API 33 安装启动正常

## 2026-12-06：gaubee-x Android 应用内更新与系统栏主题

- [x] v0.1.22（build 23）：Android 更新不再跳浏览器。`UpdateState` 增加 Downloading/Ready，首页横条与设置页共用状态与动作；应用内按 GitHub 原址 → gh-proxy → ghfast → 自建镜像多路下载，`.part` + HTTP Range 断点续传，换路保留已下载字节；下载完成自动拉起系统安装器（`REQUEST_INSTALL_PACKAGES`，未授权时引导「安装未知应用」设置），APK 落在 `files/updates/` 供 FilesProvider 授权读取；新版本首次启动按 `last-version` 清理旧 APK/.part；更新检查带登录 token，避免 GitHub 未认证 API 60 次/小时限流；状态栏与 3 键导航栏前景色跟随浅色/深色主题（含跟随系统），切换立即生效；`cargo test` 115 项、`cargo check --all-targets`、Android/wasm lib check 全绿；APK v0.1.22（sha256 `e337d10d317a7941ca378742e774a0a985b7ac2f224291f60a91e250a28792e5`，Release `gaubee-x-v0.1.22`）；Android 模拟器 API 35 实测应用内下载、断点续传、Ready、未知来源引导、系统安装器更新成功与首启清理，状态栏/3 键导航栏亮暗截图验证；Web 已部署

## 2026-12-06：gaubee-x 终端滚动与帮助排版

- [x] v0.1.21（build 22）：终端 UX 修正，不扩展命令集。输出日志每次追加后自动滚到底部：`scroll()` 挂 `element_ref()`，`effect` 订阅日志后调用 `scroll_to_end(false)`，core 在下一轮布局后按真实内容高度解析为 `ScrollTo`（无定时器轮询）；`on_layout` 让首次挂载/尺寸变化也停在最新一行。`HELP` 改为每条命令单独一行、命令与说明用 `—` 分隔，窄屏换行不再依赖空格列对齐，保留全部命令与「不是系统 shell」说明。输入框 ↑/↓ 调出命令历史（相邻重复只记一条、最多 50 条），回车改用 `SubmitBehavior::Submit` 保持焦点。命令行为、异步模式、测试 id、busy 防重复与等宽字体不变。无头测试断言新 HELP 格式与长日志后的 `ScrollTo y > 0`，历史导航补纯逻辑单测；`cargo test` 98 项（83 单元 + 5 app + 1 lock + 9 工具应用）全绿，`cargo check --all-targets` 与 `cargo check --target wasm32-unknown-unknown --lib` 通过；macOS `nsh test` 真实 GitHub 连续 ls 后截图确认自动滚底、↑/↓ 历史可调出与清空，截图 `gaubee-x/tests/screens/terminal-01-help.png` / `terminal-02-ls-scrolled.png` / `terminal-03-history.png`；APK v0.1.21（sha256 `7a38dd1d5d47d057bc78c0007528609b26ba5c03f2824d9917a8ef7e1a50b681`，Release `gaubee-x-v0.1.21`），Web 已部署并验证 help 排版与 ls 自动滚底，真机 API 33 安装启动正常

## 2026-12-07：gaubee-x Android nshpkg 宿主

- [x] v0.1.23（build 24）：设置页「导入 .nshpkg」走系统 picker → 验签 → 按 app id/build 命名复制到私有 `files/packages`，列表即时刷新；点已验签包 → 应用内 `MiniAppActivity`，`NshTrust.openPackage` + `NshView.setGrantedCapabilities`（除空 network 外全关）+ `runPackage`；root/ceiling 编译期常量、包路径限定私有目录、trust store 持久化最高 build（防降级；revocation 未接线）；Web 确认无运行期包验签 API，只显示不支持提示。
- [x] 两轮对抗复核：`Capabilities::all()` 默认不含 process/fs/host/sockets 但含 network `*`/webview `*`/application/homeDir 等；宿主 ceiling 已收窄，恶意声明测试锁定 process/fs/host/network 全拒。
- [x] 验证：`cargo test` 125 项（110 单元 + 5 app + 1 lock + 9 工具应用）全绿，native/wasm/Android `cargo check --lib` 通过；模拟器 API 35 与 Pixel 4 API 33 真机完成 v0.1.21→v0.1.22→v0.1.23 应用内更新、Play Protect 扫描后安装、fixture 导入、MiniAppActivity 运行、亮/暗状态栏；Web 已部署并走查 5 项断言。
- [x] APK sha256 `953af7d1f1ef66c14cb7d22439fa4efa824914aeb0102a64886489d56983e24b`，Release `gaubee-x-v0.1.23`，镜像与 Web 已更新。
- [ ] 已知待办：sample package 顶部未避让安全区（标题贴状态栏，需包侧修）；revocation 列表未接线；坏 build 需清 trust state 才能回退；暂无删除包入口。

## 2026-12-07：gaubee-x 主应用重设计（视频下载 / GitHub，进行中）

- [x] OpenDesign 项目 `gaubee-x-main-apps` 完成高保真原型：视频空/解析/结果/下载中/保存/错误；GitHub 仓库列表/概览/文件/Issues/编辑；移动 390×844、桌面 1280×900、明暗两套；设计说明与 20 张截图在 `gaubee-x/design/main-apps/`。
- [x] 视频页改为完整状态机：链接输入、媒体摘要、档位推荐、DASH 不可用明示、进度条、保存路径与「再下一个」；不伪造暂停/取消。
- [x] GitHub 四合一：`github` 新应用，概览 / 文件 / Issues / 编辑共享当前仓库；仓库搜索、私有/Fork/归档筛选、临时仓库折叠、仓库概览 + 最近提交；桌面侧栏 + 右侧工作区，移动列表/概览切换。
- [x] 数据层：`RemoteState` 增加 generation 守卫，切换仓库时晚到的旧请求不会覆盖新上下文；文件大小按 B/KB/MB；临时仓库识别与筛选为 engine 纯函数并补单测；`human_bytes`、档位推荐补单测。
- [x] 无头测试：`cargo test` 全绿（含 GitHub 统一工作区、搜索/筛选/临时仓库折叠、视频空链接校验）；native/wasm `cargo check` 通过。
- [x] macOS 原生截图验收：视频 idle/error、GitHub 仓库/概览/文件/Issues/编辑（fixture 数据）在 `gaubee-x/tests/screens/redesign/`。
- [x] 发布：APK v0.1.24（build 25，arm64-v8a，debug 签名，sha256 `dd67915f012d53e8750037994e8c1561a055e9fa7f35d507afd54fcc4cee47e3`）已上 Release `gaubee-x-v0.1.24` 与 `https://x.gaubee.com/download/gaubee-x.apk`（镜像 sha256 已核对）；Web 已重新部署并通过线上走查（首页解锁、视频空链接校验、GitHub 605 个仓库加载、选中 `Gaubee/gaubee.com`、文件 tab 进入目录），issue #8 已回报。Pixel 4 真机已验首页、视频页与 GitHub 605 仓库列表（覆盖安装保留登录态）；选中仓库后的概览/文件走查以 Web 结果为准（设备与并行 Echo 音频测试共用，不抢占）。

## 第四阶段：报纸式内容站 Milestone B（2026-12-08，性能）

> 2026-12-13：PR #13 squash 合并（`326ef0f7`）并部署生产。本地实测：头版 br 6,718 B / gzip 8,542 B / identity 25,132 B；SW no-store、字体 30 天 SWR、immutable 1 年、ETag 304、缺失静态资产 404；static-server `cargo test` 109 项、`tests/ssg.e2e.ts` 52/52。线上复核：`/` br **6,725 B**、`/pages` br 12,149 B、`/pages/search` 15,072 B 静态页、`/api/search` 200、变体图 `image/avif` + immutable、ETag 304、缺失资产 404。

目标：首开体积与传输/缓存/图片管线；不改报纸版式、文案与 URL。

### ✅ 传输与缓存（B1）

- static-server 增开 Brotli；构建期 `.br`/`.gz` 优先，缺失才实时压缩（quality 5）。
  `/_app/immutable`、`/assets/_variants`、`/reader/chunk-*` → 一年 immutable；
  `/assets|/fonts|/reader/*|/pwa-*|/og-*` → 30 天 + SWR；`/search-index` → 10 分钟 + SWR；
  `/sw.js` → no-store；HTML 与其余 → no-cache + 弱 ETag/304（编码参与派生）。
- `scripts/ssg-compress.ts`：3836 个文件 92.3MiB → br 19.0MiB（20.6%）/ gzip 23.8MiB（25.8%）；
  Dockerfile 产物闸校验 `index.html.br` 与变体清单。
- `static-server/src/http_cache.rs` 作为策略单一事实源；Rust 测试 75 → 106 项
  （HTML 不长缓存、hashed 资产 immutable、编码变体 ETag 独立等）。

### ✅ 图片变体（B1）

- `scripts/build-image-variants.ts`：46 张引用图 × 360/720/1280 双格式（WebP q78 / AVIF q55），
  124 个变体，18.2MiB → 3.2MiB；目录段用源图 sha256 前缀，可一年 immutable。
- `render.ts` 输出 `<picture>` + srcset + sizes + 真实宽高；sizes 按实测版心
  （≤960px = 100vw-50px，其余 640px）——1x 桌面从 1280 档降到 720 档；
  文档首图 `loading=eager fetchpriority=high`，其余 lazy。0017 五图下载 376KiB → 154KiB（-59%）。

### ✅ 构建清理（B1）

- postbuild 删除 1615 个 `__data.json`（17.4MiB）；static-server 对 `__data.json` 显式 404。

### ✅ 按需搜索（B2）

- 新增 `/pages/search`（SSG，`csr=false`）：表单 GET + 状态机（idle/loading/results/empty/error）
  - 三个浏览入口 + `<noscript>` 说明；`noindex,follow` + canonical。
- `static/search.js` 只由搜索页加载：提交后 POST `/api/search`（2.5s 超时），
  首开不加载 18.7MB 静态索引、不引入 MiniSearch；href `/article/…` → `/pages/article/…`；
  结果全部 textContent 构建；`?q=` 自动检索 + replaceState 保持可分享。
- Masthead 搜索入口从 A1 占位改为真实入口；SW v8 预缓存收敛为 `/` + `/pages`，
  `?q=` 查询态不入缓存，静态资源交给 HTTP 缓存矩阵。

### ✅ 验收与实测（口径已按独立复核修正）

- `pnpm check` 0 错误；`tests/ssg.e2e.ts` 24 → **38** 条全过；Rust 109 项全过。
- 首开（preview + Playwright，PerformanceResourceTiming）：
  头版 HTML 25.2KB raw / br 6.7KB；阅读 CSS 49.3KB raw / br 9.2KB（gzip 13.7KB）；
  reading.js 5.1KB raw / br 1.9KB；搜索页索引 0 字节。
- **字体：未达 120KB 预算**（独立复核 P1-3 口径修正，实测确认）。
  预载只有 latin 23.7KB + han-common 59.2KB = **81.0KiB**，但页面实际渲染用字会
  连带拉 Bold 与 han-extra 子集（preview + PerformanceResourceTiming，1440×1000）：
  - `/`：6 片 **515.2KiB（527.6KB）**
  - `/pages/search`：5 片 **478.8KiB（490.3KB）**
  - 文章页 0017：6 片 **515.2KiB（527.6KB）**
    如实记为「未收口」，列入后续决策（han-extra 按字频再分片 / Bold 改合成 / 收紧用字表）。

### ✅ 视觉复核收尾（2026-12-08）

- **图片不再被放大到 640px**（两轮 P1）：
  ① 源图 <640px 的（0026 的 417/607）直出原图；
  ② 源图 ≥640 但**最大变体只有 360 档**的（0018/img-2 671、0023/package-json-vars 696、
  0028/show-loading 677）同样直出原图——它们此前把 360 位图拉到 640 渲染，反而更糊。
  判据改为「源图 ≥ 版心 **且** 最大变体 ≥ 版心」。渲染宽度实测：
  0026 的 417→419、607→609；三张 360-only 图 671/696/677 → 640/640/640（max-width 正确收窄），
  0017 的 5 张仍走 720 档、渲染 599px。
- **搜索页移动端热区 ≥44px**（390 实测）：返回头版 69×44；浏览入口 340×44 ×3；
  结果标题 340×44 ×2（修复前 65×14 / 54×18·27×18 / 169×24）。
- **搜索列宽 760px 居中**（修复前 1261px，摘要 80+ 汉字/行）：表单/状态/列表/kicker 均
  760px @x340（1440）；段内规则的 `margin` 简写会覆盖 `margin-inline: auto`，故该约束
  必须放在 9.5 段末。
- **文案**：搜索页说明改为「按相关度排序（同分时按发布时间倒序）」，与 `dedupe_and_page`
  的 score→date tiebreak 一致；`/pages` 浏览入口的「按时间倒序」属实，保留。
- **`li > figure`（0017「相关图片」）**：`:has(figure)` 去 marker + 去 2.4em 缩进，
  figure 640px 与正文左缘对齐（左缘 260 == 260）；208 个普通文字列表仍保留 disc marker。
- **尾斜杠归一**：`/pages/search/`（nginx 参考配置 `rewrite`）→ permanent 归一到无斜杠；
  static-server 的 `trim_matches('/')` 天然已归一。
- **单格式变体**：只有 WebP 时输出 `<source type="image/webp">`，不再整体退回原图。
- 截图（`tests/jules-scratch/screenshots/`，gitignored）：`article-desktop.png` 现在 5/5 图全部
  绘出（截图前逐屏滚动 + `await img.decode()`）；新增 `article-0018/0023/0028.png`、
  `search-empty-desktop.png`、`search-error-desktop.png`、`search-results-mobile.png`。
