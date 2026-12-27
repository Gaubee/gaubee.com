//! 应用注册表：gaubee-x 里每个功能都是一个可枚举的「应用」。
//!
//! 与 gaubee.com 的 AppEntry 对齐（名称/摘要/图标/分组），但渲染是 NSH 原生
//! 组件，不需要路由系统。新增一个功能 = 在 `APPS` 里加一项 + 实现它的视图。
//!
//! 迁移进度（来自 gaubee.com）：
//!   [x] 视频下载（X / YouTube）
//!   [x] 收藏检索（stars-search / star-at / stale-check / star-browse / star-timeline / stars-drift / star-flow-weekly / star-readme）
//!   [x] 依赖图谱（deps-why / deps-digest / tech-adoption）
//!   [x] X 检索（x-search / x-top-authors / star-x-cross）
//!   [x] 工具类（llm-mem-fit / 终端应用命令面板）
//!   [~] GitHub 仓库浏览（仓库 / 提交 / 文件 / Issues）+ 单文件编辑 v2 + 文件树 / 终端；完整编辑器待做

/// 一个应用的静态描述。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AppDef {
    /// 稳定 id（与站点侧 tool id 对齐，便于以后共享数据投影）。
    pub id: &'static str,
    pub name: &'static str,
    pub summary: &'static str,
    /// 分组，用于首页分区。
    pub group: Group,
    /// 是否需要 GitHub 登录。
    pub needs_auth: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Group {
    Media,
    Stars,
    Deps,
    X,
    Tools,
    System,
}

impl Group {
    pub fn label(self) -> &'static str {
        match self {
            Group::Media => "媒体",
            Group::Stars => "收藏",
            Group::Deps => "依赖",
            Group::X => "X 动态",
            Group::Tools => "工具",
            Group::System => "系统",
        }
    }

    pub const ALL: [Group; 6] = [
        Group::Media,
        Group::Stars,
        Group::Deps,
        Group::X,
        Group::Tools,
        Group::System,
    ];
}

pub const APPS: &[AppDef] = &[
    AppDef {
        id: "x-video-download",
        name: "视频下载",
        summary: "粘贴 X 或 YouTube 链接，解析档位并下载。",
        group: Group::Media,
        needs_auth: false,
    },
    AppDef {
        id: "stars-search",
        name: "收藏",
        summary: "搜索、序号、保鲜、分类、时间线与兴趣漂移。",
        group: Group::Stars,
        needs_auth: false,
    },
    AppDef {
        id: "star-at",
        name: "收藏序号",
        summary: "用收藏序号或仓库名反查仓库。",
        group: Group::Stars,
        needs_auth: false,
    },
    AppDef {
        id: "stale-check",
        name: "收藏保鲜",
        summary: "找出已归档或五年未推送的收藏。",
        group: Group::Stars,
        needs_auth: false,
    },
    AppDef {
        id: "star-browse",
        name: "分类浏览",
        summary: "按策展分类浏览收藏，支持关键词过滤。",
        group: Group::Stars,
        needs_auth: false,
    },
    AppDef {
        id: "star-timeline",
        name: "收藏时间线",
        summary: "按天查看最近 120 天的收藏增长与累计。",
        group: Group::Stars,
        needs_auth: false,
    },
    AppDef {
        id: "stars-drift",
        name: "兴趣漂移",
        summary: "最近 30 天与前 30 天的主题、语言变化。",
        group: Group::Stars,
        needs_auth: false,
    },
    AppDef {
        id: "star-flow-weekly",
        name: "星标周流向",
        summary: "最近 7 天新增收藏按分类聚合。",
        group: Group::Stars,
        needs_auth: false,
    },
    AppDef {
        id: "star-readme",
        name: "README 速览",
        summary: "搜索收藏仓库并拉取 README 首屏。",
        group: Group::Stars,
        needs_auth: false,
    },
    AppDef {
        id: "youtube-download",
        name: "YouTube 下载",
        summary: "解析 YouTube 视频档位，按质量下载。",
        group: Group::Media,
        needs_auth: false,
    },
    AppDef {
        id: "deps-why",
        name: "依赖溯源",
        summary: "查某个包被哪些公开项目使用。",
        group: Group::Deps,
        needs_auth: false,
    },
    AppDef {
        id: "deps-digest",
        name: "依赖变更",
        summary: "最近两份依赖快照之间的新增、升级与移除。",
        group: Group::Deps,
        needs_auth: false,
    },
    AppDef {
        id: "tech-adoption",
        name: "技术采用",
        summary: "查技术被哪些项目采用，或反查项目的技术栈。",
        group: Group::Deps,
        needs_auth: false,
    },
    AppDef {
        id: "x-search",
        name: "X 动态",
        summary: "搜索收藏动态、作者榜与收藏交叉。",
        group: Group::X,
        needs_auth: false,
    },
    AppDef {
        id: "x-top-authors",
        name: "X 作者榜",
        summary: "按出现次数排列收藏动态里的作者。",
        group: Group::X,
        needs_auth: false,
    },
    AppDef {
        id: "star-x-cross",
        name: "收藏 × X",
        summary: "X 里提过的收藏仓库，以及提到但未收藏的候选。",
        group: Group::X,
        needs_auth: false,
    },
    AppDef {
        id: "llm-mem-fit",
        name: "LLM 内存估算",
        summary: "按参数量、位宽、KV 与上下文估算显存/内存。",
        group: Group::Tools,
        needs_auth: false,
    },
    AppDef {
        id: "terminal",
        name: "终端",
        summary: "应用命令面板（ls/cat/readme/json），不是系统 shell",
        group: Group::Tools,
        needs_auth: false,
    },
    AppDef {
        id: "github",
        name: "GitHub",
        summary: "一个工作区：仓库概览、文件、Issues 与单文件提交。",
        group: Group::System,
        needs_auth: true,
    },
    AppDef {
        id: "github-repos",
        name: "GitHub 仓库",
        summary: "浏览仓库与最近提交（需登录；默认仅公开仓库）。",
        group: Group::System,
        needs_auth: true,
    },
    AppDef {
        id: "github-files",
        name: "GitHub 文件",
        summary: "只读浏览仓库目录与文件（需登录；默认仅公开仓库）。",
        group: Group::System,
        needs_auth: true,
    },
    AppDef {
        id: "github-issues",
        name: "GitHub Issues",
        summary: "浏览 Issues 与 PR，可切换打开/已关闭（需登录）。",
        group: Group::System,
        needs_auth: true,
    },
    AppDef {
        id: "github-edit",
        name: "GitHub 编辑",
        summary: "读取并提交单个文件（需登录，repo scope）。",
        group: Group::System,
        needs_auth: true,
    },
    AppDef {
        id: "settings",
        name: "设置",
        summary: "账号、外观与数据来源。",
        group: Group::System,
        needs_auth: false,
    },
];

impl AppDef {
    /// 线性图标名（见 `ui::icon`）。
    pub fn icon(self) -> &'static str {
        match self.id {
            "x-video-download" => "download",
            "stars-search" => "bookmark",
            "star-at" => "hash",
            "stale-check" => "archive",
            "star-browse" => "grid",
            "star-timeline" => "activity",
            "stars-drift" => "trending",
            "star-flow-weekly" => "activity",
            "star-readme" => "file",
            "youtube-download" => "play",
            "deps-why" => "branch",
            "deps-digest" => "compare",
            "tech-adoption" => "target",
            "x-search" => "at",
            "x-top-authors" => "users",
            "star-x-cross" => "link",
            "llm-mem-fit" => "cpu",
            "terminal" => "hash",
            "github" => "repo",
            "github-repos" => "repo",
            "github-files" => "file",
            "github-issues" => "issue",
            "github-edit" => "file",
            "settings" => "settings",
            _ => "grid",
        }
    }

    /// 首页搜索的额外关键词（名称与摘要之外）。
    pub fn keywords(self) -> &'static str {
        match self.id {
            "x-video-download" => "x twitter video mp4 视频 下载 解析",
            "stars-search" => "stars 收藏 搜索 星标",
            "star-at" => "序号 收藏 反查",
            "stale-check" => "归档 保鲜 过期 推送",
            "star-browse" => "分类 语言 浏览",
            "star-timeline" => "时间线 增长 累计",
            "stars-drift" => "兴趣 主题 漂移",
            "star-flow-weekly" => "周流向 每周 分类 新增 收藏",
            "star-readme" => "readme 速览 说明 文档",
            "youtube-download" => "youtube 视频 下载 解析",
            "deps-why" => "依赖 溯源 包",
            "deps-digest" => "依赖 变更 快照",
            "tech-adoption" => "技术 采用 项目",
            "x-search" => "x 速查 动态 帖子",
            "x-top-authors" => "x 作者 榜 排名",
            "star-x-cross" => "收藏 x 交叉 匹配",
            "llm-mem-fit" => "llm 内存 显存 估算",
            "terminal" => "终端 terminal shell 命令 命令行 ls cat readme json github 仓库",
            "github" => "github 仓库 repos 文件 issues pr 编辑 提交 commit",
            "github-repos" => "github 仓库 repos",
            "github-files" => "github 文件 readme",
            "github-issues" => "github issues 问题 pr",
            "github-edit" => "github 编辑 edit 提交 commit 文件",
            "settings" => "设置 账号 外观 主题 关于",
            _ => "",
        }
    }
}

/// 收藏类子页面（合并到「收藏」一个应用里）。
pub const STAR_SECTIONS: [(&str, &str, &str); 8] = [
    ("stars-search", "搜索", "stars-tab-search"),
    ("star-at", "序号", "stars-tab-order"),
    ("stale-check", "保鲜", "stars-tab-stale"),
    ("star-browse", "分类", "stars-tab-browse"),
    ("star-timeline", "时间线", "stars-tab-timeline"),
    ("stars-drift", "漂移", "stars-tab-drift"),
    ("star-flow-weekly", "周流", "stars-tab-flow"),
    ("star-readme", "速览", "stars-tab-readme"),
];

/// 某个 id 是否是收藏类子页面。
pub fn is_star_section(id: &str) -> bool {
    STAR_SECTIONS.iter().any(|(section, _, _)| *section == id)
}

/// X 类子页面（合并到「X 动态」一个应用里）。
pub const X_SECTIONS: [(&str, &str, &str); 3] = [
    ("x-search", "搜索", "x-tab-search"),
    ("x-top-authors", "作者", "x-tab-authors"),
    ("star-x-cross", "交叉", "x-tab-cross"),
];

pub fn is_x_section(id: &str) -> bool {
    X_SECTIONS.iter().any(|(section, _, _)| *section == id)
}

/// 首页可见应用：收藏 6 个、X 3 个与视频 2 个已合并，不再各自占一格。
pub fn visible_apps() -> Vec<AppDef> {
    APPS.iter()
        .copied()
        .filter(|app| {
            !matches!(
                app.id,
                "star-at"
                    | "stale-check"
                    | "star-browse"
                    | "star-timeline"
                    | "stars-drift"
                    | "star-flow-weekly"
                    | "star-readme"
                    | "x-top-authors"
                    | "star-x-cross"
                    | "youtube-download"
                    | "github-repos"
                    | "github-files"
                    | "github-issues"
                    | "github-edit"
            )
        })
        .collect()
}

/// 按分组取应用。
pub fn apps_in(group: Group) -> Vec<AppDef> {
    APPS.iter().copied().filter(|a| a.group == group).collect()
}

/// 按 id 查应用。
pub fn find_app(id: &str) -> Option<AppDef> {
    APPS.iter().copied().find(|a| a.id == id)
}

/// 供 TSX 使用的应用列表 JSON（含分组标签、图标、关键词与首页可见标记）。
pub fn apps_json() -> Result<String, String> {
    #[derive(serde::Serialize)]
    struct Row {
        id: &'static str,
        name: &'static str,
        summary: &'static str,
        group: &'static str,
        needs_auth: bool,
        icon: &'static str,
        keywords: &'static str,
        visible: bool,
    }
    let rows: Vec<Row> = APPS
        .iter()
        .map(|app| Row {
            id: app.id,
            name: app.name,
            summary: app.summary,
            group: app.group.label(),
            needs_auth: app.needs_auth,
            icon: app.icon(),
            keywords: app.keywords(),
            visible: !matches!(
                app.id,
                "star-at"
                    | "stale-check"
                    | "star-browse"
                    | "star-timeline"
                    | "stars-drift"
                    | "star-flow-weekly"
                    | "star-readme"
                    | "x-top-authors"
                    | "star-x-cross"
                    | "youtube-download"
                    | "github-repos"
                    | "github-files"
                    | "github-issues"
                    | "github-edit"
            ),
        })
        .collect();
    let stars: Vec<serde_json::Value> = STAR_SECTIONS
        .iter()
        .map(|(id, label, test_id)| {
            serde_json::json!({"id": id, "label": label, "testId": test_id})
        })
        .collect();
    let xs: Vec<serde_json::Value> = X_SECTIONS
        .iter()
        .map(|(id, label, test_id)| {
            serde_json::json!({"id": id, "label": label, "testId": test_id})
        })
        .collect();
    let groups: Vec<serde_json::Value> = Group::ALL
        .iter()
        .map(|group| serde_json::json!({"label": group.label()}))
        .collect();
    serde_json::to_string(&serde_json::json!({
        "apps": rows,
        "starsSections": stars,
        "xSections": xs,
        "groups": groups,
        "pinned": ["stars-search", "github", "x-video-download", "settings"],
    }))
    .map_err(|e| format!("应用列表序列化失败：{e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_unique() {
        let mut seen = std::collections::HashSet::new();
        for app in APPS {
            assert!(seen.insert(app.id), "duplicate app id: {}", app.id);
        }
    }

    #[test]
    fn every_group_has_a_label() {
        for group in Group::ALL {
            assert!(!group.label().is_empty());
        }
    }

    #[test]
    fn lookup_works() {
        assert!(find_app("x-video-download").is_some());
        assert!(find_app("github-edit").is_some());
        assert!(find_app("nope").is_none());
        assert_eq!(apps_in(Group::Media).len(), 2);
    }
}
