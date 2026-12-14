---
name: gaubee-skills
description: kzf（Gaubee）的工作信号活档案、技能 Graph 与个人工具工坊：汇总 GitHub 星标、每日提交记录、项目依赖（新技术采用）、X (Twitter) 动态（发帖/转发/点赞/收藏）等信号，维护技能 Graph、品味画像与日报/周报/月报/年报（自动发布到 gaubee.com events）。当 kzf 问"推荐个工具/库"、"我收藏里有没有能做 X 的"、"我什么时候开始用 Y 技术的"、"我的项目栈里有什么"，要求基于他的收藏造小工具，对工具提案给出保留/否定/肯定裁决，或询问信号变更与报告时使用本 skill。
---

<!--
文件意图（正交意图清单）：
- [2026-10-03] 原始需求（kzf）："抓取我的 github star 整理成 skill；每天定时抓变更、更新 skill、出日报/周报/月报；我问你要工具时给建议；每天 CPU/磁盘空闲时造 2 个我可能用得到的小工具；从我的保留/否定中学习价值判断，持续迭代，全部沉淀到这个 skill。"
- [2026-10-03] 裁决一：否定单源命名 github-stars（未来加 X 与提交记录）；kzf 拍板定名 gaubee-skills。
- [2026-10-03] 裁决二（追加需求）：①报告（含年报）自动汇总发布到 ~/Dev/Github/gaubee.com 的 events；②每日提交记录入源，重点是 commit 用了什么新技术（依赖）→ 建立「技能 Graph」，stars、我的项目、项目依赖全部入图；③X 抓取走官方 CLI（xurl，已定）。
- [2026-10-03] 裁决三：X OAuth 回调端口不用 8080（易冲突），固定用 36000~36999 段 → `http://localhost:36080/callback`；App 凭证放 `.env`（X_APP_CLIENT_ID / X_APP_CLIENT_SECRET）。
- [2026-10-03] 裁决四：本 skill 放 `~/.agents/skills/`（跨 agent 通用），不放 ZCode 专属目录——个人基础设施默认做成 agent 无关的。
- [2026-10-05] 裁决五：本 skill 迁入 gaubee.com 仓库 `skills/gaubee-skills/`（`~/.agents/skills/gaubee-skills` 是指向仓库的软链，跨 agent 可发现性不变）。**隐私边界**：代码、写作法则、报告进仓库；含私有信号的数据（sources、本地 tech-graph、profile、feedback-log、research）与 `.env` 凭据一律放仓库外 `~/.gaubee-skills/`（`GAUBEE_SKILLS_DATA` 可覆盖），仓库 .gitignore 有双保险，绝不进 git。
- 1. 数据布局（多源分区，谁是事实源）
- 2. 数据源接入协议（源注册表 + 新源怎么加）
- 3. 技能 Graph（stars × 项目 × 依赖）
- 4. 发布到 gaubee.com（events 规范与部署链）
- 5. 工具推荐问答 playbook
- 6. 小工具工坊 playbook（每天 2 个）
- 7. 价值判断学习闭环
- 8. 自动化管道（定时任务与脚本）
-->

# gaubee-skills — 工作信号汇总 + 技能 Graph + 工具工坊

把 kzf 散落各处的「工作信号」（星标、提交记录、项目依赖、未来的 X 动态）汇总成一份活的档案：理解他的兴趣、技术与品味，回答"有什么工具可用 / 我什么时候开始用 X / 我的项目栈长什么样"，并每天提案 2 个小工具，用他的裁决持续校准。报告自动发布到他的网站。

## 1. 数据布局

**两个根**（2026-10-05 迁移裁决）：本目录（仓库内）放代码/法则/报告；**私有数据根 `~/.gaubee-skills/`**（`GAUBEE_SKILLS_DATA` 可覆盖）放一切含私有信号的产物——下表的 `data/…` 全部指 `~/.gaubee-skills/data/…`，绝不进 git。

**加密 vault（2026-10-05 跨设备方案，kzf 裁决）**：`~/.gaubee-skills/vault.enc.sqlite` 单文件 = bun:sqlite 每文件一行 AES-256-GCM 加密 blob（密钥从 .env 的 `GAUBEE_SKILLS_VAULT_KEY` scrypt 派生，零第三方依赖）。`lib.writeFileAtomic` 对 DATA 之下的写入**自动镜像加密**——写入即加密，无手动打包步骤；密文检查实证零明文泄漏。跨设备三步：①同步 vault 单文件（iCloud/Syncthing/私有 git 任选通道）＋从密码管理器取回 `.env`；②`bun scripts/vault.ts unlock` 恢复明文工作区（冷启动时 lib 导入也会自动解锁）；③照常干活，写入自动回灌 vault。`vault.ts lock` 清除明文工作区（`--keep` 保留；要"静态加密"就锁），`vault.ts status` 看状态，`vault.ts init` 生成密钥并首灌。

| 路径                                          | 是什么                                                                        | 维护方式                           |
| --------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------- |
| `data/sources/<source>/`                      | 各信号源分区（见 §2 源注册表）                                                | 各源脚本写入                       |
| `data/sources/github-stars/stars.json`        | 星标最新全量快照（该源事实源，1639 项基线）                                   | fetch 脚本写，勿手改               |
| `data/sources/github-commits/`                | 每日提交日志（history 按日 + changes 即当日提交）                             | commits-fetch 写                   |
| `data/sources/github-deps/`                   | 项目依赖快照（deps.json + history + changes 新技术首见事件）                  | deps-fetch 写                      |
| `data/taxonomy.md`                            | 策展分类法（星标分类地图）                                                    | agent 增量维护                     |
| `data/sources/github-stars/catalog.md`        | 星标全量索引（可重建，勿手改）                                                | categorize `--build-catalog`       |
| `data/tech-graph.json` / `data/tech-graph.md` | 技能 Graph（机器版/人读版）                                                   | tech-graph-build 重建，勿手改      |
| `data/tech-graph.html`                        | 技能 Graph 交互展示页（自包含，file:// 直接打开；**含私有仓信号，仅限本地**） | `build-graph-page.ts` 重建，勿手改 |
| `data/profile.md`                             | kzf 品味画像：兴趣 + 蒸馏后的价值规则                                         | agent 按裁决蒸馏更新               |
| `data/feedback-log.md`                        | 价值裁决原始日志（append-only，只加不改）                                     | agent 在 kzf 表态时追加            |
| `reports/{daily,weekly,monthly,yearly}/`      | 日报/周报/月报/年报                                                           | 定时任务生成骨架 + agent 补分析    |
| `tools/REGISTRY.md`                           | 工具提案登记簿（proposed/approved/rejected/iterated）                         | 造工具时追加，裁决时更新           |
| `tools/<YYYY-MM-DD>-<slug>/`                  | 每个提案工具一个目录（README + 源码）                                         | 工坊产出                           |

**数据约定（kzf 2026-10-04）**：条目有时间就用时间；**缺失的时间一律置 time=0（"1970-01-01"）**，排序自然最老；每类条目带 `order` 稳定序号（如 star 的收藏顺序：1 = 最早），时间缺失或同秒并列（现有 319 组）时用 order 兜底排序与指代。

## 2. 数据源接入协议

| source                             | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 抓取                              | 变更                                                                           |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------ |
| `github-stars`                     | ✅ 已上线                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `scripts/github-stars-fetch.ts`   | `scripts/github-stars-diff.ts`                                                 |
| `github-commits`                   | ✅ 已上线。认证事件流【含私有仓】：history 留全量（本地档案），**changes 是发布视图仅公开仓**（2026-10-03 隐私修复）。事件流翻页上限 5 页 ≈500 事件/天；提交明细经 compare API（before...head）补取                                                                                                                                                                                                                                                                                     | `scripts/github-commits-fetch.ts` | fetch 内直接写 changes（变更=当日提交）                                        |
| `github-deps`                      | ✅ 已上线。**仅 owner 仓库**（247 个，含私有；协作/组织仓暂不扫，列入扩展）；根 package.json，workspace 子包/Cargo 等留作扩展                                                                                                                                                                                                                                                                                                                                                           | `scripts/github-deps-fetch.ts`    | fetch 内直接写 changes（新技术首见事件）                                       |
| `x-likes`（X 发帖/转发/点赞/收藏） | ✅ 已上线，**browser 后端（默认）**：ego-browser 真实登录态抽取三条流（基线 55 条，2026-10-03），每流 3 轮视口封顶、只读、零密钥。xurl 官方通道 `--backend xurl` 为备用（已授权 @gaubeebangeel，app `kzf-agent`，但 402 credits depleted——绑卡送 $20 后可用）。历史回灌：`scripts/x-archive-import.ts`（官方 Data Archive，等归档下载）。坑：xurl 无 `get` 子命令；ego 的 nodejs 不透传自定义 env、stdin 管道会进 REPL（须 `-e`）；ego-browser 配置注入见 x-likes-browser.js 占位符约定 | `scripts/x-likes-fetch.ts`        | fetch 内直接写 changes（added=新动态，kind: posted/reposted/liked/bookmarked） |

接入新源的规约（满足即可零改动进报告管道）：

1. 分区：`data/sources/<source>/{<source>.json, history/, changes/}`。
2. 脚本：`scripts/<source>-fetch.ts`（stdout 输出 `BASELINE …` 或摘要行）+ 变更逻辑（独立 diff 脚本或 fetch 内写 changes），changes 结构对齐 `{date, added[], removed[], changed[]}`。
3. `scripts/build-report.ts` 逐源读 changes 目录，无需改代码。
4. 在上表登记状态；必要时给 taxonomy 增设板块。

## 3. 技能 Graph

stars（兴趣）、项目（我在维护的）、依赖（我在用的技术）三者入图：

```sh
bun scripts/tech-graph-build.ts     # 纯本地计算 → data/tech-graph.json + tech-graph.md
bun scripts/build-graph-page.ts     # → data/tech-graph.html 交互展示页（自包含，浏览器直接打开）
```

- 边：project —uses→ tech（meta.section 区分依赖分区）、user —uses→ project（meta.as=maintains，即"我维护的项目"）、user —stars→ repo、tech —echoes→ star（用着且收藏了 = 核心技能区）。
- 人读版内容：技术广度榜（≥2 项目使用）、新技术采用时间线（依赖首见日期）、项目技术栈、star 呼应。
- 「新技术采用」信号来自 github-deps 的 changes（依赖首见事件）；与当日提交在日报里可交叉印证。
- 回答"我什么时候开始用 X"→ 查 tech-graph.md 时间线或 deps history。

## 4. 发布到 gaubee.com

报告发布 = 在站点仓库新增 event（短评），push main 后 CI 构建镜像、1Panel 自动拉取上线（站点 `agents.md` 部署链）。

```sh
bun scripts/publish.ts <报告md> --slug <slug> --title "<标题>" --tags signals,daily
# 先 --dry 干跑确认；正式发布会自动：序号自增（如 00023.gaubee-xxx.md）+ front-matter（title/date/tags）+ 显式路径 add + 📰 中文提交 + push origin main
```

**title 规范（2026-10-06 kzf 裁决，全角冒号，事件应用「最近事件」widget 按 title 展示）**：
GitHub 日报 `GitHub 日报：2026-10-04`；X 日报 `X 日报：2026-10-05`；
GitHub 周报 `GitHub 周报：2026-09-28～2026-10-04`；GitHub 月报 `GitHub 月报：2026-09`；
GitHub 年报 `GitHub 年报：2026`。

护栏（脚本内置，勿绕过）：站点必须在 main 分支、无未提交的跟踪文件改动、不落后远端，否则中止；只 add 本次生成的单个文件。日报/周报正文写作时**不要用本机绝对路径**（会被发布到公开网站）；站内引用一律写可公开的相对描述。

**隐私红线（2026-10-03 事故教训，2026-12-14 按 owner 前缀细化）**：认证后的 GitHub 事件流包含私有仓活动。进入发布视图（changes、日报、周月年报正文、event）的内容按 owner 前缀区分：

- **`Gaubee/*` 的私有仓：连仓库名与提交数都不许出现**。写完日报要 grep 一遍：`Gaubee/<私有仓名>` 与裸仓名都不能有（注意 `blog`、`ai`、`go` 这类裸名会与普通英文词/URL 冲突，按全名匹配或人眼判断）。
- **`jixoai/*`（org）的私有仓：可写仓库名与提交数**，但代码、diff、内部文档、密钥绝不出现。
- 公开仓信号不受限。

私有仓的全量 signal 只存在于本地 `history/` 与 `tech-graph`。发布前自检：正文里出现 `Gaubee/*` 私有仓名或其工作内容即违规。基线日各源 changes 为空属预期形态（自 diff 起才有数据）。

## 5. 工具推荐问答

当 kzf 要工具/库建议（"有没有做 X 的"、"推荐个 Y"）：

1. `rg` 查 `data/taxonomy.md` 定位分类；再 `rg` 查 `data/sources/github-stars/stars.json` 拿候选全集。
2. 结合 `data/profile.md` 规则排序过滤（被否定方向降权）；用 `stale-check` 意识避开死项目（🪦 标注）。
3. 给 3-5 个候选：**名字 + 一句话 + 为什么适合这个场景 + 关键取舍**；按贴合度排序，不堆清单。
4. 涉及"我在用的技术"时优先查 `data/tech-graph.md`（广度榜 = 他的真实栈）。
5. 收藏里没有趁手的 → 明确说"这是收藏空档"，并提示可以走造工具流程补上。

红线：引用必须能在 `stars.json` / `tech-graph.json` 里验证，禁止编造收藏里不存在的项目；推荐收藏之外的项目必须显式标注"不在你的收藏里"。

## 6. 小工具工坊（2026-11-23 起：体力账本制）

产出单位从「每天 2 个工具」改为 **每天 2 点体力**，跨日不累积。体力可用于三类操作，
各计 1 点（实现见 `scripts/lib/body-ledger.ts`，账本在 `~/.gaubee-skills/tools/body-ledger.json`）：

| 操作 | 含义 |
| --- | --- |
| `create` | 新建工具 |
| `upgrade` | 升级；`merge`（多合一）/ `split`（一拆多）/ `rewrite`（换实现或换语言）都记 1 点 |
| `delete` | 下线（目录保留，登记簿标 `retired` 并注明 replacedBy） |

合并只记 1 点是刻意的：让「减少条目」和「增加条目」一样便宜。实测教训（2026-11-23）：
旧规则下攒了 96 个工具，只有 15 个真的每天在跑——**工坊没有出口，产出就变成堆积**。

### 每个工具必须有形态（form）

| form | 判定 | 出口 |
| --- | --- | --- |
| `webapp` | 只读公开数据、无私有凭据、纯前端可算 | gaubee.com 的 `/app/tools/<id>` |
| `self-hosted` | 需要私有数据/凭据/常驻进程 | 详情页给部署说明；可建 `gaubee-tool-<slug>` 仓库分发 |
| `internal` | 唯一消费者是每日维护任务本身 | **不占体力、不进登记簿**，列 `tools/INTERNAL.md` |

形态判定看源码实际行为，不看声明：`bun tools/tool-form-audit/tool-form-audit.ts` 逐个体检。
清单在 `tools/FORM-INVENTORY.md`。

### 出口与语言

- **能部署的直接部署**：`bun scripts/build-tools-data.ts` 生成 `static/tools/data/*.json` 公开投影，
  `bun scripts/build-tools-index.ts` 生成 `static/tools/index.json`；WebApp 纯前端读这两份，不发服务端请求。
- **不能部署的**：README 必须有「## 自托管部署」段落（依赖/环境变量/数据/命令），仓库名 `gaubee-tool-<slug>`。
- **语言优先 Go**：需要服务端能力、常驻进程或适合单二进制分发的工具用 Go（单二进制、静态链接，
  `CGO_ENABLED=0 go build -trimpath -ldflags="-s -w"`）。已有 TS 工具不强制重写——只在 `upgrade` 时顺带迁移。
- **升级由上游变化驱动**：工具声明 `dataNeeds`；收藏新增、仓库改名、README 大改时应触发 `upgrade`。
  检测复用现有审计工具（`rename-similarity-audit`、`stars-integrity-audit`、`report-facts-check`），不新造机制。

### 铁律（不变）

- 小而真：50 行解决一个具体痛点 > 500 行框架；零第三方依赖（bun/node 内置优先）；严格类型（无 any）。
- `README.md` 四段齐全（是什么/解决什么/怎么跑/真实示例输出），必须真实跑过一次并贴真实输出，不得遗留常驻进程。
- 新建的在 `REGISTRY.md` 追加一行状态 `proposed`，等 kzf 裁决，不催促。

## 7. 价值判断学习闭环

当 kzf 对任何产出（工具提案、命名、架构、报告形态）表态时，agent 必须依次做：

1. 若是工具：`REGISTRY.md` 状态改为 `approved` / `rejected` / `iterated`。
2. `feedback-log.md` 追加：`日期 | 对象 | 裁决 | 理由（尽量原话） | 来源场景`。
3. 能提炼可复用判断 → `profile.md`「价值规则」追加（带日期与来源）；旧规则被推翻标 `superseded by <新规则>`，不删历史。
4. 否定 ≠ 删除产物目录：保留作反例上下文。

原则：具体理由 > 泛化结论；不确定为什么否定时，记录原话待下次蒸馏，不要臆测规则。

## 8. 自动化管道

- **两段式（2026-11-17 起）**：机械步骤与判断步骤分离，机械部分收进 `scripts/daily-auto.ts`。
  - **06:00 launchd `com.kzf.gaubee-skills.daily-fetch`**：跑 `daily-auto --stage fetch`（环境自检、星标、提交、依赖、Graph、X 抓取富化封面、媒体打包发布、媒体元数据、发布硬门、译文导出）。日志 `~/.gaubee-skills/automation/launchd-fetch.log`，收据 `~/.gaubee-skills/automation/last-run-fetch.json`。
  - **06:30 ZCode 定时任务**：先跑一次 `daily-auto --stage fetch` 幂等补齐（已完成的跳过，通常几秒），再做判断类工作——taxonomy 策展、译文、日报正文、周月年报分析、工坊、发布、验收。
- **为什么执行必须在 Mac**：gh 登录态、X 的 ego-browser 会话、私有数据根、cdn-media staging 都在本机。服务器（香港）没有这些，也没有 bun/node/gh。**Owner 2026-11-17 裁决：不依赖服务器**，定时器就跑在 iMac 的 06:00 launchd 上；`deploy/server-daily-trigger.sh` 是未启用的备选方案，不要在服务器安装。
- **幂等口径（重要）**：`daily-auto` 对每个源先看 `changes/<date>.json` 在不在，在就跳过抓取。重抓会把差分窗口切成两段、破坏 X 归窗（见 §8 归窗规则），所以**不要用 `--force` 重抓当日**，除非确认要重算。
- **迟到新增要回补前一天（2026-11-21 实证）**：收藏的 `starred_at` 可能早于它第一次出现在 changes 里的日期（kinetic 与 moego 的 starred_at 是 11-19，直到 11-21 才被抓到）。日报按 `starred_at` 归属，所以这类条目属于**更早那天**：发现后要回补那一天的 `reports/daily/<date>.md` 与已发布 event（同文件原地重写，编号不动），并改「新增 N（总数 M）」。只补当天会让此后每一天的累计都差上这个数。检测用 `tools/2026-11-21-late-star-backfill`，改完用 `tools/2026-11-19-report-facts-check <date>` 复核。
- **每日 08:30 / 21:00 的旧双任务形态已合并**：08:30 主任务改为 06:30（见上），21:00 补漏任务若仍存在只应刷新数据、不重发报告。
- **手动运行**（脚本顺序即管道顺序；日常不需要手跑，用 daily-auto）：

```sh
bun scripts/github-stars-fetch.ts                       # 星标全量快照
bun scripts/github-stars-diff.ts                        # 星标变更
bun scripts/github-commits-fetch.ts                     # 当日提交日志（含 compare 明细；可加 --date YYYY-MM-DD 回填，事件流仅覆盖近 ~2 周）
bun scripts/github-deps-fetch.ts                        # 依赖全扫 + 新技术首见事件（约 250 请求）
bun scripts/x-likes-fetch.ts                            # X 动态（posts/likes/bookmarks，browser 后端，增量；新条目自动下载图片/视频，--media-backfill N / --video-backfill N 补近期）
bun scripts/x-archive-import.ts <归档data目录>           # X Data Archive 历史回灌（一次性）
bun scripts/x-media-backfill.ts                         # 历史条目正文/媒体回灌（syndication 公开接口，免登录免 yt-dlp；幂等可续跑，--limit N 试跑；--max-gb 为 staging 本地盘护栏，默认 4.5）
bun scripts/tech-graph-build.ts                         # 技能 Graph
bun scripts/build-graph-page.ts                         # 技能 Graph 交互展示页
bun scripts/sync-site-graph.ts                          # 图谱 public 视图 → gaubee.com static/skill-graph/data.json（站点 osapp 数据源；私有仓剔除+发布断言；deps 扫描含 org 后必须跑）
# sync-site-graph 之后：data.json 有变化时在站点仓库单独提交推送（git add static/skill-graph/data.json 单文件，提交信息 📊 前缀；不与日报 event 混提交）
bun scripts/github-stars-categorize.ts --suggest        # 新星标分类建议
bun scripts/github-stars-categorize.ts --build-catalog  # 重建 catalog
bun scripts/build-report.ts --weekly|--monthly|--yearly [YYYY]
bun scripts/publish.ts <报告md> --slug <slug> --title <标题> --tags a,b   # 发布（先 --dry）
```

- **日报文体（2026-10-04 kzf 裁决）**：提交部分的核心是**每条工作流一句话总结"做了什么"**——必须读 changes 里的提交消息提炼（可跨仓库归组同一工作流），仓库与数字只作辅助信息，不得只罗列"N commits"。写作法则全文（蒸馏自 jixoai.com release-blog：changelog 风格、句级法则、修订门、AI-tell 查簇）见 `references/writing.md`；定稿前跑量化门禁 `node scripts/ai-tone-metrics.mjs`（lint reports/daily/*.md，RED 清零才放行；全绿仍需过 writing.md 的 R6 朗读）。
- **报式拆分（2026-10-05 kzf 裁决）：GitHub 事件做 GitHub 日报（`github-daily-<date>`，文件 `reports/daily/<date>.md`），X 事件做 X 日报（`x-daily-<date>`，文件 `reports/daily/<date>-x.md`），两者不混；周报/月报/年报只针对 GitHub 事件（build-report 本就不读 X）。**GitHub 日报内容：星标、提交、依赖、Graph、管道状态；X 日报内容：当日 X 动态条目化（下条格式）。X 历史动态另以 `x-archive-<date>` 归档 event 承载（生成器 `scripts/x-archive-events.ts`：按本地日合并、无动态日期自然跳过、策展日报已覆盖的日期跳过、正文 x-arch-* HTML 卡片、样式在 `src/lib/styles/x-archive.css`——**内容样式归属内容自身文件，禁止进全局 app.css**，谁渲染谁导入：ShoutView + article 页）。
- **X 动态条目化（2026-10-05 kzf 裁决；2026-10-07 cdn-media Phase 3 路径契约更新）**：X 日报逐条成块——`**@作者**：中文一句话点题（英文内容翻译，中文内容精炼不歪曲）＋[原推文](https://x.com/作者/status/id)＋本地媒体`。理由：墙内读者打不开 X 链接与嵌入 iframe，媒体必须转存自己域名（实测图片均值 163KB/张、720p 视频 3–12MB/条）。图片站内绝对路径 `/cdn-media/x/YYYY-MM/…` 逐张贴（R1 路径契约：**永不写 `/x-media/`，也永不绑定存储域名**），无媒体不贴；不全文转贴推文（引述 + 链接 + 署名）。视频三条路：①时间线 DOM 拿到直链（gif）直接下；②blob 播放器 → 抽取器标 `hasVideo`，yt-dlp 兜底（软依赖，统一经 `scripts/lib/x-video-dl.ts`：2026-10-20 kzf 裁决默认 1080p、至少 720p；先落临时目录、拿到完整产物才迁入 staging，`-N 8` 并发拉段 + `.part` 续传 + 瞬时网络错误退避重试；旧 190MB 单文件护栏随分片存储退役，仅留 2GB 整体上限；x-likes-fetch 单条预算 300s——脚本在 cron 代理的 Bash 工具里前台跑、工具上限 600s，预算过大会让整次抓取被外层超时杀掉）；③历史回灌走 syndication 接口的 mp4 变体直链（免 yt-dlp，≤1080p 优先；单文件预估 >300MB 自动降一档，上限同样由 cron 时间预算决定，<720p 结果日后由 `tools/2026-10-20-video-retro-hd` 离线追平）。**视频一律分片存储（2026-10-20 kzf 裁决：「转成 m3u8 分片存储，1080p 也能上线」）**：mp4 产物经 `scripts/lib/x-hls.ts` 无损 remux 成 HLS——canonical key `cdn-media/x/YYYY-MM/<id>.m3u8` + `<id>.segNNNN.ts`（同目录扁平、playlist 相对引用段名，geo 换 base 时段随 playlist 同源解析），remux 成功即删 mp4 不双存，失败保留 mp4 走旧 `-video.mp4` 键并 WARN；`videoLocal` 指 `.m3u8`，media-meta / x-media-audit 按 `.m3u8` 键记视频元数据（`.seg*.ts` 段不单独记、freshness 跳过）；播放端 `src/lib/player/x-video.ts`：Safari 原生 HLS，其余浏览器懒加载 hls.js（MSE），`src` 仍是 `/cdn-media/x/…/<id>.m3u8` 相对路径。存量 <720p 视频用 `tools/2026-10-20-video-retro-hd` 追溯重拉切片（无增益即丢弃）。视频卡片配封面（`x-posters.ts` 产 `posterLocal`，`<video poster=…>`）。
- **X 归档卡片规范（2026-10-05 kzf 裁决 5-15，x-archive-events.ts 落地）**：①作者头像走 syndication 外链（`x-avatars.ts` → authors.json，_bigger 档，不本地化）；②原推文/@作者/正文内链接一律 `target="_blank"`，正文 URL 正则自动包裹；③硬编码译文（`translations/x-tweets.zh.json`，渐进补充）默认显示译文，切换器收进卡片行头（CSS checkbox + `~` 选择器，零 JS）；④kind 徽标用有色 lucide SVG icon（赞❤/发✎/转🔁/藏🔖），不用文字；⑤列表全文客观渲染（prose 排版对齐详情），条目头 sticky；不做高度截断；⑥视频用 `x-video.ts` action 增强：自动播放、全局单实例、静音记忆（localStorage）、触屏手势（右纵滑音量/长按 2x/横滑进度/双击±10s/连击 (n-1)×10s 累计/单击播放暂停），桌面保留原生 controls；⑦代码块围栏转 `<pre data-language>`，microlighter（CSS Custom Highlights API）按需高亮，主题 `--syntax-*` 在 x-archive.css；⑧图片限宽高（多图 240px cover / 单图 contain 360px），点击走 photoswipe。
- **归档与隐私口径（2026-10-05 kzf 两次裁决）**：①私有**仓名可以写**进日报/公开内容——私有只是前期演进阶段的暂态，架构稳定后会开放；红线只在**代码与数据**（diff、内部文档、密钥、私有数据文件）绝不进公开渠道。②X 历史动态以 `x-archive-<date>` 归档 event 承载（生成器 `scripts/x-archive-events.ts`：按本地日合并、无动态日期自然跳过、策展日报已覆盖的日期跳过、正文 x-arch-* HTML 卡片）。③内容样式归属内容自身文件（`src/lib/styles/x-archive.css`），**禁止进全局 app.css**——每个应用自管样式，谁渲染谁导入（ShoutView + article 页）。
- **媒体管道（2026-10-07 cdn-media Phase 3 裁决）**：媒体**不进主仓 git**（R6 体积红线）——抓取落点 = `cdn-media/staging/x/YYYY-MM/`（canonical key 布局），`x.json` 的 `mediaLocal`/`videoLocal`/`posterLocal` 语义冻结为 canonical media key `cdn-media/x/YYYY-MM/<file>`（不再兼任磁盘路径）。**封面必跑（2026-10-21 根因修复）**：cron 第 3 步 `x-media-backfill` 之后、第 4 步打包之前执行 `bun scripts/x-posters.ts`（syndication 取视频封面 + 补图片缺口，写 staging 并接线 `posterLocal`）——此前没有任何日常步骤产封面，`posterLocal` 只在手动跑时才有，这是「当日新视频卡片黑盒」反复出现的根因（10-21 补跑 33 条，syn 失败 0）。发布链：`media-pack --patch`（staging → 补丁卷）→ `--publish`（GitHub Releases）→ manifest 指针换代（git commit）→ **`bun scripts/media-meta.ts` 重跑（必做，2026-10-18 补漏：manifest 权威元数据落 media-meta.json，日报/归档 `<video>` 的尺寸/时长/封面角标全靠它——漏跑则当日视频裸标签黑盒、布局跳动，01841 实证）** → **HLS 追溯补渲染（2026-10-21 起）**：若 `~/.gaubee-skills/data/sources/x-likes/retro-hd-pending-render.json` 的 `days` 非空，硬门绿后执行 `bun tools/2026-10-20-video-retro-hd/video-retro-hd.ts --render-pending`（video-retro-hd 夜间批次以 `--no-render` 升级的视频，其页面引用在媒体入卷发布后才改指 .m3u8——R9 媒体可达才闭环），产物随管道产物一并提交；staging 保留期 = 发布校验通过后 7 天清理。media-pack 入卷细则（2026-10-20 HLS 落地补）：`.m3u8`/`.ts` 按规范 content_type 入 manifest（`application/vnd.apple.mpegurl`/`video/mp2t`，Safari 原生 HLS 据此识别；manifest 一经发布不可改写，所以必须在首次 HLS 入卷前就位——已就位）；`scanSource` 跳过下载器半成品（`.part`/`.ytdl`/`.part-Frag*`）不入卷并打日志（纵深防御，源头是下载助手只把完整产物迁入 staging）。正文/日报引用一律 `/cdn-media/x/…`，由 static-server cdn-base 同源分发（兼容 302 `/x-media/*` 一个版本周期后移除）。cron 的媒体红线检查 = cdn-base 缓存水位 + 远端 Releases 用量（原 4.5GB 主仓红线作废；`--max-gb` 仅护 staging 本地盘）。
- **staging 清理协议（2026-10-07 r13 P1-3 收口）**：保留期唯一执行者 = `cdn-media/tools/staging-clean.ts`——默认 dry-run 只打印将删清单，`--execute` 才真删。删除四条件（全部满足）：①文件在当前 manifest 对象集内（复用 media-pack `loadCurrentState` 三态校验）②对象所在卷已发布（current.json 指针 asset_id ≥1 且 url 非空 = 发布收据）③文件 mtime 距今超 7 天 ④位于 staging/x/ 下；任何读取/解析失败 fail-closed 不删，删除后打印收据（删除数/释放字节/剩余 staging 字节）。执行节奏：**dry-run 先行**人工核对清单 → `--execute` 需人工确认，或由 cron 周任务执行（周任务先跑 `x-media-audit --require-packed` 确认零待打包，再跑清理）。验证：`bun test cdn-media/tools/staging-clean.test.ts`。
- **日报生成前置 gate（2026-10-07 r13 P1-2）**：X 日报生成前必须 `bun tools/2026-10-05-x-media-audit/x-media-audit.ts --require-packed` 退出 0 才放行——「引用已 stage 但未入卷」对站点即 404，不带旗标的诊断模式不拦截（仍退出 0）。
- **X 内容管道统一（2026-10-09 kzf 裁决：日报卡片化 + 统一链路）**：`x.json` = 自维护原始库（归档导入与日常抓取唯一汇入点，未来升级从它重渲染）；卡片渲染层抽至 `scripts/lib/x-arch-render.ts`（归档/日报共用）。**X 日报由 `scripts/x-daily-events.ts` 生成**（--date 报告日、--run-date 默认今天；产出 reports/daily/<date>-x.md，已发布事件文件需 --force 重写。**--force 重渲染历史日期时 --run-date 必须取该报告日差分实际所在的运行日**——cron 次日报昨日，即报告日+1；对不上会 fail-closed 拒绝生成），归窗口径 = 方案 a 差分 + **存量回退**（无任何 changes 记录的基线前赞按 created_at 日窗回退，细则见脚本头）。cron 流程：抓取 → **`x-media-backfill.ts` 富化增量**（browser 时间线抽取是浅数据：正文截断/t.co 短链/媒体缺原始 URL，syndication tweet-result 补全文+展开链接+图片+mp4 直链，幂等标 synChecked）→ **翻译增量（必做，2026-10-10 kzf：不许再漏）**——`bun scripts/x-translations-export.ts` 导出未翻译块到 /tmp/x-trans/src-NN.json → Agent 自译为 out-NN.json（{id:译文}，键一一对应，保留 URL/emoji/代码，截断原文照抄截断）→ `bun scripts/x-translations-export.ts --verify` → `bun scripts/x-translations-merge.ts` → 有新增则重渲染受影响日（见下 --run-date 规则）→ 生成器 → 编者按（可选，写进 reports 文件 frontmatter 后正文开头）→ publish（**frontmatter 直通已支持**，不再双包）。归档生成器跳过 x-daily 已覆盖日期；重叠期事件（01812/01817）已删。
  - **捕捉 v2（2026-10-09 kzf 三裁决：抓全拼接 / 头像覆盖 / 捕捉原文且收割 X 译文）**：①**翻译态标记**——`x-likes-browser.js` 逐 article 检测 X 自动翻译态（候选选择器 `[data-testid="translation"]` / 按钮文本「显示原帖|Show original」，容错双检，待真机登录态实测），命中则 tweetText（X 译文）存 `xTrans`、标 `xTranslated: true`，随后点「显示原帖」展开原文再抓存 text，点击失败则 xTrans 留译文、text 置空串待富化；②**原文由富化保证**——`x-media-backfill.ts` 对带 `xTranslated` 的条目（无视 synChecked）重拉 syndication 用原文覆盖 text，富化后清 xTranslated、保留 xTrans（X 译文收割复用，后续可喂翻译管道）；③**头像 upsert**——每次 fetchSyn 成功把 user.screen_name 新增/更新进 authors.json（_bigger 档、writeFileAtomic 原子落盘，已存在以新值更新、缺失即补）；④**线程走链**——富化时扫 entities 展开链接命中同作者 status 链接即沿链收集（上/下双向都走，方向按 created_at 判 root=最早；上限 20 层、visited 防环、失败即止拿多少拼多少），产出 `entry.thread=[{id,text,created_at?}]`（最早→本条含自身，段文本剔除链内互链）；渲染器按段渲染、段间 `x-arch-thread-sep` 分隔，原推文链接仍指互动条目自身，译文对拼接全文生效；`--ids a,b,c` 强制重富化供已入库条目补线程/头像。⑤**AI 兜底**——🧵 或 n/m 标记但 entities 实体链缺失的条目，cron 时用 ego-browser 打开推文页抓全链写 entry.thread。
- **time=0 媒体路径修复（2026-10-09）**：`x-posters.ts` 兜底月从 `1970-01` 改为运行日（产生源修断）；存量 847 个 `x/1970-01/` poster 经 `tools/2026-10-09-x-time0-migration/migrate-time0.ts` 从已发布卷提取、按 x.json created_at 重算 canonical key、staging → patch/publish 重发布（gen-4，+99 卷/53.4MB），x.json 与归档事件引用全量改键，旧对象留旧卷（append-only）。
- **X 历史回灌（2026-10-05）**：`x-media-backfill.ts` 走 `cdn.syndication.twimg.com/tweet-result`（公开 CDN，token 参数必填但值任意；429 退避 15s，礼貌限速 ~3.5 QPS）。正文 t.co 换真实链接、媒体占位链接剔除；全文优先（archive/browser DOM 截断版不倒灌）。幂等：条目处理过即标 `synChecked`；网络性失败不标记下次重试；推文删除计 `unavailable`。历史总量先 `--limit` 试跑再全量；staging 累计下载到 `--max-gb` 护栏即停下载只留元数据（本地盘护栏；媒体红线本体已改为 cdn-base 缓存水位 + 远端用量）。
- 失败必须如实报告错误并停止/降级，禁止伪造成功；报告数字必须来自脚本输出。
- 基线日分支：无上一份快照时 diff 输出 `BASELINE`——日报写「基线建立」，跳过对应插入。
- 完成定义（绿门）：声称「可用」的命令当日必须实跑 exit 0；未实跑的陈述不写。
- 脚本注释与字符串里禁止出现「星号+斜杠」序列（JSDoc 提前闭合事故，2026-10-03）。
- 脚本逻辑是事实源；发现 bug 当场修复（修完跑通验证），但不改变管道语义。
