//! GitHub 仓库浏览：仓库列表 + 最近提交（需要登录 token）。

use std::sync::{Arc, Mutex};

use nsh_base::theme;
use nsh_core::prelude::*;

use crate::engine::github::{CommitSummary, RepoSummary, first_line, short_sha};
use crate::views::remote::{header, RemoteState};

pub fn panel(
    repos: RemoteState<Vec<RepoSummary>>,
    commits: RemoteState<Vec<CommitSummary>>,
    selected: Signal<String>,
    selected_repo: Arc<Mutex<String>>,
    logged_in: bool,
) -> impl IntoElement {
    let repo_data = repos.data;
    let commit_data = commits.data;
    let commits_for_rows = commits.clone();
    let selected_repo_for_rows = selected_repo.clone();
    view()
        .flex_col()
        .gap_2()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(10.0))
        .child(when(
            move || !logged_in,
            move || {
                text("未登录：回到首页点「GitHub 登录」后再进这个应用。")
                    .text_size(px(12.0))
                    .text_color(move || theme().muted_foreground)
            },
        ))
        .child(header(&repos, "加载我的仓库"))
        .child(
            text(move || {
                let all = repo_data.get().unwrap_or_default();
                if all.len() > 100 {
                    format!("显示前 100 个（共 {} 个，按最近更新排序）", all.len())
                } else {
                    String::new()
                }
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(each(
            move || {
                let mut all = repo_data.get().unwrap_or_default();
                all.truncate(100);
                all
            },
            |repo: &RepoSummary| repo.full_name.clone(),
            move |repo: ReadSignal<RepoSummary>, _| {
                let name = repo.get().full_name.clone();
                let pick_name = name.clone();
                let selected_repo = selected_repo_for_rows.clone();
                let commits = commits_for_rows.clone();
                view()
                    .flex_col()
                    .gap_1()
                    .py_1()
                    .border_b_1()
                    .border_color(move || theme().border)
                    .active(|s| s.opacity(0.7))
                    .on_press(move || {
                        if let Ok(mut guard) = selected_repo.lock() {
                            *guard = pick_name.clone();
                        }
                        selected.set(pick_name.clone());
                        commits.restart();
                    })
                    .child(
                        text(move || repo.get().full_name.clone())
                            .text_size(px(13.0))
                            .font_weight(FontWeight::SEMIBOLD),
                    )
                    .child(
                        text(move || repo.get().description.clone().unwrap_or_default())
                            .text_size(px(11.0))
                            .text_color(move || theme().muted_foreground),
                    )
                    .child(
                        text(move || {
                            let item = repo.get();
                            let mut meta = format!(
                                "{} · ★{} · {}",
                                item.language.clone().unwrap_or_else(|| "?".into()),
                                item.stargazers_count,
                                item.pushed_at.chars().take(10).collect::<String>()
                            );
                            if item.private {
                                meta.push_str(" · 私有");
                            }
                            if item.fork {
                                meta.push_str(" · fork");
                            }
                            if item.archived {
                                meta.push_str(" · 已归档");
                            }
                            meta
                        })
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                    )
            },
        ))
        .child(when(
            move || !selected.get().is_empty(),
            move || {
                let title = selected.get();
                view()
                    .flex_col()
                    .gap_1()
                    .pt_2()
                    .child(
                        text(format!("{title} 的最近提交"))
                            .text_size(px(13.0))
                            .font_weight(FontWeight::SEMIBOLD),
                    )
                    .child(header(&commits, "加载提交"))
                    .child(each(
                        move || commit_data.get().unwrap_or_default(),
                        |commit: &CommitSummary| commit.sha.clone(),
                        |commit: ReadSignal<CommitSummary>, _| {
                            view()
                                .flex_col()
                                .gap_1()
                                .py_1()
                                .border_b_1()
                                .border_color(move || theme().border)
                                .child(
                                    text(move || {
                                        let commit = commit.get();
                                        format!(
                                            "{} {}",
                                            short_sha(&commit.sha),
                                            first_line(&commit.commit.message)
                                        )
                                    })
                                    .text_size(px(12.0)),
                                )
                                .child(
                                    text(move || {
                                        let commit = commit.get();
                                        let author = commit
                                            .commit
                                            .author
                                            .as_ref()
                                            .map(|person| person.name.clone())
                                            .unwrap_or_default();
                                        let date = commit
                                            .commit
                                            .author
                                            .as_ref()
                                            .map(|person| person.date.chars().take(10).collect::<String>())
                                            .unwrap_or_default();
                                        format!("{author} · {date}")
                                    })
                                    .text_size(px(10.0))
                                    .text_color(move || theme().muted_foreground),
                                )
                        },
                    ))
            },
        ))
}
