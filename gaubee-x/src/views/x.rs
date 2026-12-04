//! X 动态：多关键词检索与作者榜。

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::xposts::{XItem, by_author, top_authors};
use crate::views::remote::{RemoteState, header};

use crate::ui::{Glass, Squircle};
pub fn search(
    state: RemoteState<Vec<XItem>>,
    query: Signal<String>,
    author: Signal<String>,
) -> impl IntoElement {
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
        .child(header(&state, "加载 X 动态"))
        .child(
            input()
                .value(move || query.get())
                .placeholder("搜索 X 动态正文与译文，空格分隔多关键词")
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
        .child(when(
            move || !author.get().is_empty(),
            move || {
                view()
                    .px_2()
                    .py_1()
                    .rounded(px(8.0))
                    .squircle()
                    .bg(move || theme().accent)
                    .on_press(move || author.set(String::new()))
                    .child(
                        text(move || format!("作者 @{} ×", author.get()))
                            .text_size(px(11.0))
                            .text_color(move || theme().accent_foreground),
                    )
            },
        ))
        .child(
            text(move || {
                if query.get().trim().is_empty() && author.get().is_empty() {
                    "输入关键词开始搜索".to_string()
                } else {
                    let items =
                        engine::xposts::search(&data.get().unwrap_or_default(), &query.get());
                    let filtered = items
                        .into_iter()
                        .filter(|it| {
                            let only = author.get();
                            only.is_empty() || it.author == only
                        })
                        .take(60)
                        .collect::<Vec<_>>();
                    format!("命中 {} 条", filtered.len())
                }
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(each(
            move || {
                let items = engine::xposts::search(&data.get().unwrap_or_default(), &query.get());
                let only = author.get();
                items
                    .into_iter()
                    .filter(|it| only.is_empty() || it.author == only)
                    .take(60)
                    .collect::<Vec<XItem>>()
            },
            |item: &XItem| item.id.clone(),
            |item: ReadSignal<XItem>, _| item_row(item),
        ))
}

pub fn authors(state: RemoteState<Vec<XItem>>, selected: Signal<String>) -> impl IntoElement {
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
        .child(header(&state, "加载 X 动态"))
        .child(
            text("按出现次数排序；点作者看他/她的动态。")
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(each(
            move || top_authors(&data.get().unwrap_or_default(), 30),
            |author| author.author.clone(),
            move |author, _| {
                let name = author.get().author.clone();
                view()
                    .flex_row()
                    .items_center()
                    .gap_2()
                    .py_1()
                    .border_b_1()
                    .border_color(move || theme().border)
                    .child(
                        text(move || format!("@{}", author.get().author))
                            .text_size(px(13.0))
                            .font_weight(FontWeight::SEMIBOLD)
                            .flex_1(),
                    )
                    .child(
                        text(move || {
                            let a = author.get();
                            format!("{} 条 · 最近 {}", a.count, a.latest)
                        })
                        .text_size(px(11.0))
                        .text_color(move || theme().muted_foreground),
                    )
                    .on_press(move || selected.set(name.clone()))
            },
        ))
        .child(when(
            move || !selected.get().is_empty(),
            move || {
                let name = selected.get();
                view()
                    .flex_col()
                    .gap_1()
                    .pt_2()
                    .child(
                        text(format!("@{name} 的动态"))
                            .text_size(px(13.0))
                            .font_weight(FontWeight::SEMIBOLD),
                    )
                    .child(each(
                        move || by_author(&data.get().unwrap_or_default(), &selected.get(), 30),
                        |item: &XItem| item.id.clone(),
                        |item: ReadSignal<XItem>, _| item_row(item),
                    ))
            },
        ))
}

pub fn item_row(item: ReadSignal<XItem>) -> impl IntoElement {
    view()
        .flex_col()
        .gap_1()
        .py_1()
        .border_b_1()
        .border_color(move || theme().border)
        .child(
            text(move || format!("@{}", item.get().author))
                .text_size(px(12.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(
            text(move || {
                let post = item.get();
                if post.zh.is_empty() {
                    post.text
                } else {
                    post.zh
                }
            })
            .text_size(px(11.0)),
        )
        .child(
            text(move || {
                let post = item.get();
                format!("{} · {}", post.at, post.kind)
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
}
