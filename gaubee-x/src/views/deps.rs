//! 依赖图谱：依赖溯源与变更快照。

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::deps::{DepRepo, DepsChanges};
use crate::views::remote::{RemoteState, header};

use crate::ui::{Glass, Squircle};
pub fn why(state: RemoteState<Vec<DepRepo>>, query: Signal<String>) -> impl IntoElement {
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
        .child(header(&state, "加载依赖数据"))
        .child(
            input()
                .value(move || query.get())
                .placeholder("输入包名，如 svelte、zod、@codemirror/view")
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
                if query.get().trim().is_empty() {
                    "查某个依赖被哪些公开项目使用".to_string()
                } else {
                    let hits =
                        engine::deps::find_dep(&data.get().unwrap_or_default(), &query.get());
                    format!("{} 个公开项目用到", hits.len())
                }
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(each(
            move || engine::deps::find_dep(&data.get().unwrap_or_default(), &query.get()),
            |repo: &DepRepo| repo.repo.clone(),
            |repo: ReadSignal<DepRepo>, _| {
                view()
                    .flex_col()
                    .gap_1()
                    .py_1()
                    .border_b_1()
                    .border_color(move || theme().border)
                    .child(
                        text(move || repo.get().repo.clone())
                            .text_size(px(13.0))
                            .font_weight(FontWeight::SEMIBOLD),
                    )
                    .child(
                        text(move || {
                            repo.get()
                                .deps
                                .iter()
                                .map(|d| format!("{}@{}", d.name, d.v))
                                .collect::<Vec<_>>()
                                .join(" · ")
                        })
                        .text_size(px(11.0))
                        .text_color(move || theme().muted_foreground),
                    )
                    .child(
                        text(move || {
                            repo.get()
                                .deps
                                .first()
                                .map(|d| format!("分区：{}", d.sec))
                                .unwrap_or_default()
                        })
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                    )
            },
        ))
}

pub fn digest(state: RemoteState<DepsChanges>) -> impl IntoElement {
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
        .child(header(&state, "加载变更快照"))
        .child(when(
            move || data.get().is_some(),
            move || {
                view()
                    .flex_col()
                    .gap_2()
                    .child(
                        text(move || {
                            let changes = data.get().expect("checked");
                            format!(
                                "快照 {} → {}，{} 个公开项目有变化。",
                                changes.from, changes.to, changes.count
                            )
                        })
                        .text_size(px(12.0))
                        .text_color(move || theme().muted_foreground),
                    )
                    .child(when(
                        move || data.get().map(|c| c.count == 0).unwrap_or(false),
                        move || {
                            text("这两份快照之间没有检测到依赖版本变化。")
                                .text_size(px(12.0))
                                .text_color(move || theme().muted_foreground)
                        },
                    ))
                    .child(each(
                        move || data.get().map(|c| c.repos).unwrap_or_default(),
                        |repo| repo.repo.clone(),
                        |repo, _| {
                            view()
                                .flex_col()
                                .gap_1()
                                .py_1()
                                .border_b_1()
                                .border_color(move || theme().border)
                                .child(
                                    text(move || repo.get().repo.clone())
                                        .text_size(px(13.0))
                                        .font_weight(FontWeight::SEMIBOLD),
                                )
                                .child(each(
                                    move || repo.get().changes,
                                    |change| change.name.clone(),
                                    |change, _| change_line(change),
                                ))
                        },
                    ))
            },
        ))
}

fn change_line(change: ReadSignal<crate::engine::deps::DepChange>) -> impl IntoElement {
    text(move || {
        let change = change.get();
        match change.kind.as_str() {
            "added" => format!("+{}@{}", change.name, change.to.clone().unwrap_or_default()),
            "removed" => format!(
                "-{}@{}",
                change.name,
                change.from.clone().unwrap_or_default()
            ),
            _ => format!(
                "{} {}→{}",
                change.name,
                change.from.clone().unwrap_or_default(),
                change.to.clone().unwrap_or_default()
            ),
        }
    })
    .text_size(px(11.0))
    .text_color(move || match change.get().kind.as_str() {
        "added" => theme().primary,
        "removed" => theme().muted_foreground,
        _ => theme().accent_foreground,
    })
}
