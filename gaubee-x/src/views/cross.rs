//! 收藏 × X 交叉：X 里提过的收藏，以及提到但未收藏的候选。

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::stars::StarRepo;
use crate::engine::xposts::XItem;
use crate::views::remote::{RemoteState, header};

use crate::ui::{Glass, Squircle};
pub fn panel(
    stars: RemoteState<Vec<StarRepo>>,
    posts: RemoteState<Vec<XItem>>,
    query: Signal<String>,
) -> impl IntoElement {
    stars.ensure_loaded();
    posts.ensure_loaded();

    let star_data = stars.data;
    let post_data = posts.data;
    view()
        .flex_col()
        .gap_2()
        .p_4()
        .glass()
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .squircle()
        .child(header(&stars, "加载收藏"))
        .child(header(&posts, "加载 X 动态"))
        .child(
            input()
                .value(move || query.get())
                .placeholder("在交叉结果里再过滤（可留空）")
                .px_3()
                .py_2()
                .glass_field()
                .text_color(move || theme().foreground)
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(12.0))
                .squircle()
                .on_change(move |text: &str| query.set(text.to_string())),
        )
        .child(
            text(move || {
                let cross = engine::cross::star_x_cross(
                    &star_data.get().unwrap_or_default(),
                    &post_data.get().unwrap_or_default(),
                    &query.get(),
                );
                format!(
                    "收藏 {} · X {} 条 · 交叉命中 {} 个仓库 / {} 条动态 · 未收藏候选 {}",
                    cross.stars,
                    cross.posts,
                    cross.hit_count,
                    cross.mention_count,
                    cross.candidates.len()
                )
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(
            text("X 里提过的收藏")
                .text_size(px(13.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(each(
            move || {
                engine::cross::star_x_cross(
                    &star_data.get().unwrap_or_default(),
                    &post_data.get().unwrap_or_default(),
                    &query.get(),
                )
                .hits
            },
            |hit| hit.repo.name.clone(),
            |hit, _| hit_row(hit),
        ))
        .child(
            text("提到但未收藏的候选")
                .text_size(px(13.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(each(
            move || {
                engine::cross::star_x_cross(
                    &star_data.get().unwrap_or_default(),
                    &post_data.get().unwrap_or_default(),
                    &query.get(),
                )
                .candidates
            },
            |candidate| candidate.repo.clone(),
            |candidate, _| candidate_row(candidate),
        ))
}

fn hit_row(hit: ReadSignal<engine::cross::CrossHit>) -> impl IntoElement {
    view()
        .flex_col()
        .gap_1()
        .py_1()
        .border_b_1()
        .border_color(move || theme().border)
        .child(
            text(move || hit.get().repo.name.clone())
                .text_size(px(13.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(
            text(move || hit.get().repo.desc.clone())
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(
            text(move || {
                let hit = hit.get();
                let authors = hit
                    .authors
                    .iter()
                    .take(3)
                    .map(|author| format!("@{author}"))
                    .collect::<Vec<_>>()
                    .join(" ");
                format!("{} 条 · {} · {authors}", hit.count, hit.latest)
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
}

fn candidate_row(candidate: ReadSignal<engine::cross::CrossCandidate>) -> impl IntoElement {
    view()
        .flex_col()
        .gap_1()
        .py_1()
        .border_b_1()
        .border_color(move || theme().border)
        .child(
            text(move || candidate.get().repo.clone())
                .text_size(px(13.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(
            text(move || {
                let mut sample = candidate.get().sample.replace(char::is_whitespace, " ");
                if sample.chars().count() > 160 {
                    sample = sample.chars().take(160).collect::<String>();
                    sample.push('…');
                }
                sample
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(
            text(move || {
                let candidate = candidate.get();
                format!("{} 条 · {}", candidate.count, candidate.latest)
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
}
