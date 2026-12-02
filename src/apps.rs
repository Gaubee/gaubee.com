//! 应用注册表：gaubee-x 里每个功能都是一个可枚举的「应用」。
//!
//! 与 gaubee.com 的 AppEntry 对齐（名称/摘要/图标/分组），但渲染是 NSH 原生
//! 组件，不需要路由系统。新增一个功能 = 在 `APPS` 里加一项 + 实现它的视图。
//!
//! 迁移进度（来自 gaubee.com）：
//!   [x] 视频下载（X / YouTube）
//!   [x] 收藏检索（stars-search / star-at / stale-check / star-browse / star-timeline / stars-drift）
//!   [ ] 依赖图谱（deps-why / deps-digest / tech-adoption）
//!   [ ] X 检索（x-search / x-top-authors / star-x-cross）
//!   [ ] 工具类（llm-mem-fit 等）
//!   [ ] GitHub / 编辑器 / 文件 / 终端（需要登录态与本地能力）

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
        name: "X 视频下载",
        summary: "粘贴 X 帖子链接，解析 MP4 档位并下载。",
        group: Group::Media,
        needs_auth: false,
    },
    AppDef {
        id: "stars-search",
        name: "收藏速查",
        summary: "本地多关键词搜索 1800+ 星标，按语言过滤。",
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
        id: "youtube-download",
        name: "YouTube 下载",
        summary: "解析 YouTube 视频档位，按质量下载。",
        group: Group::Media,
        needs_auth: false,
    },
];

/// 按分组取应用。
pub fn apps_in(group: Group) -> Vec<AppDef> {
    APPS.iter().copied().filter(|a| a.group == group).collect()
}

/// 按 id 查应用。
pub fn find_app(id: &str) -> Option<AppDef> {
    APPS.iter().copied().find(|a| a.id == id)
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
        assert!(find_app("nope").is_none());
        assert_eq!(apps_in(Group::Media).len(), 2);
    }
}
