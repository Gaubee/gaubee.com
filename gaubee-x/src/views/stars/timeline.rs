//! 收藏时间线：最近 120 天，每天新增与期末累计。

use nsh_base::theme;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::stars::{StarRepo, TimelinePoint};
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
            text("最近 120 天，每天新增与期末累计。")
                .text_size(px(12.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(each(
            move || engine::stars::timeline(&data.get().unwrap_or_default(), 120),
            |point: &TimelinePoint| point.date.clone(),
            |point: ReadSignal<TimelinePoint>, _| row(point),
        ))
}

fn row(point: ReadSignal<TimelinePoint>) -> impl IntoElement {
    view()
        .flex_row()
        .items_center()
        .gap_2()
        .py_1()
        .w_full()
        .child(
            text(move || point.get().date.clone())
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground)
                .w(px(88.0)),
        )
        .child(
            view().flex_1().child(
                view()
                    .w(move || px((4.0 + point.get().added as f32 * 4.0).min(160.0)))
                    .h(px(6.0))
                    .rounded(px(3.0))
                    .bg(move || theme().primary),
            ),
        )
        .child(
            text(move || {
                let p = point.get();
                format!("+{} / 累计 {}", p.added, p.total)
            })
            .text_size(px(11.0))
            .text_right()
            .w(px(130.0)),
        )
}
