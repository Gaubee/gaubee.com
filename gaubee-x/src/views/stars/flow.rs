//! 星标周流向：最近 7 / 30 / 90 天新增收藏，按策展分类聚合。

use std::rc::Rc;

use nsh_base::theme;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::stars::{StarRepo, WeeklyFlowRow};
use crate::engine::taxonomy::TaxonomySection;
use crate::ui::{Glass, Squircle};
use crate::views::remote::{RemoteState, header};

pub fn panel(
    stars: RemoteState<Vec<StarRepo>>,
    taxonomy: RemoteState<Vec<TaxonomySection>>,
    days: Signal<u64>,
) -> impl IntoElement {
    stars.ensure_loaded();
    taxonomy.ensure_loaded();

    let star_data = stars.data;
    let tax_data = taxonomy.data;
    let flow = move || {
        engine::stars::weekly_star_flow(
            &star_data.get().unwrap_or_default(),
            &tax_data.get().unwrap_or_default(),
            days.get(),
        )
    };
    let max_count: Rc<dyn Fn() -> usize> = {
        let flow = flow.clone();
        Rc::new(move || {
            flow()
                .rows
                .iter()
                .map(|row| row.count)
                .max()
                .unwrap_or(1)
                .max(1)
        })
    };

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
        .child(header(&taxonomy, "加载分类"))
        .child(
            view()
                .flex_row()
                .gap_1()
                .child(day_chip(days, 7, "7 天"))
                .child(day_chip(days, 30, "30 天"))
                .child(day_chip(days, 90, "90 天")),
        )
        .child(
            text(move || {
                let flow = flow();
                format!("最近 {} 天新增 {} 个，按策展分类：", days.get(), flow.total)
            })
            .text_size(px(12.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(each(
            move || flow().rows,
            |row: &WeeklyFlowRow| row.section.clone(),
            move |row: ReadSignal<WeeklyFlowRow>, _| {
                let max_count = max_count.clone();
                view()
                    .flex_col()
                    .gap_1()
                    .py_1()
                    .border_b_1()
                    .border_color(move || theme().border)
                    .child(
                        view()
                            .flex_row()
                            .items_center()
                            .gap_2()
                            .child(
                                text(move || row.get().section.clone())
                                    .text_size(px(12.0))
                                    .flex_1(),
                            )
                            .child(
                                text(move || format!("{} 个", row.get().count))
                                    .text_size(px(11.0))
                                    .text_color(move || theme().muted_foreground),
                            ),
                    )
                    .child(
                        view()
                            .w_full()
                            .h(px(6.0))
                            .rounded(px(3.0))
                            .bg(move || theme().muted)
                            .child(
                                view()
                                    .h(px(6.0))
                                    .rounded(px(3.0))
                                    .w(move || {
                                        let ratio = row.get().count as f32 / max_count() as f32;
                                        px((4.0 + ratio.min(1.0) * 160.0).max(4.0))
                                    })
                                    .bg(move || theme().primary),
                            ),
                    )
            },
        ))
        .child(when(
            move || star_data.get().is_some() && flow().rows.is_empty(),
            move || {
                text(move || format!("最近 {} 天没有新增收藏。", days.get()))
                    .text_size(px(12.0))
                    .text_color(move || theme().muted_foreground)
            },
        ))
}

fn day_chip(days: Signal<u64>, value: u64, label: &'static str) -> impl IntoElement {
    view()
        .px_3()
        .py_1()
        .rounded(px(999.0))
        .squircle()
        .transition()
        .bg(move || {
            if days.get() == value {
                theme().accent
            } else {
                theme().muted
            }
        })
        .on_press(move || days.set(value))
        .child(text(label).text_size(px(11.0)).text_color(move || {
            if days.get() == value {
                theme().accent_foreground
            } else {
                theme().muted_foreground
            }
        }))
}
