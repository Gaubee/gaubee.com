//! 收藏保鲜：已归档，以及 5 年没推送的收藏。

use nsh_base::theme;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::stars::StarRepo;
use crate::views::remote::{header, RemoteState};

use super::fmt_stars;

/// 0 = 全部问题，1 = 已归档，2 = 5 年未推送。
pub fn panel(state: RemoteState<Vec<StarRepo>>, mode: Signal<u8>) -> impl IntoElement {
    let data = state.data;
    let report = move || engine::stars::stale_repos(&data.get().unwrap_or_default(), 5);
    view()
        .flex_col()
        .gap_2()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(10.0))
        .child(header(&state, "加载收藏"))
        .child(
            view()
                .flex_row()
                .flex_wrap()
                .gap_1()
                .child(tab(mode, 0, move || {
                    let r = report();
                    format!("全部问题（{}）", r.archived.len() + r.stale.len())
                }))
                .child(tab(mode, 1, move || {
                    format!("已归档（{}）", report().archived.len())
                }))
                .child(tab(mode, 2, move || {
                    format!("5 年未推送（{}）", report().stale.len())
                })),
        )
        .child(each(
            move || {
                let r = report();
                match mode.get() {
                    1 => r.archived,
                    2 => r.stale,
                    _ => [r.archived, r.stale].concat(),
                }
            },
            |repo: &StarRepo| repo.name.clone(),
            |repo: ReadSignal<StarRepo>, _| stale_row(repo),
        ))
}

fn tab(mode: Signal<u8>, value: u8, label: impl Fn() -> String + 'static) -> impl IntoElement {
    view()
        .px_2()
        .py_1()
        .rounded(px(6.0))
        .bg(move || {
            if mode.get() == value {
                theme().accent
            } else {
                theme().muted
            }
        })
        .on_press(move || mode.set(value))
        .child(
            text(move || label())
                .text_size(px(11.0))
                .text_color(move || {
                    if mode.get() == value {
                        theme().accent_foreground
                    } else {
                        theme().muted_foreground
                    }
                }),
        )
}

fn stale_row(repo: ReadSignal<StarRepo>) -> impl IntoElement {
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
            text(move || repo.get().desc.clone())
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(
            text(move || {
                let item = repo.get();
                let state = if item.archived {
                    "已归档".to_string()
                } else {
                    format!("最后推送 {}", item.pushed_at)
                };
                format!("{state} · ★{}", fmt_stars(item.stars))
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
}
