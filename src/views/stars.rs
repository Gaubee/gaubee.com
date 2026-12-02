//! 收藏类应用的面板。
//!
//! 数据来自 `engine::stars`，视图只负责状态呈现与本地筛选。

use std::rc::Rc;

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::stars::StarRepo;

/// 收藏速查面板：状态行 + 载入按钮 + 搜索框 + 语言筛选 + 结果列表。
///
/// 面板本身始终渲染（外层只按 `active_app` 决定是否挂载），
/// 各段内容用信号驱动，避免整块被一个 `when` 挡住后不再回头。
pub(crate) fn stars_panel(
    stars: Signal<Vec<StarRepo>>,
    busy: Signal<bool>,
    status: Signal<String>,
    query: Signal<String>,
    lang: Signal<String>,
    load: Rc<dyn Fn()>,
) -> impl IntoElement {
    let load_for_button = load.clone();

    view()
        .flex_col()
        .gap_2()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(10.0))
        .child(
            text(move || status.get())
                .text_size(px(12.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(when(
            move || stars.get().is_empty() && !busy.get(),
            move || {
                let load = load_for_button.clone();
                view()
                    .px_4()
                    .py_2()
                    .rounded(px(8.0))
                    .bg(move || theme().primary)
                    .active(|s| s.opacity(0.7))
                    .on_press(move || load())
                    .child(
                        text("加载收藏")
                            .text_size(px(13.0))
                            .text_color(move || theme().primary_foreground),
                    )
            },
        ))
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
                .rounded(px(8.0))
                .on_change(move |text: &str| query.set(text.to_string())),
        )
        .child(
            view()
                .flex_row()
                .gap_1()
                .child(each(
                    move || {
                        // 第一枚是「全部」，用空语言值表示不过滤。
                        let mut chips: Vec<(String, String)> =
                            vec![(String::new(), "全部".to_string())];
                        for (language, count) in engine::stars::languages(&stars.get())
                            .into_iter()
                            .take(8)
                        {
                            chips.push((language.clone(), format!("{language} {count}")));
                        }
                        chips
                    },
                    |chip: &(String, String)| chip.0.clone(),
                    move |chip: ReadSignal<(String, String)>, _| {
                        view()
                            .px_2()
                            .py_1()
                            .rounded(px(6.0))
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
                if stars.get().is_empty() {
                    return String::new();
                }
                let data = stars.get();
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
                        let data = stars.get();
                        let q = query.get();
                        let only = lang.get();
                        engine::stars::search(
                            &data,
                            &q,
                            if only.is_empty() { None } else { Some(&only) },
                        )
                        .into_iter()
                        .take(200)
                        .cloned()
                        .collect::<Vec<StarRepo>>()
                    },
                    |repo: &StarRepo| repo.name.clone(),
                    |repo: ReadSignal<StarRepo>, _| star_row(repo),
                )),
        )
}

/// 单条收藏：名称 / 描述 / 语言 + 星数。
fn star_row(repo: ReadSignal<StarRepo>) -> impl IntoElement {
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
                format!("{} · ★{}", item.lang, item.stars)
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
}
