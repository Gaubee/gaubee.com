//! 收藏序号：纯数字 / #N 按收藏顺序反查，否则按仓库名匹配。

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::stars::StarRepo;
use crate::views::remote::{RemoteState, header};

use super::fmt_stars;

use crate::ui::{Glass, Squircle};
pub fn panel(state: RemoteState<Vec<StarRepo>>, query: Signal<String>) -> impl IntoElement {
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
            input()
                .value(move || query.get())
                .placeholder("输入收藏序号（如 1836）或仓库名")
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
            text("序号按收藏顺序编号（1 = 最早）。")
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground),
        )
        // 序号命中：一张卡片；序号不存在：明确提示范围。
        .child(when(
            move || {
                let q = query.get();
                !q.trim().is_empty()
                    && engine::stars::star_at(&data.get().unwrap_or_default(), &q).by_order
            },
            move || {
                // 条件在「1 → 18」这类变化时保持为真，卡片不会重新挂载；
                // 所有内容都必须逐帧从 query 重算，否则会停在第一次的仓库。
                let repo_now = move || {
                    engine::stars::star_at(&data.get().unwrap_or_default(), &query.get()).repo
                };
                view()
                    .flex_col()
                    .gap_1()
                    .p_3()
                    .rounded(px(12.0))
                    .squircle()
                    .bg(move || theme().muted)
                    .child(
                        text(move || match repo_now() {
                            Some(repo) => format!("#{} {}", repo.order, repo.name),
                            None => format!(
                                "没有 #{} 这个收藏序号（当前 1–{}）",
                                engine::stars::star_at(
                                    &data.get().unwrap_or_default(),
                                    &query.get()
                                )
                                .order
                                .unwrap_or(0),
                                data.get().unwrap_or_default().len()
                            ),
                        })
                        .text_size(px(14.0))
                        .font_weight(FontWeight::SEMIBOLD),
                    )
                    .child(when(
                        move || repo_now().is_some(),
                        move || {
                            view()
                                .flex_col()
                                .gap_1()
                                .child(
                                    text(move || {
                                        repo_now().map(|repo| repo.desc).unwrap_or_default()
                                    })
                                    .text_size(px(11.0))
                                    .text_color(move || theme().muted_foreground),
                                )
                                .child(
                                    text(move || {
                                        repo_now()
                                            .map(|repo| {
                                                format!(
                                                    "{} · ★{} · 收藏于 {}",
                                                    repo.lang,
                                                    fmt_stars(repo.stars),
                                                    repo.at
                                                )
                                            })
                                            .unwrap_or_default()
                                    })
                                    .text_size(px(10.0))
                                    .text_color(move || theme().muted_foreground),
                                )
                        },
                    ))
            },
        ))
        // 仓库名命中：按星数降序，最多 20 条。
        .child(when(
            move || {
                let q = query.get();
                !q.trim().is_empty()
                    && !engine::stars::star_at(&data.get().unwrap_or_default(), &q).by_order
            },
            move || {
                each(
                    move || {
                        engine::stars::star_at(&data.get().unwrap_or_default(), &query.get()).hits
                    },
                    |repo: &StarRepo| repo.name.clone(),
                    |repo: ReadSignal<StarRepo>, _| hit_row(repo),
                )
            },
        ))
}

fn hit_row(repo: ReadSignal<StarRepo>) -> impl IntoElement {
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
                format!(
                    "#{} · {} · ★{}",
                    item.order,
                    item.lang,
                    fmt_stars(item.stars)
                )
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
}
