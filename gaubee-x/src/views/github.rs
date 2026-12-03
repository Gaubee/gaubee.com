//! GitHub 仓库浏览：仓库列表 + 最近提交（需要登录 token）。

use std::rc::Rc;
use std::sync::{Arc, Mutex};

use nsh_base::theme;
use nsh_core::prelude::*;

use crate::ui::{Squircle, empty_state};

use crate::engine::github::{
    CommitSummary, ContentEntry, IssueItem, RepoSummary, first_line, short_sha,
};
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
        .rounded(px(16.0)).squircle()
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
                    .transition()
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

/// 读取到的文件内容快照。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileText {
    pub path: String,
    pub text: String,
}

/// 只读文件浏览：仓库 → 目录 → 文件内容。
#[allow(clippy::too_many_arguments)]
pub fn files_panel(
    repos: RemoteState<Vec<RepoSummary>>,
    entries: RemoteState<Vec<ContentEntry>>,
    file: RemoteState<FileText>,
    selected: Signal<String>,
    path: Signal<String>,
    selected_repo: Arc<Mutex<String>>,
    path_ref: Arc<Mutex<String>>,
    file_ref: Arc<Mutex<String>>,
    logged_in: bool,
) -> impl IntoElement {
    let repo_data = repos.data;
    let entry_data = entries.data;
    let file_data = file.data;
    let entries_for_pick = entries.clone();
    let selected_repo_for_pick = selected_repo.clone();
    let path_ref_for_pick = path_ref.clone();
    let file_ref_for_pick = file_ref.clone();
    let entries_for_rows = entries.clone();
    let entries_for_switch = entries.clone();
    let entries_for_dir = entries.clone();
    let file_for_rows = file.clone();
    let file_for_status = file.clone();
    let file_for_back = file.clone();
    let path_ref_for_rows = path_ref.clone();
    let file_ref_for_rows = file_ref.clone();

    view()
        .flex_col()
        .gap_2()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0)).squircle()
        .child(when(
            move || !logged_in,
            move || {
                text("未登录：回到首页点「GitHub 登录」后再进这个应用。")
                    .text_size(px(12.0))
                    .text_color(move || theme().muted_foreground)
            },
        ))
        .child(header(&repos, "加载我的仓库"))
        // 未选仓库：先选一个。
        .child(when(
            move || selected.get().is_empty(),
            move || {
                let selected_repo = selected_repo_for_pick.clone();
                let path_ref = path_ref_for_pick.clone();
                let file_ref = file_ref_for_pick.clone();
                let entries = entries_for_pick.clone();
                each(
                    move || {
                        let mut all = repo_data.get().unwrap_or_default();
                        all.truncate(100);
                        all
                    },
                    |repo: &RepoSummary| repo.full_name.clone(),
                    move |repo: ReadSignal<RepoSummary>, _| {
                        let name = repo.get().full_name.clone();
                        let pick = name.clone();
                        let selected_repo = selected_repo.clone();
                        let path_ref = path_ref.clone();
                        let file_ref = file_ref.clone();
                        let entries = entries.clone();
                        view()
                            .flex_col()
                            .gap_1()
                            .py_1()
                            .border_b_1()
                            .border_color(move || theme().border)
                            .transition()
                            .active(|s| s.opacity(0.7))
                            .on_press(move || {
                                if let Ok(mut guard) = selected_repo.lock() {
                                    *guard = pick.clone();
                                }
                                if let Ok(mut guard) = path_ref.lock() {
                                    guard.clear();
                                }
                                if let Ok(mut guard) = file_ref.lock() {
                                    guard.clear();
                                }
                                selected.set(pick.clone());
                                path.set(String::new());
                                entries.restart();
                            })
                            .child(
                                text(move || repo.get().full_name.clone())
                                    .text_size(px(13.0))
                                    .font_weight(FontWeight::SEMIBOLD),
                            )
                            .child(
                                text(move || {
                                    repo.get().description.clone().unwrap_or_default()
                                })
                                .text_size(px(11.0))
                                .text_color(move || theme().muted_foreground),
                            )
                    },
                )
            },
        ))
        // 已选仓库：面包屑 + 目录 / 文件独立页。
        .child(when(
            move || !selected.get().is_empty(),
            move || {
                let repo_name = selected.get();
                let current_path = path.get();
                let entries_switch = entries_for_switch.clone();
                let path_switch = path_ref_for_rows.clone();
                let file_switch = file_ref_for_rows.clone();
                let entries_parent = entries_for_switch.clone();
                let path_parent = path_ref_for_rows.clone();
                let entries_rows = entries_for_rows.clone();
                let path_rows = path_ref_for_rows.clone();
                let file_rows = file_for_rows.clone();
                let file_ref_rows = file_ref_for_rows.clone();
                let entries_dir = entries_for_dir.clone();
                let file_status = file_for_status.clone();
                let file_back = file_for_back.clone();
                let switch = move || {
                    if let Ok(mut guard) = path_switch.lock() {
                        guard.clear();
                    }
                    if let Ok(mut guard) = file_switch.lock() {
                        guard.clear();
                    }
                    selected.set(String::new());
                    path.set(String::new());
                    entries_switch.restart();
                };
                let parent_path = current_path
                    .rsplit_once('/')
                    .map(|(head, _)| head.to_string())
                    .unwrap_or_default();
                let goto_parent = move || {
                    if let Ok(mut guard) = path_parent.lock() {
                        *guard = parent_path.clone();
                    }
                    path.set(parent_path.clone());
                    entries_parent.restart();
                };
                view()
                    .flex_col()
                    .gap_2()
                    .child(
                        view()
                            .flex_row()
                            .items_center()
                            .gap_2()
                            .child(
                                text(if current_path.is_empty() {
                                    repo_name.clone()
                                } else {
                                    format!("{repo_name}/{current_path}")
                                })
                                .text_size(px(13.0))
                                .font_weight(FontWeight::SEMIBOLD)
                                .flex_1(),
                            )
                            .child(switch_button("切换仓库", switch))
                            .child(switch_button("↑ 上一级", goto_parent)),
                    )
                    // 目录页。
                    .child(when(
                        move || file_data.get().is_none(),
                        move || {
                            let entries_rows = entries_rows.clone();
                            let path_rows = path_rows.clone();
                            let file_rows = file_rows.clone();
                            let file_ref_rows = file_ref_rows.clone();
                            let file_status = file_status.clone();
                            view()
                                .flex_col()
                                .gap_2()
                                .child(header(&entries_dir, "加载目录"))
                                .child(each(
                                    move || entry_data.get().unwrap_or_default(),
                                    |entry: &ContentEntry| entry.path.clone(),
                                    move |entry: ReadSignal<ContentEntry>, _| {
                                        let item = entry.get();
                                        let is_dir = item.is_dir();
                                        let entry_path = item.path.clone();
                                        let label = if is_dir {
                                            format!("📁 {}", item.name)
                                        } else {
                                            format!("📄 {}", item.name)
                                        };
                                        let meta = if is_dir {
                                            "目录".to_string()
                                        } else if item.size > 0 {
                                            format!("{} 字节", item.size)
                                        } else {
                                            "文件".to_string()
                                        };
                                        let entries = entries_rows.clone();
                                        let path_ref = path_rows.clone();
                                        let file = file_rows.clone();
                                        let file_ref = file_ref_rows.clone();
                                        view()
                                            .flex_col()
                                            .gap_1()
                                            .py_1()
                                            .border_b_1()
                                            .border_color(move || theme().border)
                                            .active(|s| s.opacity(0.7))
                                            .on_press(move || {
                                                if is_dir {
                                                    if let Ok(mut guard) = path_ref.lock() {
                                                        *guard = entry_path.clone();
                                                    }
                                                    path.set(entry_path.clone());
                                                    entries.restart();
                                                } else {
                                                    if let Ok(mut guard) = file_ref.lock() {
                                                        *guard = entry_path.clone();
                                                    }
                                                    file.restart();
                                                }
                                            })
                                            .child(
                                                text(label)
                                                    .text_size(px(13.0))
                                                    .font_weight(FontWeight::SEMIBOLD),
                                            )
                                            .child(
                                                text(meta)
                                                    .text_size(px(10.0))
                                                    .text_color(move || {
                                                        theme().muted_foreground
                                                    }),
                                            )
                                    },
                                ))
                                .child(header(&file_status, "加载文件"))
                        },
                    ))
                    // 文件页：只显示正文与返回目录。
                    .child(when(
                        move || file_data.get().is_some(),
                        move || {
                            let back = file_back.clone();
                            let snapshot = file_data.get().expect("checked");
                            let mut body = snapshot.text;
                            if body.chars().count() > 4000 {
                                body = body.chars().take(4000).collect::<String>();
                                body.push('…');
                            }
                            view()
                                .flex_col()
                                .gap_2()
                                .child(switch_button("← 返回目录", move || back.clear()))
                                .child(header(&file_back, "加载文件"))
                                .child(
                                    text(format!("{}（前 4000 字）", snapshot.path))
                                        .text_size(px(12.0))
                                        .font_weight(FontWeight::SEMIBOLD),
                                )
                                .child(text(body).text_size(px(11.0)))
                        },
                    ))
            },
        ))
}

fn switch_button(label: &'static str, action: impl Fn() + 'static) -> impl IntoElement {
    view()
        .px_3()
        .py_1()
        .rounded(px(8.0))
        .squircle()
        .transition()
        .bg(move || theme().muted)
        .on_press(move || action())
        .child(
            text(label)
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground),
        )
}

/// Issues / PR 只读列表：共享已选仓库，可切换打开/已关闭。
#[allow(clippy::too_many_arguments)]
pub fn issues_panel(
    repos: RemoteState<Vec<RepoSummary>>,
    issues: RemoteState<Vec<IssueItem>>,
    selected: Signal<String>,
    issue_state: Signal<String>,
    issue_state_ref: Arc<Mutex<String>>,
    selected_repo: Arc<Mutex<String>>,
    open_url: Rc<dyn Fn(String)>,
    logged_in: bool,
) -> impl IntoElement {
    let repo_data = repos.data;
    let issue_data = issues.data;
    let issues_for_pick = issues.clone();
    let selected_repo_for_pick = selected_repo.clone();
    let state_ref_for_pick = issue_state_ref.clone();
    let issues_for_switch = issues.clone();
    let selected_repo_for_switch = selected_repo.clone();
    let state_ref_for_switch = issue_state_ref.clone();
    let state_ref_for_tabs = issue_state_ref.clone();
    let issues_for_tabs = issues.clone();
    let open_url_for_rows = open_url.clone();

    view()
        .flex_col()
        .gap_2()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0)).squircle()
        .child(when(
            move || !logged_in,
            move || {
                text("未登录：回到首页点「GitHub 登录」后再进这个应用。")
                    .text_size(px(12.0))
                    .text_color(move || theme().muted_foreground)
            },
        ))
        .child(header(&repos, "加载我的仓库"))
        .child(when(
            move || selected.get().is_empty(),
            move || {
                let selected_repo = selected_repo_for_pick.clone();
                let state_ref = state_ref_for_pick.clone();
                let issues = issues_for_pick.clone();
                each(
                    move || {
                        let mut all = repo_data.get().unwrap_or_default();
                        all.truncate(100);
                        all
                    },
                    |repo: &RepoSummary| repo.full_name.clone(),
                    move |repo: ReadSignal<RepoSummary>, _| {
                        let name = repo.get().full_name.clone();
                        let pick = name.clone();
                        let selected_repo = selected_repo.clone();
                        let state_ref = state_ref.clone();
                        let issues = issues.clone();
                        view()
                            .flex_col()
                            .gap_1()
                            .py_1()
                            .border_b_1()
                            .border_color(move || theme().border)
                            .transition()
                            .active(|s| s.opacity(0.7))
                            .on_press(move || {
                                if let Ok(mut guard) = selected_repo.lock() {
                                    *guard = pick.clone();
                                }
                                if let Ok(mut guard) = state_ref.lock() {
                                    *guard = "open".to_string();
                                }
                                issue_state.set("open".to_string());
                                selected.set(pick.clone());
                                issues.restart();
                            })
                            .child(
                                text(move || repo.get().full_name.clone())
                                    .text_size(px(13.0))
                                    .font_weight(FontWeight::SEMIBOLD),
                            )
                            .child(
                                text(move || {
                                    repo.get().description.clone().unwrap_or_default()
                                })
                                .text_size(px(11.0))
                                .text_color(move || theme().muted_foreground),
                            )
                    },
                )
            },
        ))
        .child(when(
            move || !selected.get().is_empty(),
            move || {
                let repo_name = selected.get();
                let issues_switch = issues_for_switch.clone();
                let selected_repo = selected_repo_for_switch.clone();
                let state_ref = state_ref_for_switch.clone();
                let open_url_for_rows = open_url_for_rows.clone();
                let switch = move || {
                    if let Ok(mut guard) = selected_repo.lock() {
                        guard.clear();
                    }
                    if let Ok(mut guard) = state_ref.lock() {
                        *guard = "open".to_string();
                    }
                    selected.set(String::new());
                    issue_state.set("open".to_string());
                    issues_switch.clear();
                };
                view()
                    .flex_col()
                    .gap_2()
                    .child(
                        view()
                            .flex_row()
                            .items_center()
                            .gap_2()
                            .child(
                                text(repo_name.clone())
                                    .text_size(px(13.0))
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .flex_1(),
                            )
                            .child(switch_button("切换仓库", switch)),
                    )
                    .child(
                        view()
                            .flex_row()
                            .gap_1()
                            .child(state_chip(
                                issue_state,
                                state_ref_for_tabs.clone(),
                                issues_for_tabs.clone(),
                                "open",
                                "打开",
                            ))
                            .child(state_chip(
                                issue_state,
                                state_ref_for_tabs.clone(),
                                issues_for_tabs.clone(),
                                "closed",
                                "已关闭",
                            )),
                    )
                    .child(header(&issues, "加载 Issues / PR"))
                    .child(each(
                        move || issue_data.get().unwrap_or_default(),
                        |item: &IssueItem| item.number.to_string(),
                        move |item: ReadSignal<IssueItem>, _| {
                            let open_url = open_url_for_rows.clone();
                            issue_row(item, open_url)
                        },
                    ))
                    .child(when(
                        move || {
                            issue_data
                                .get()
                                .map(|items| items.is_empty())
                                .unwrap_or(false)
                        },
                        move || {
                            empty_state(
                                "inbox",
                                "没有 Issues 或 PR",
                                "切换「已关闭」或换一个仓库看看。",
                            )
                        },
                    ))
            },
        ))
}

fn state_chip(
    current: Signal<String>,
    state_ref: Arc<Mutex<String>>,
    issues: RemoteState<Vec<IssueItem>>,
    value: &'static str,
    label: &'static str,
) -> impl IntoElement {
    view()
        .px_3()
        .py_1()
        .rounded(px(999.0))
        .bg(move || {
            if current.get() == value {
                theme().accent
            } else {
                theme().muted
            }
        })
        .on_press(move || {
            if let Ok(mut guard) = state_ref.lock() {
                *guard = value.to_string();
            }
            current.set(value.to_string());
            issues.restart();
        })
        .child(
            text(label)
                .text_size(px(11.0))
                .text_color(move || {
                    if current.get() == value {
                        theme().accent_foreground
                    } else {
                        theme().muted_foreground
                    }
                }),
        )
}

fn issue_row(item: ReadSignal<IssueItem>, open_url: Rc<dyn Fn(String)>) -> impl IntoElement {
    let url = item.get().html_url.clone();
    let is_pr = item.get().is_pull_request();
    view()
        .flex_col()
        .gap_1()
        .py_1()
        .border_b_1()
        .border_color(move || theme().border)
        .transition()
        .active(|s| s.opacity(0.7))
        .on_press(move || {
            if !url.is_empty() {
                open_url(url.clone());
            }
        })
        .child(
            text(move || format!("#{} {}", item.get().number, item.get().title))
                .text_size(px(13.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .flex_wrap()
                .child(
                    text(if is_pr { "PR" } else { "Issue" })
                        .text_size(px(10.0))
                        .text_color(move || {
                            if is_pr {
                                theme().primary_foreground
                            } else {
                                theme().muted_foreground
                            }
                        })
                        .px_1()
                        .rounded(px(4.0))
                        .bg(move || {
                            if is_pr {
                                theme().primary
                            } else {
                                theme().muted
                            }
                        }),
                )
                .child(
                    text(move || {
                        let item = item.get();
                        format!(
                            "{} · {} 评论 · {}",
                            item.state,
                            item.comments,
                            item.updated_at.chars().take(10).collect::<String>()
                        )
                    })
                    .text_size(px(10.0))
                    .text_color(move || theme().muted_foreground),
                ),
        )
        .child(
            text(move || {
                item.get()
                    .labels
                    .iter()
                    .map(|label| label.name.clone())
                    .collect::<Vec<_>>()
                    .join(" · ")
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
}
