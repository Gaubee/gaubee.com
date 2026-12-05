//! 收藏类应用：搜索、序号、保鲜、分类、时间线、主题漂移、周流向与 README 速览。
//!
//! 数据来自 `engine::stars` / `engine::taxonomy`，视图只做状态呈现与本地筛选。

pub mod browse;
pub mod drift;
pub mod flow;
pub mod readme;
pub mod search;
pub mod stale;
pub mod star_at;
pub mod timeline;

use nsh_base::theme;
use nsh_core::prelude::*;

use crate::engine::stars::StarRepo;

/// 星数缩写：1234 → 1.2k。
pub fn fmt_stars(n: u64) -> String {
    if n >= 1000 {
        format!("{:.1}k", n as f64 / 1000.0)
    } else {
        n.to_string()
    }
}

/// 一条收藏的通用行（名称 / 描述 / 语言 · 星数）。
pub fn repo_row(repo: ReadSignal<StarRepo>) -> impl IntoElement {
    view()
        .flex_col()
        .gap_1()
        .py_1()
        .border_b_1()
        .border_color(move || theme().border)
        .child(
            text(move || repo.get().name.clone())
                .text_size(px(13.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(
            text(move || {
                let mut line = repo.get().desc.clone();
                if line.chars().count() > 110 {
                    let cut: String = line.chars().take(110).collect();
                    line = cut;
                    line.push('…');
                }
                line
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(
            text(move || {
                let item = repo.get();
                format!("{} · ★{}", item.lang, fmt_stars(item.stars))
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
}
