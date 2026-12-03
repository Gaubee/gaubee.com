//! 收藏速查：多关键词 + 语言筛选。

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::stars::StarRepo;
use crate::ui::{Squircle, empty_state};
use crate::views::remote::{header, RemoteState};

pub fn panel(
    state: RemoteState<Vec<StarRepo>>,
    query: Signal<String>,
    lang: Signal<String>,
) -> impl IntoElement {
    let data = state.data;
    view()
        .flex_col()
        .gap_2()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .squircle()
        .child(header(&state, "加载收藏"))
        .child(
            input()
                .value(move || query.get())
                .placeholder("关键词，空格分隔多个词")
                .px_3()
                .py_2()
                .bg(move || theme().background)
                .text_color(move || theme().foreground)
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(12.0))
                .squircle()
                .transition()
                .on_change(move |text: &str| query.set(text.to_string())),
        )
        .child(
            view()
                .flex_row()
                .flex_wrap()
                .gap_1()
                .child(each(
                    move || {
                        // 第一枚是「全部」，用空语言值表示不过滤。
                        let mut chips: Vec<(String, String)> =
                            vec![(String::new(), "全部".to_string())];
                        for (language, count) in
                            engine::stars::languages(&data.get().unwrap_or_default())
                                .into_iter()
                                .take(8)
                        {
                            chips.push((language.clone(), format!("{language}（{count}）")));
                        }
                        chips
                    },
                    |chip: &(String, String)| chip.0.clone(),
                    move |chip: ReadSignal<(String, String)>, _| {
                        view()
                            .px_3()
                            .py_1()
                            .rounded(px(999.0))
                            .squircle()
                            .transition()
                            .bg(move || {
                                if lang.get() == chip.get().0 {
                                    theme().accent
                                } else {
                                    theme().muted
                                }
                            })
                            .on_press(move || lang.set(chip.get().0))
                            .child(
                                text(move || chip.get().1.clone())
                                    .text_size(px(11.0))
                                    .text_color(move || {
                                        if lang.get() == chip.get().0 {
                                            theme().accent_foreground
                                        } else {
                                            theme().muted_foreground
                                        }
                                    }),
                            )
                    },
                )),
        )
        .child(
            text(move || {
                let data = data.get().unwrap_or_default();
                if data.is_empty() {
                    return String::new();
                }
                let q = query.get();
                let only = lang.get();
                let hits = engine::stars::search(
                    &data,
                    &q,
                    if only.is_empty() { None } else { Some(&only) },
                );
                format!("命中 {} 个（最多显示 200）", hits.len())
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(
            view()
                .flex_col()
                .gap_1()
                .child(each(
                    move || {
                        let data = data.get().unwrap_or_default();
                        let only = lang.get();
                        engine::stars::search(
                            &data,
                            &query.get(),
                            if only.is_empty() {
                                None
                            } else {
                                Some(&only)
                            },
                        )
                        .into_iter()
                        .take(200)
                        .cloned()
                        .collect::<Vec<StarRepo>>()
                    },
                    |repo: &StarRepo| repo.name.clone(),
                    |repo: ReadSignal<StarRepo>, _| super::repo_row(repo),
                ))
                .child(when(
                    move || {
                        let data = data.get().unwrap_or_default();
                        if data.is_empty() {
                            return false;
                        }
                        let only = lang.get();
                        engine::stars::search(
                            &data,
                            &query.get(),
                            if only.is_empty() { None } else { Some(&only) },
                        )
                        .is_empty()
                    },
                    move || {
                        empty_state(
                            "search",
                            "没有匹配的收藏",
                            "换关键词，或清除语言筛选后重试。",
                        )
                    },
                )),
        )
}
