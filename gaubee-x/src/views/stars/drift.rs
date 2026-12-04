//! 兴趣漂移：最近 30 天 vs 前 30 天的主题与语言变化。

use nsh_base::theme;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::stars::StarRepo;
use crate::views::remote::{RemoteState, header};

use crate::ui::{Glass, Squircle};
pub fn panel(state: RemoteState<Vec<StarRepo>>) -> impl IntoElement {
    state.ensure_loaded();

    let data = state.data;
    view()
        .flex_col()
        .gap_2()
        .p_4()
        .glass()
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .squircle()
        .child(header(&state, "加载收藏"))
        .child(
            text(move || {
                let drift = engine::stars::topic_drift(&data.get().unwrap_or_default(), 30);
                format!(
                    "最近 {} 天新增 {} 个，前一期 {} 个。",
                    drift.days, drift.recent, drift.prior
                )
            })
            .text_size(px(12.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(
            text("主题")
                .text_size(px(13.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(each(
            move || engine::stars::topic_drift(&data.get().unwrap_or_default(), 30).topics,
            |topic: &(String, usize, usize, i64)| topic.0.clone(),
            |topic, _| topic_row(topic),
        ))
        .child(
            text("语言")
                .text_size(px(13.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(
            text(move || {
                let drift = engine::stars::topic_drift(&data.get().unwrap_or_default(), 30);
                drift
                    .languages
                    .iter()
                    .map(|(lang, recent, prior)| format!("{lang} {recent}/{prior}"))
                    .collect::<Vec<_>>()
                    .join(" · ")
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
}

fn topic_row(topic: ReadSignal<(String, usize, usize, i64)>) -> impl IntoElement {
    view()
        .flex_row()
        .items_center()
        .gap_2()
        .py_1()
        .border_b_1()
        .border_color(move || theme().border)
        .child(
            text(move || topic.get().0.clone())
                .text_size(px(12.0))
                .flex_1(),
        )
        .child(
            text(move || {
                let item = topic.get();
                format!("近 {} · 前 {}", item.1, item.2)
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(
            text(move || {
                let delta = topic.get().3;
                format!("{}{}", if delta >= 0 { "+" } else { "" }, delta)
            })
            .text_size(px(11.0))
            .text_color(move || {
                if topic.get().3 >= 0 {
                    theme().primary
                } else {
                    theme().muted_foreground
                }
            }),
        )
}
