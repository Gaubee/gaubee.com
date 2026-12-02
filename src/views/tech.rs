//! 技术采用：技术 → 项目 / 项目 → 技术。

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::graph::SkillGraph;
use crate::views::remote::{header, RemoteState};

pub fn panel(state: RemoteState<SkillGraph>, query: Signal<String>) -> impl IntoElement {
    let data = state.data;
    view()
        .flex_col()
        .gap_2()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(10.0))
        .child(header(&state, "加载技术图谱"))
        .child(
            input()
                .value(move || query.get())
                .placeholder("技术名或项目名，如 svelte")
                .px_3()
                .py_2()
                .bg(move || theme().background)
                .text_color(move || theme().foreground)
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(8.0))
                .on_change(move |text: &str| query.set(text.to_string())),
        )
        .child(when(
            move || query.get().trim().is_empty() && data.get().is_some(),
            move || {
                text(move || {
                    let graph = data.get().unwrap_or_default();
                    format!(
                        "图谱里有 {} 个技术、{} 个公开项目。",
                        graph.stats.techs, graph.stats.projects
                    )
                })
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground)
            },
        ))
        .child(when(
            move || !query.get().trim().is_empty(),
            move || {
                view()
                    .flex_col()
                    .gap_2()
                    .child(
                        text("技术 → 项目")
                            .text_size(px(13.0))
                            .font_weight(FontWeight::SEMIBOLD),
                    )
                    .child(each(
                        move || {
                            engine::graph::tech_adoption(
                                &data.get().unwrap_or_default(),
                                &query.get(),
                            )
                            .techs
                        },
                        |tech| tech.tech.clone(),
                        |tech, _| {
                            view()
                                .flex_col()
                                .gap_1()
                                .py_1()
                                .child(
                                    text(move || tech.get().tech.clone())
                                        .text_size(px(12.0))
                                        .font_weight(FontWeight::SEMIBOLD),
                                )
                                .child(each(
                                    move || tech.get().projects,
                                    |project| project.project.clone(),
                                    |project, _| {
                                        view()
                                            .flex_row()
                                            .items_center()
                                            .gap_2()
                                            .child(
                                                text(move || project.get().project.clone())
                                                    .text_size(px(11.0))
                                                    .flex_1(),
                                            )
                                            .child(
                                                text(move || {
                                                    let project = project.get();
                                                    format!(
                                                        "{} · {}",
                                                        project.version, project.section
                                                    )
                                                })
                                                .text_size(px(10.0))
                                                .text_color(move || theme().muted_foreground),
                                            )
                                    },
                                ))
                        },
                    ))
                    .child(
                        text("项目 → 技术")
                            .text_size(px(13.0))
                            .font_weight(FontWeight::SEMIBOLD),
                    )
                    .child(each(
                        move || {
                            engine::graph::tech_adoption(
                                &data.get().unwrap_or_default(),
                                &query.get(),
                            )
                            .projects
                        },
                        |project| project.project.clone(),
                        |project, _| {
                            view()
                                .flex_col()
                                .gap_1()
                                .py_1()
                                .child(
                                    text(move || project.get().project.clone())
                                        .text_size(px(12.0))
                                        .font_weight(FontWeight::SEMIBOLD),
                                )
                                .child(
                                    text(move || {
                                        project
                                            .get()
                                            .techs
                                            .iter()
                                            .map(|tech| {
                                                format!("{}@{}", tech.tech, tech.version)
                                            })
                                            .collect::<Vec<_>>()
                                            .join(" · ")
                                    })
                                    .text_size(px(11.0))
                                    .text_color(move || theme().muted_foreground),
                                )
                        },
                    ))
            },
        ))
}
