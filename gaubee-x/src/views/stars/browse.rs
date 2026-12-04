//! 分类浏览：按主人策展的 section 浏览收藏，支持关键词与分类过滤。

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::stars::StarRepo;
use crate::engine::taxonomy::{SectionHit, TaxonomySection};
use crate::views::remote::{RemoteState, header};

use super::repo_row;

use crate::ui::{Glass, Squircle};
pub fn panel(
    stars: RemoteState<Vec<StarRepo>>,
    taxonomy: RemoteState<Vec<TaxonomySection>>,
    query: Signal<String>,
    section: Signal<String>,
) -> impl IntoElement {
    stars.ensure_loaded();
    taxonomy.ensure_loaded();

    let star_data = stars.data;
    let tax_data = taxonomy.data;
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
            input()
                .value(move || query.get())
                .placeholder("按仓库名/描述/topics 过滤")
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
            view()
                .flex_row()
                .flex_wrap()
                .gap_1()
                .child(section_chip(section, String::new(), "全部分类".to_string()))
                .child(each(
                    move || {
                        let mut names: Vec<String> = vec![];
                        for item in tax_data.get().unwrap_or_default() {
                            names.push(item.section);
                        }
                        names
                    },
                    |name: &String| name.clone(),
                    move |name: ReadSignal<String>, _| {
                        section_chip(section, name.get(), name.get())
                    },
                )),
        )
        .child(each(
            move || {
                let only = section.get();
                engine::taxonomy::browse(
                    &tax_data.get().unwrap_or_default(),
                    &star_data.get().unwrap_or_default(),
                    &query.get(),
                    if only.is_empty() {
                        None
                    } else {
                        Some(only.as_str())
                    },
                )
            },
            |hit: &SectionHit| hit.section.clone(),
            |hit: ReadSignal<SectionHit>, _| {
                view()
                    .flex_col()
                    .gap_1()
                    .pt_2()
                    .child(
                        text(move || {
                            let hit = hit.get();
                            format!("{}（{}）", hit.section, hit.repos.len())
                        })
                        .text_size(px(13.0))
                        .font_weight(FontWeight::SEMIBOLD),
                    )
                    .child(each(
                        move || hit.get().repos,
                        |repo: &StarRepo| repo.name.clone(),
                        |repo: ReadSignal<StarRepo>, _| repo_row(repo),
                    ))
            },
        ))
}

fn section_chip(section: Signal<String>, value: String, label: String) -> impl IntoElement {
    let bg_value = value.clone();
    let fg_value = value.clone();
    view()
        .px_2()
        .py_1()
        .rounded(px(8.0))
        .squircle()
        .bg(move || {
            if section.get() == bg_value {
                theme().primary
            } else {
                theme().muted
            }
        })
        .on_press(move || section.set(value.clone()))
        .child(text(label).text_size(px(11.0)).text_color(move || {
            if section.get() == fg_value {
                theme().primary_foreground
            } else {
                theme().muted_foreground
            }
        }))
}
