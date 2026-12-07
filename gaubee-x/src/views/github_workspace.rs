//! GitHub 工作区：仓库浏览器 + 概览 / 文件 / Issues / 编辑四个工作面。
//!
//! 与旧的四个独立 app 的区别：当前仓库是全局上下文，四个 tab 共用；
//! 桌面是「侧栏列表 + 右侧工作区」，移动是「列表 / 概览 + 四段导航」。

use std::rc::Rc;
use std::sync::{Arc, Mutex};

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine::github::{
    self, CommitSummary, ContentEntry, IssueItem, RepoFilter, RepoSummary, description_text,
    first_line, is_temp_repo, language_label, repo_counts, short_sha,
};
use crate::engine::model::human_bytes;
use crate::ui::{Glass, Squircle, empty_state, icon_at, kubai_icon};
use crate::views::github::FileText;
use crate::views::github_edit::EditState;
use crate::views::remote::RemoteState;
use crate::views::stars::fmt_stars;

const MONO: &str = "SF Mono, Menlo, Consolas, monospace";
const REPO_LIMIT: usize = 30;
const COMMIT_LIMIT: usize = 8;

/// 四个工作面。`repos` 在选中仓库后显示概览。
pub const GITHUB_TABS: [(&str, &str, &str); 4] = [
    ("repos", "概览", "github-tab-repos"),
    ("files", "文件", "github-tab-files"),
    ("issues", "Issues", "github-tab-issues"),
    ("edit", "编辑", "github-tab-edit"),
];

#[derive(Clone)]
pub struct GithubView {
    pub repos: RemoteState<Vec<RepoSummary>>,
    pub commits: RemoteState<Vec<CommitSummary>>,
    pub entries: RemoteState<Vec<ContentEntry>>,
    pub file: RemoteState<FileText>,
    pub issues: RemoteState<Vec<IssueItem>>,
    pub selected: Signal<String>,
    pub selected_repo: Arc<Mutex<String>>,
    /// 最近一次由本工作区主动选择的仓库；终端 `use` 改变 selected 时
    /// 由 lib.rs 的 effect 负责清理派生态。
    pub last_selected: Signal<String>,
    pub section: Signal<&'static str>,
    pub query: Signal<String>,
    pub filter: Signal<&'static str>,
    pub temp_open: Signal<bool>,
    pub show_list: Signal<bool>,
    pub path: Signal<String>,
    pub path_ref: Arc<Mutex<String>>,
    pub file_ref: Arc<Mutex<String>>,
    pub issue_state: Signal<String>,
    pub issue_state_ref: Arc<Mutex<String>>,
    pub edit: EditState,
    pub open_url: Rc<dyn Fn(String)>,
    pub login: Signal<Option<String>>,
    pub logged_in: bool,
    pub start_login: Rc<dyn Fn()>,
}

fn desktop() -> bool {
    window().width.0 >= 1024.0
}

pub fn workspace(state: GithubView) -> impl IntoElement {
    if state.logged_in {
        state.repos.ensure_loaded();
    }
    let desktop_state = state.clone();
    let mobile_state = state.clone();
    let login_state = state.clone();
    view()
        .flex_col()
        .gap_3()
        .child(when(move || !login_state.logged_in, {
            let state = login_state.clone();
            move || {
                let state = state.clone();
                login_fallback(state)
            }
        }))
        .child(when(move || login_state.logged_in && desktop(), {
            let state = desktop_state.clone();
            move || {
                let state = state.clone();
                desktop_layout(state)
            }
        }))
        .child(when(move || login_state.logged_in && !desktop(), {
            let state = mobile_state.clone();
            move || {
                let state = state.clone();
                mobile_layout(state)
            }
        }))
}

fn desktop_layout(state: GithubView) -> impl IntoElement {
    let sidebar_state = state.clone();
    let main_state = state.clone();
    view()
        .flex_row()
        .items_start()
        .gap_5()
        .child(
            view()
                .w(px(300.0))
                .flex_shrink_0()
                .flex_col()
                .gap_3()
                .child(sidebar(sidebar_state)),
        )
        .child(
            view()
                .flex_1()
                .flex_col()
                .gap_3()
                .child(tabs(main_state.clone()))
                .child(section_stack(main_state)),
        )
}

fn mobile_layout(state: GithubView) -> impl IntoElement {
    let list_state = state.clone();
    let content_state = state.clone();
    let section = state.section;
    let selected = state.selected;
    let show_list = state.show_list;
    let picker = move || {
        section.get() == "repos" && (selected.get().is_empty() || show_list.get())
    };
    let picker_state = list_state.clone();
    let content = move || {
        !(section.get() == "repos" && (selected.get().is_empty() || show_list.get()))
    };
    view()
        .flex_col()
        .gap_3()
        .child(tabs(state))
        .child(when(picker, move || repo_picker(picker_state.clone())))
        .child(when(content, move || section_stack(content_state.clone())))
}

fn tabs(state: GithubView) -> impl IntoElement {
    let section = state.section;
    let selected = state.selected;
    view()
        .flex_row()
        .gap_1()
        .p_1()
        .rounded(px(12.0))
        .squircle()
        .glass()
        .border_1()
        .border_color(move || theme().border)
        .children(GITHUB_TABS.iter().copied().map(|(id, label, test_id)| {
            view()
                .flex_1()
                .min_h(px(44.0))
                .items_center()
                .justify_center()
                .rounded(px(8.0))
                .squircle()
                .border_1()
                .test_id(test_id)
                .bg(move || {
                    if section.get() == id {
                        theme().card
                    } else {
                        AdaptiveColor::TRANSPARENT
                    }
                })
                .border_color(move || {
                    if section.get() == id {
                        theme().border
                    } else {
                        AdaptiveColor::TRANSPARENT
                    }
                })
                .text_color(move || {
                    if section.get() == id {
                        theme().foreground
                    } else {
                        theme().muted_foreground
                    }
                })
                .transition()
                .active(|s| s.opacity(0.7))
                .on_press(move || section.set(id))
                .child(
                    text(move || {
                        if id == "repos" && selected.get().is_empty() && !desktop() {
                            "仓库".to_string()
                        } else {
                            label.to_string()
                        }
                    })
                    .text_size(px(11.0))
                    .font_weight(FontWeight::MEDIUM),
                )
        }))
}

fn section_stack(state: GithubView) -> impl IntoElement {
    let repos_sec = state.section;
    let files_sec = state.section;
    let issues_sec = state.section;
    let edit_sec = state.section;
    let repos_state = state.clone();
    let files_state = state.clone();
    let issues_state = state.clone();
    let edit_state = state.clone();
    view()
        .flex_col()
        .gap_3()
        .child(when(move || repos_sec.get() == "repos", move || {
            let state = repos_state.clone();
            repo_main(state)
        }))
        .child(when(move || files_sec.get() == "files", move || {
            let state = files_state.clone();
            files_section(state)
        }))
        .child(when(move || issues_sec.get() == "issues", move || {
            let state = issues_state.clone();
            issues_section(state)
        }))
        .child(when(move || edit_sec.get() == "edit", move || {
            let state = edit_state.clone();
            edit_section(state)
        }))
}

fn sidebar(state: GithubView) -> impl IntoElement {
    let list_state = state.clone();
    let summary_state = state.clone();
    view()
        .flex_col()
        .gap_3()
        .child(account_card(state.clone()))
        .child(search_field(state.clone(), "github-repo-search"))
        .child(filter_chips(state.clone()))
        .child(repo_summary(summary_state))
        .child(repo_list(list_state))
        .child(
            text("只读连接 · 不写入、不修改")
                .text_size(px(10.0))
                .text_color(move || theme().muted_foreground),
        )
}

fn account_card(state: GithubView) -> impl IntoElement {
    let login = state.login;
    let repos = state.repos.data;
    view()
        .flex_row()
        .items_center()
        .gap_3()
        .p_3()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .squircle()
        .child(
            view()
                .w(px(40.0))
                .h(px(40.0))
                .items_center()
                .justify_center()
                .rounded(px(12.0))
                .bg(move || theme().muted)
                .child(kubai_icon("github-repos", 28.0)),
        )
        .child(
            view()
                .flex_col()
                .gap_1()
                .flex_1()
                .child(
                    text(move || match login.get() {
                        Some(login) => format!("@{login}"),
                        None => "未登录".to_string(),
                    })
                    .text_size(px(13.0))
                    .font_weight(FontWeight::BOLD),
                )
                .child(
                    text(move || {
                        let count = repos.get().map(|list| list.len()).unwrap_or(0);
                        if count > 0 {
                            format!("{count} 个仓库 · repo 只读")
                        } else {
                            "正在读取仓库…".to_string()
                        }
                    })
                    .text_size(px(10.0))
                    .text_color(move || theme().muted_foreground),
                ),
        )
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_1()
                .child(
                    view()
                        .w(px(6.0))
                        .h(px(6.0))
                        .rounded(px(999.0))
                        .bg(move || theme().primary),
                )
                .child(
                    text("已连接")
                        .text_size(px(10.0))
                        .text_color(move || theme().primary),
                ),
        )
}

fn search_field(state: GithubView, test_id: &'static str) -> impl IntoElement {
    view().child(
        input()
            .test_id(test_id)
            .value(move || state.query.get())
            .placeholder("搜索仓库")
            .px_3()
            .py_2()
            .glass_field()
            .border_1()
            .border_color(move || theme().border)
            .rounded(px(12.0))
            .squircle()
            .text_size(px(13.0))
            .text_color(move || theme().foreground)
            .on_change(move |text: &str| state.query.set(text.to_string())),
    )
}

fn filter_chips(state: GithubView) -> impl IntoElement {
    let counts = state.repos.data;
    let filter = state.filter;
    let items: [(&'static str, &'static str, &'static str); 4] = [
        ("all", "全部", "github-filter-all"),
        ("private", "私有", "github-filter-private"),
        ("fork", "Fork", "github-filter-fork"),
        ("archived", "已归档", "github-filter-archived"),
    ];
    view()
        .flex_row()
        .flex_wrap()
        .gap_1()
        .children(items.iter().copied().map(|(id, label, test_id)| {
            view()
                .test_id(test_id)
                .min_h(px(44.0))
                .items_center()
                .justify_center()
                .px_3()
                .rounded(px(999.0))
                .squircle()
                .bg(move || {
                    if filter.get() == id {
                        theme().primary.opacity(0.12)
                    } else {
                        theme().muted
                    }
                })
                .text_color(move || {
                    if filter.get() == id {
                        theme().primary
                    } else {
                        theme().muted_foreground
                    }
                })
                .on_press(move || filter.set(id))
                .child(
                    text(move || {
                        let repo_counts = counts
                            .get()
                            .as_deref()
                            .map(repo_counts)
                            .unwrap_or_default();
                        let count = match id {
                            "private" => repo_counts.private,
                            "fork" => repo_counts.fork,
                            "archived" => repo_counts.archived,
                            _ => repo_counts.all,
                        };
                        format!("{label} {count}")
                    })
                    .text_size(px(11.0))
                    .font_weight(FontWeight::MEDIUM),
                )
        }))
}

fn repo_summary(state: GithubView) -> impl IntoElement {
    let data = state.repos.data;
    let status = state.repos.status;
    view()
        .flex_col()
        .gap_1()
        .child(
            text(move || {
                let all = data.get().unwrap_or_default();
                let visible = visible_repos_from(&all, state.query.get().as_str(), state.filter.get());
                let shown = visible.len().min(REPO_LIMIT);
                if all.len() > shown {
                    format!("显示最近 {shown} 个 · 共 {} · 按最近更新", all.len())
                } else {
                    format!("共 {} 个仓库 · 按最近更新", all.len())
                }
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(
            text(move || status.get())
                .text_size(px(10.0))
                .text_color(move || theme().muted_foreground),
        )
}

fn visible_repos_from(repos: &[RepoSummary], query: &str, filter: &str) -> Vec<RepoSummary> {
    let filter = RepoFilter::from_id(filter);
    let mut list = github::filter_repos(repos, query, filter);
    if query.trim().is_empty() && filter == RepoFilter::All {
        list.retain(|repo| !is_temp_repo(&repo.full_name));
    }
    list
}

fn visible_repos(state: &GithubView) -> Vec<RepoSummary> {
    let all = state.repos.data.get().unwrap_or_default();
    let mut list = visible_repos_from(&all, &state.query.get(), state.filter.get());
    list.truncate(REPO_LIMIT);
    list
}

fn temp_repos(state: &GithubView) -> Vec<RepoSummary> {
    if !state.query.get().trim().is_empty() || RepoFilter::from_id(state.filter.get()) != RepoFilter::All
    {
        return Vec::new();
    }
    let all = state.repos.data.get().unwrap_or_default();
    all.into_iter()
        .filter(|repo| is_temp_repo(&repo.full_name))
        .collect()
}

fn repo_list(state: GithubView) -> impl IntoElement {
    let list_state = state.clone();
    let temp_state = state.clone();
    let empty_state_view = state.clone();
    view()
        .flex_col()
        .child(when(
            move || list_state.repos.data.get().is_none() && list_state.repos.busy.get(),
            move || {
                view()
                    .flex_col()
                    .gap_2()
                    .children((0..3).map(|_| {
                        view()
                            .flex_col()
                            .gap_1()
                            .py_2()
                            .child(
                                view()
                                    .h(px(12.0))
                                    .w(px(180.0))
                                    .rounded(px(4.0))
                                    .bg(move || theme().muted),
                            )
                            .child(
                                view()
                                    .h(px(10.0))
                                    .w(px(110.0))
                                    .rounded(px(4.0))
                                    .bg(move || theme().muted),
                            )
                    }))
            },
        ))
        .child(when(
            move || list_state.repos.data.get().is_none() && !list_state.repos.busy.get(),
            {
                let state = empty_state_view.clone();
                move || load_repos_empty(state.clone())
            },
        ))
        .child(when(
            move || list_state.repos.data.get().is_some(),
            {
                let state = list_state.clone();
                move || {
                    let state_for_rows = state.clone();
                    let temp = state.clone();
                    let temp_count = state.repos.data.get().unwrap_or_default();
                    let temp_count = repo_counts(&temp_count).temp;
                    view()
                        .flex_col()
                        .child(each(
                            move || visible_repos(&state_for_rows),
                            |repo: &RepoSummary| repo.full_name.clone(),
                            {
                                let state = state.clone();
                                move |repo: ReadSignal<RepoSummary>, _| repo_row(state.clone(), repo)
                            },
                        ))
                        .child(when(
                            move || temp_count > 0,
                            {
                                let state = temp.clone();
                                move || temp_group(state.clone(), temp_count)
                            },
                        ))
                        .child(when(
                            move || {
                                state
                                    .repos
                                    .data
                                    .get()
                                    .map(|list| list.is_empty())
                                    .unwrap_or(false)
                            },
                            move || {
                                empty_state(
                                    "repo",
                                    "还没有仓库",
                                    "这个 GitHub 账号下没有可读取的仓库。",
                                )
                            },
                        ))
                }
            },
        ))
        .child(when(
            move || {
                list_state.repos.data.get().is_some()
                    && visible_repos(&list_state).is_empty()
                    && temp_repos(&temp_state).is_empty()
            },
            move || {
                empty_state(
                    "search",
                    "没有匹配的仓库",
                    "换一个关键词，或切换到「全部」。",
                )
            },
        ))
}

fn load_repos_empty(state: GithubView) -> impl IntoElement {
    let status = state.repos.status;
    let loader = state.repos.loader();
    view()
        .flex_col()
        .items_center()
        .gap_3()
        .py_6()
        .child(
            view()
                .w(px(48.0))
                .h(px(48.0))
                .items_center()
                .justify_center()
                .rounded(px(24.0))
                .bg(move || theme().muted)
                .text_color(move || theme().muted_foreground)
                .child(icon_at("repo", 22.0)),
        )
        .child(
            text(move || status.get())
                .text_size(px(12.0))
                .text_color(move || theme().muted_foreground)
                .text_center(),
        )
        .child(
            view()
                .px_4()
                .py_2()
                .rounded(px(10.0))
                .bg(move || theme().primary)
                .on_press(move || loader())
                .child(
                    text("加载仓库")
                        .text_size(px(12.0))
                        .text_color(move || theme().primary_foreground),
                ),
        )
}

fn temp_group(state: GithubView, count: usize) -> impl IntoElement {
    let open = state.temp_open;
    let rows_state = state.clone();
    view()
        .flex_col()
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .py_2()
                .border_t_1()
                .border_color(move || theme().border)
                .on_press(move || open.set(!open.get()))
                .text_color(move || theme().muted_foreground)
                .child(icon_at("repo", 14.0))
                .child(
                    text(format!("临时仓库 · {count} 个"))
                        .text_size(px(11.0))
                        .font_weight(FontWeight::MEDIUM),
                )
                .child(
                    view()
                        .flex_1()
                        .items_end()
                        .child(icon_at("chevron-down", 14.0)),
                ),
        )
        .child(when(move || open.get(), move || {
            let cond_state = rows_state.clone();
            let row_state = rows_state.clone();
            view().flex_col().child(each(
                move || temp_repos(&cond_state),
                |repo: &RepoSummary| repo.full_name.clone(),
                move |repo: ReadSignal<RepoSummary>, _| repo_row(row_state.clone(), repo),
            ))
        }))
}

fn repo_row(state: GithubView, repo: ReadSignal<RepoSummary>) -> impl IntoElement {
    let name = repo.get().full_name.clone();
    let selected = state.selected;
    let selected_name = name.clone();
    let pick_state = state.clone();
    let pick_name = name.clone();
    view()
        .flex_row()
        .items_center()
        .gap_2()
        .py_3()
        .border_b_1()
        .border_color(move || theme().border)
        .bg(move || {
            if selected.get() == selected_name {
                theme().accent.opacity(0.10)
            } else {
                AdaptiveColor::TRANSPARENT
            }
        })
        .transition()
        .active(|s| s.opacity(0.7))
        .on_press(move || select_repo(&pick_state, pick_name.clone()))
        .child(
            view()
                .flex_col()
                .gap_1()
                .flex_1()
                .child(
                    text(move || repo.get().full_name.clone())
                        .font_family(MONO)
                        .text_size(px(12.0))
                        .font_weight(FontWeight::SEMIBOLD),
                )
                .child(
                    // 描述可能是 Markdown（线上有 `[OpenSpec](https://…)`）：
                    // 与概览共用同一份剥离函数，列表也不再直出链接目标。
                    text(move || description_text(repo.get().description.as_deref()))
                        .text_size(px(11.0))
                        .text_color(move || theme().muted_foreground),
                )
                .child(
                    view()
                        .flex_row()
                        .items_center()
                        .gap_2()
                        .flex_wrap()
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground)
                        .child(
                            text(move || {
                                let item = repo.get();
                                format!(
                                    "{} · ★{} · {}",
                                    language_label(item.language.as_deref()),
                                    fmt_stars(item.stargazers_count),
                                    item.pushed_at.chars().take(10).collect::<String>()
                                )
                            })
                            .text_size(px(10.0)),
                        )
                        .child(when(
                            move || repo.get().private,
                            move || badge("私有", theme().muted, theme().muted_foreground),
                        ))
                        .child(when(
                            move || repo.get().archived,
                            move || badge("已归档", theme().muted, theme().muted_foreground),
                        )),
                ),
        )
        .child(icon_at("chevron-right", 16.0))
}

fn badge(
    label: impl IntoReactive<SharedString>,
    bg: AdaptiveColor,
    fg: AdaptiveColor,
) -> impl IntoElement {
    view()
        .px_2()
        .py_1()
        .rounded(px(999.0))
        .bg(move || bg)
        .text_color(move || fg)
        .child(text(label).text_size(px(9.0)).font_weight(FontWeight::MEDIUM))
}

fn select_repo(state: &GithubView, name: String) {
    if let Ok(mut guard) = state.selected_repo.lock() {
        *guard = name.clone();
    }
    state.selected.set(name.clone());
    state.last_selected.set(name);
    state.show_list.set(false);
    state.path.set(String::new());
    if let Ok(mut guard) = state.path_ref.lock() {
        guard.clear();
    }
    if let Ok(mut guard) = state.file_ref.lock() {
        guard.clear();
    }
    state.entries.clear();
    state.file.clear();
    state.issues.clear();
    state.commits.restart();
}

fn repo_picker(state: GithubView) -> impl IntoElement {
    let list_state = state.clone();
    let summary_state = state.clone();
    view()
        .flex_col()
        .gap_3()
        .child(search_field(state.clone(), "github-repo-search"))
        .child(filter_chips(state.clone()))
        .child(repo_list(list_state))
        .child(repo_summary(summary_state))
}

fn repo_main(state: GithubView) -> impl IntoElement {
    let detail_state = state.clone();
    let selected = state.selected;
    let welcome = state.clone();
    view()
        .flex_col()
        .gap_3()
        .child(when(move || !selected.get().is_empty(), move || {
            let state = detail_state.clone();
            repo_detail(state)
        }))
        .child(when(move || selected.get().is_empty(), move || welcome_card(welcome.clone())))
}

fn welcome_card(state: GithubView) -> impl IntoElement {
    let _ = state;
    view()
        .flex_col()
        .gap_3()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .squircle()
        .child(
            text("工作区")
                .text_size(px(10.0))
                .font_weight(FontWeight::BOLD)
                .text_color(move || theme().muted_foreground),
        )
        .child(
            text("从左侧选择一个仓库")
                .text_size(px(20.0))
                .font_weight(FontWeight::BOLD),
        )
        .child(
            text("选中后，这个仓库会保持在四个标签之间。")
                .text_size(px(12.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(
            view()
                .flex_row()
                .flex_wrap()
                .gap_2()
                .child(welcome_item("概览", "描述 · 语言 · 最近提交"))
                .child(welcome_item("文件", "目录 · 源码 · 编辑入口"))
                .child(welcome_item("Issues", "打开 / 已关闭 · PR"))
                .child(welcome_item("编辑", "读取 sha · 提交单文件")),
        )
}

fn welcome_item(title: &'static str, body: &'static str) -> impl IntoElement {
    view()
        .flex_col()
        .gap_1()
        .p_3()
        .w(px(220.0))
        .bg(move || theme().muted)
        .rounded(px(10.0))
        .squircle()
        .child(text(title).text_size(px(12.0)).font_weight(FontWeight::SEMIBOLD))
        .child(
            text(body)
                .text_size(px(10.0))
                .text_color(move || theme().muted_foreground),
        )
}

fn find_repo(state: &GithubView) -> Option<RepoSummary> {
    let selected = state.selected.get();
    state
        .repos
        .data
        .get()
        .unwrap_or_default()
        .into_iter()
        .find(|repo| repo.full_name == selected)
}

fn repo_detail(state: GithubView) -> impl IntoElement {
    let Some(repo) = find_repo(&state) else {
        return view().flex_col().child(load_repos_empty(state.clone()));
    };
    state.commits.ensure_loaded();
    let repo_for_actions = repo.clone();
    let open_url = state.open_url.clone();
    let section = state.section;
    let name = repo.full_name.clone();
    let commits = state.commits.data;
    let commits_status = state.commits.status;
    let commits_busy = state.commits.busy;
    let commits_loader = state.commits.loader();
    let open_repo_url = format!("https://github.com/{name}");
    let show_list = state.show_list;
    let description = description_text(repo.description.as_deref());
    let has_description = !description.trim().is_empty();
    view()
        .flex_col()
        .gap_3()
        // 移动端返回列表：小号文字返回，让「浏览文件」等主操作保持视觉主导，
        // 不再用整行灰条压过卡片。
        .child(when(move || !desktop(), move || {
            text_button("← 全部仓库", "github-repo-back-list", move || {
                show_list.set(true)
            })
        }))
        .child(
            view()
                .flex_col()
                .gap_2()
                .p_4()
                .bg(move || theme().card)
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(16.0))
                .squircle()
                .child(
                    text(move || repo_for_actions.full_name.clone())
                        .font_family(MONO)
                        .text_size(px(20.0))
                        .font_weight(FontWeight::BOLD),
                )
                // 无描述时给一句明确空态，而不是留下标题与元数据之间的空洞。
                .child(when(move || has_description, {
                    let description = description.clone();
                    move || {
                        text(description.clone())
                            .text_size(px(12.0))
                            .text_color(move || theme().muted_foreground)
                    }
                }))
                .child(when(move || !has_description, move || {
                    text("暂无仓库描述")
                        .text_size(px(12.0))
                        .text_color(move || theme().muted_foreground)
                }))
                .child(
                    view()
                        .flex_row()
                        .items_center()
                        .gap_2()
                        .flex_wrap()
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground)
                        .child(text(format!(
                            "{} · ★{} · 更新于 {} · {}",
                            language_label(repo_for_actions.language.as_deref()),
                            fmt_stars(repo_for_actions.stargazers_count),
                            repo_for_actions.pushed_at.chars().take(10).collect::<String>(),
                            if repo_for_actions.private { "私有" } else { "公开" }
                        )))
                        .child(when(
                            move || repo_for_actions.archived,
                            move || badge("已归档", theme().muted, theme().muted_foreground),
                        )),
                )
                .child(
                    view()
                        .flex_row()
                        .flex_wrap()
                        .gap_2()
                        // 「浏览文件」是概览的主操作（cobalt 实心），其余保持次级；
                        // 四个按钮统一 44px 高，方便触控。
                        .child(primary_action(
                            "浏览文件",
                            "github-repo-files",
                            {
                                let section = section;
                                move || section.set("files")
                            },
                        ))
                        .child(action_button(
                            "Issues",
                            "github-repo-issues",
                            {
                                let section = section;
                                move || section.set("issues")
                            },
                        ))
                        .child(action_button(
                            "编辑",
                            "github-repo-edit",
                            {
                                let section = section;
                                move || section.set("edit")
                            },
                        ))
                        .child(action_button(
                            "在 GitHub 打开",
                            "github-repo-open",
                            {
                                let open_url = open_url.clone();
                                let url = open_repo_url.clone();
                                move || open_url(url.clone())
                            },
                        )),
                ),
        )
        .child(
            view()
                .flex_col()
                .gap_2()
                .child(
                    view()
                        .flex_row()
                        .items_center()
                        .justify_between()
                        .child(
                            text("最近提交")
                                .text_size(px(15.0))
                                .font_weight(FontWeight::BOLD),
                        )
                        // 加载中只留一处提示（下方正文），这里不再叠一行
                        // 「加载中…」，避免同屏两句同义 loading。
                        .child(when(
                            move || commits.get().is_some() || !commits_busy.get(),
                            move || {
                                text(move || commits_status.get())
                                    .text_size(px(10.0))
                                    .text_color(move || theme().muted_foreground)
                            },
                        )),
                )
                .child(when(
                    move || commits.get().is_none() && commits_busy.get(),
                    move || {
                        text("加载提交…")
                            .text_size(px(12.0))
                            .text_color(move || theme().muted_foreground)
                    },
                ))
                .child(when(
                    move || commits.get().is_none() && !commits_busy.get(),
                    {
                        let loader = commits_loader.clone();
                        move || {
                            let loader = loader.clone();
                            action_button("加载提交", "github-commits-load", move || loader())
                        }
                    },
                ))
                .child(each(
                    move || {
                        commits
                            .get()
                            .unwrap_or_default()
                            .into_iter()
                            .take(COMMIT_LIMIT)
                            .collect::<Vec<CommitSummary>>()
                    },
                    |commit: &CommitSummary| commit.sha.clone(),
                    |commit: ReadSignal<CommitSummary>, _| commit_row(commit),
                )),
        )
}

fn commit_row(commit: ReadSignal<CommitSummary>) -> impl IntoElement {
    view()
        .flex_col()
        .gap_1()
        .py_2()
        .border_b_1()
        .border_color(move || theme().border)
        .child(
            text(move || first_line(&commit.get().commit.message))
                .text_size(px(12.0))
                .font_weight(FontWeight::MEDIUM),
        )
        .child(
            text(move || {
                let item = commit.get();
                let author = item
                    .commit
                    .author
                    .as_ref()
                    .map(|person| person.name.clone())
                    .unwrap_or_default();
                let date = item
                    .commit
                    .author
                    .as_ref()
                    .map(|person| person.date.chars().take(10).collect::<String>())
                    .unwrap_or_default();
                format!("{} · {} · {}", short_sha(&item.sha), author, date)
            })
            .font_family(MONO)
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
}

fn files_section(state: GithubView) -> impl IntoElement {
    if state.selected.get().is_empty() {
        return view().flex_col().child(no_repo(state, "文件"));
    }
    state.entries.ensure_loaded();
    let file = state.file.data;
    let file_state = state.clone();
    let dir_state = state.clone();
    view()
        .flex_col()
        .gap_3()
        .child(when(move || file.get().is_some(), move || {
            let state = file_state.clone();
            file_view(state)
        }))
        .child(when(move || file.get().is_none(), move || {
            let state = dir_state.clone();
            directory_view(state)
        }))
}

fn pathbar(state: &GithubView, path: &str) -> impl IntoElement {
    let repo = state.selected.get();
    let path = path.to_string();
    view()
        .flex_row()
        .items_center()
        .gap_2()
        .flex_wrap()
        .p_2()
        .bg(move || theme().muted)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(10.0))
        .squircle()
        .font_family(MONO)
        .text_color(move || theme().muted_foreground)
        .child(
            text(repo)
                .font_family(MONO)
                .text_size(px(11.0))
                .font_weight(FontWeight::SEMIBOLD)
                .text_color(move || theme().foreground),
        )
        .child(text("/").text_size(px(11.0)))
        .child(
            text(if path.is_empty() {
                "根目录".to_string()
            } else {
                path
            })
            .font_family(MONO)
            .text_size(px(11.0)),
        )
}

fn directory_view(state: GithubView) -> impl IntoElement {
    let entries = state.entries.data;
    let status = state.entries.status;
    let busy = state.entries.busy;
    let path = state.path;
    let rows_state = state.clone();
    let loader = state.entries.loader();
    let empty_state_data = state.clone();
    view()
        .flex_col()
        .gap_3()
        .child(
            view()
                .flex_row()
                .items_center()
                .justify_between()
                .gap_2()
                .child(pathbar(&state, &state.path.get()))
                .child(
                    view()
                        .flex_row()
                        .gap_1()
                        .child(small_button("刷新", "github-files-refresh", {
                            let loader = state.entries.loader();
                            move || loader()
                        }))
                        .child(when(move || !path.get().is_empty(), {
                            let state = state.clone();
                            move || small_button("根目录", "github-files-root", {
                                let state = state.clone();
                                move || {
                                    state.path.set(String::new());
                                    if let Ok(mut guard) = state.path_ref.lock() {
                                        guard.clear();
                                    }
                                    state.entries.restart();
                                }
                            })
                        })),
                ),
        )
        .child(
            view()
                .flex_row()
                .items_center()
                .justify_between()
                .child(
                    text("仓库文件")
                        .text_size(px(15.0))
                        .font_weight(FontWeight::BOLD),
                )
                .child(
                    text(move || status.get())
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                ),
        )
        .child(when(
            move || entries.get().is_none() && busy.get(),
            move || {
                text("加载目录…")
                    .text_size(px(12.0))
                    .text_color(move || theme().muted_foreground)
            },
        ))
        .child(when(
            move || entries.get().is_none() && !busy.get(),
            {
                let loader = loader.clone();
                move || {
                    let loader = loader.clone();
                    action_button("加载目录", "github-files-load", move || loader())
                }
            },
        ))
        .child(each(
            move || entries.get().unwrap_or_default(),
            |entry: &ContentEntry| entry.path.clone(),
            {
                let state = rows_state.clone();
                move |entry: ReadSignal<ContentEntry>, _| entry_row(state.clone(), entry)
            },
        ))
        .child(when(
            move || {
                entries
                    .get()
                    .map(|items| items.is_empty())
                    .unwrap_or(false)
            },
            move || empty_state("folder", "空目录", "这个目录里没有文件。"),
        ))
        .child(when(
            move || {
                empty_state_data
                    .file
                    .data
                    .get()
                    .is_none()
                    && path.get().is_empty()
            },
            move || {
                text("读取自所选仓库 · 只读；编辑请切到「编辑」。")
                    .text_size(px(10.0))
                    .text_color(move || theme().muted_foreground)
            },
        ))
}

fn entry_row(state: GithubView, entry: ReadSignal<ContentEntry>) -> impl IntoElement {
    let item = entry.get();
    let is_dir = item.is_dir();
    let path = item.path.clone();
    let row_state = state.clone();
    let row_path = path.clone();
    view()
        .flex_row()
        .items_center()
        .gap_2()
        .py_2()
        .border_b_1()
        .border_color(move || theme().border)
        .transition()
        .active(|s| s.opacity(0.7))
        .on_press(move || {
            if is_dir {
                row_state.path.set(row_path.clone());
                if let Ok(mut guard) = row_state.path_ref.lock() {
                    *guard = row_path.clone();
                }
                row_state.entries.restart();
            } else {
                if let Ok(mut guard) = row_state.file_ref.lock() {
                    *guard = row_path.clone();
                }
                row_state.file.restart();
            }
        })
        .child(
            view()
                .w(px(28.0))
                .h(px(28.0))
                .items_center()
                .justify_center()
                .rounded(px(8.0))
                .bg(move || {
                    if is_dir {
                        theme().primary.opacity(0.12)
                    } else {
                        theme().muted
                    }
                })
                .text_color(move || {
                    if is_dir {
                        theme().primary
                    } else {
                        theme().muted_foreground
                    }
                })
                .child(icon_at(if is_dir { "folder" } else { "file" }, 14.0)),
        )
        .child(
            view()
                .flex_col()
                .gap_1()
                .flex_1()
                .child(
                    text(move || entry.get().name.clone())
                        .font_family(MONO)
                        .text_size(px(12.0))
                        .font_weight(FontWeight::MEDIUM),
                )
                .child(
                    text(if is_dir {
                        "目录".to_string()
                    } else {
                        human_bytes(item.size)
                    })
                    .text_size(px(10.0))
                    .text_color(move || theme().muted_foreground),
                ),
        )
        .child(icon_at("chevron-right", 14.0))
}

fn file_view(state: GithubView) -> impl IntoElement {
    let Some(snapshot) = state.file.data.get() else {
        return view().flex_col();
    };
    let path = snapshot.path.clone();
    let repo = state.selected.get();
    let branch = find_repo(&state)
        .map(|item| item.default_branch)
        .filter(|branch| !branch.is_empty())
        .unwrap_or_else(|| "main".into());
    let open_url = state.open_url.clone();
    let url = format!("https://github.com/{repo}/blob/{branch}/{path}");
    let edit_state = state.clone();
    let back_state = state.clone();
    let edit_section = state.section;
    let mut body = snapshot.text;
    if body.chars().count() > 4000 {
        body = body.chars().take(4000).collect::<String>();
        body.push('…');
    }
    let lines: Vec<(usize, String)> = body
        .lines()
        .enumerate()
        .map(|(index, line)| (index, line.to_string()))
        .collect();
    let status = state.file.status;
    view()
        .flex_col()
        .gap_3()
        .child(
            view()
                .flex_row()
                .items_center()
                .justify_between()
                .gap_2()
                .child(pathbar(&state, &path))
                .child(
                    view()
                        .flex_row()
                        .gap_1()
                        .child(small_button("返回目录", "github-file-back", move || {
                            back_state.file.clear()
                        }))
                        .child(small_button("编辑", "github-file-edit", {
                            let edit = edit_state.edit.clone();
                            move || {
                                edit.path.set(path.clone());
                                edit_section.set("edit");
                            }
                        }))
                        .child(small_button("在 GitHub 打开", "github-file-open", move || {
                            open_url(url.clone())
                        })),
                ),
        )
        .child(
            text(move || status.get())
                .text_size(px(10.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(
            view()
                .flex_col()
                .p_3()
                .bg(move || theme().card)
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(12.0))
                .squircle()
                .child(each(
                    move || lines.clone(),
                    |(index, _): &(usize, String)| index.to_string(),
                    |line: ReadSignal<(usize, String)>, _| {
                        let (index, line_text) = line.get();
                        view()
                            .flex_row()
                            .items_start()
                            .gap_2()
                            .child(
                                text(format!("{:>4}", index + 1))
                                    .font_family(MONO)
                                    .text_size(px(10.0))
                                    .text_color(move || theme().muted_foreground),
                            )
                            .child(
                                text(line_text)
                                    .font_family(MONO)
                                    .text_size(px(11.0))
                                    .text_color(move || theme().foreground),
                            )
                    },
                )),
        )
}

fn issues_section(state: GithubView) -> impl IntoElement {
    if state.selected.get().is_empty() {
        return view().flex_col().child(no_repo(state, "Issues"));
    }
    state.issues.ensure_loaded();
    let issues = state.issues.data;
    let status = state.issues.status;
    let busy = state.issues.busy;
    let issue_state = state.issue_state;
    let issue_state_ref = state.issue_state_ref.clone();
    let issues_restart = state.issues.clone();
    let loader = state.issues.loader();
    let rows_state = state.clone();
    view()
        .flex_col()
        .gap_3()
        .child(
            view()
                .flex_row()
                .items_center()
                .justify_between()
                .gap_2()
                .child(
                    view()
                        .flex_row()
                        .items_center()
                        .gap_2()
                        .child(
                            text("Issues 与 PR")
                                .text_size(px(15.0))
                                .font_weight(FontWeight::BOLD),
                        )
                        .child(
                            text(move || {
                                format!(
                                    "{} 条",
                                    issues.get().map(|items| items.len()).unwrap_or(0)
                                )
                            })
                            .text_size(px(10.0))
                            .text_color(move || theme().muted_foreground),
                        ),
                )
                .child(
                    view()
                        .min_h(px(44.0))
                        .items_center()
                        .justify_center()
                        .px_3()
                        .rounded(px(10.0))
                        .squircle()
                        .bg(move || theme().muted)
                        .on_press(move || {
                            let next = if issue_state.get() == "open" {
                                "closed"
                            } else {
                                "open"
                            };
                            issue_state.set(next.to_string());
                            if let Ok(mut guard) = issue_state_ref.lock() {
                                *guard = next.to_string();
                            }
                            issues_restart.restart();
                        })
                        .child(
                            text(move || {
                                if issue_state.get() == "open" {
                                    "已关闭".to_string()
                                } else {
                                    "打开".to_string()
                                }
                            })
                            .text_size(px(11.0))
                            .text_color(move || theme().muted_foreground),
                        ),
                ),
        )
        .child(
            text(move || status.get())
                .text_size(px(10.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(when(
            move || issues.get().is_none() && busy.get(),
            move || {
                text("加载 Issues…")
                    .text_size(px(12.0))
                    .text_color(move || theme().muted_foreground)
            },
        ))
        .child(when(
            move || issues.get().is_none() && !busy.get(),
            {
                let loader = loader.clone();
                move || {
                    let loader = loader.clone();
                    action_button("加载 Issues / PR", "github-issues-load", move || loader())
                }
            },
        ))
        .child(each(
            move || issues.get().unwrap_or_default(),
            |item: &IssueItem| item.number.to_string(),
            {
                let state = rows_state.clone();
                move |item: ReadSignal<IssueItem>, _| issue_row(state.clone(), item)
            },
        ))
        .child(when(
            move || {
                issues
                    .get()
                    .map(|items| items.is_empty())
                    .unwrap_or(false)
            },
            move || empty_state("inbox", "没有 Issues 或 PR", "切换打开/已关闭，或换一个仓库看看。"),
        ))
        .child(
            text("当前只拉取最近 50 条 · 点击条目在 GitHub 中打开")
                .text_size(px(10.0))
                .text_color(move || theme().muted_foreground),
        )
}

fn issue_row(state: GithubView, item: ReadSignal<IssueItem>) -> impl IntoElement {
    let url = item.get().html_url.clone();
    let open_url = state.open_url.clone();
    let is_pr = item.get().is_pull_request();
    view()
        .flex_row()
        .items_start()
        .gap_2()
        .py_3()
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
            view()
                .w(px(28.0))
                .h(px(28.0))
                .items_center()
                .justify_center()
                .rounded(px(8.0))
                .bg(move || {
                    if is_pr {
                        theme().primary.opacity(0.12)
                    } else {
                        theme().muted
                    }
                })
                .text_color(move || {
                    if is_pr {
                        theme().primary
                    } else {
                        theme().muted_foreground
                    }
                })
                .child(icon_at(if is_pr { "branch" } else { "issue" }, 14.0)),
        )
        .child(
            view()
                .flex_col()
                .gap_1()
                .flex_1()
                .child(
                    text(move || item.get().title.clone())
                        .text_size(px(12.0))
                        .font_weight(FontWeight::MEDIUM),
                )
                .child(
                    view()
                        .flex_row()
                        .items_center()
                        .gap_2()
                        .flex_wrap()
                        .child(
                            text(move || format!("#{}", item.get().number))
                                .font_family(MONO)
                                .text_size(px(10.0))
                                .text_color(move || theme().muted_foreground),
                        )
                        .child(if is_pr {
                            badge("PR", theme().primary.opacity(0.12), theme().primary)
                        } else {
                            badge("Issue", theme().muted, theme().muted_foreground)
                        })
                        .child(
                            text(move || {
                                let item = item.get();
                                format!(
                                    "{} 评论 · 更新于 {}",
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
                ),
        )
        .child(icon_at("external", 14.0))
}

fn edit_section(state: GithubView) -> AnyElement {
    if state.selected.get().is_empty() {
        return view().flex_col().child(no_repo(state, "编辑")).into_element();
    }
    crate::views::github_edit::panel(
        state.edit.clone(),
        state.selected,
        state.open_url.clone(),
        state.logged_in,
    )
    .into_element()
}

fn no_repo(state: GithubView, label: &'static str) -> impl IntoElement {
    let section = state.section;
    let show_list = state.show_list;
    view()
        .flex_col()
        .items_center()
        .gap_3()
        .p_6()
        .child(
            view()
                .w(px(48.0))
                .h(px(48.0))
                .items_center()
                .justify_center()
                .rounded(px(24.0))
                .bg(move || theme().muted)
                .text_color(move || theme().muted_foreground)
                .child(icon_at("repo", 22.0)),
        )
        .child(
            text("还没有选择仓库")
                .text_size(px(15.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(
            text(format!("先在「仓库」里选一个仓库，再查看{label}。"))
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground)
                .text_center(),
        )
        .child(
            view()
                .px_4()
                .py_2()
                .rounded(px(10.0))
                .bg(move || theme().primary)
                .on_press(move || {
                    section.set("repos");
                    show_list.set(true);
                })
                .child(
                    text("选择仓库")
                        .text_size(px(12.0))
                        .text_color(move || theme().primary_foreground),
                ),
        )
}

fn login_fallback(state: GithubView) -> impl IntoElement {
    let start_login = state.start_login.clone();
    view()
        .flex_col()
        .items_center()
        .gap_3()
        .p_6()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .squircle()
        .child(
            text("未登录 GitHub")
                .text_size(px(15.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(
            text("登录后才能读取仓库、文件与 Issues。")
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(
            view()
                .px_4()
                .py_2()
                .rounded(px(10.0))
                .bg(move || theme().primary)
                .on_press(move || start_login())
                .child(
                    text("登录 GitHub")
                        .text_size(px(12.0))
                        .text_color(move || theme().primary_foreground),
                ),
        )
}

fn action_button(
    label: &'static str,
    test_id: &'static str,
    action: impl Fn() + 'static,
) -> impl IntoElement {
    // 视觉是紧凑的灰色次级按钮，热区按 44px 触控标准补齐。
    view()
        .test_id(test_id)
        .min_h(px(44.0))
        .items_center()
        .justify_center()
        .px_3()
        .rounded(px(9.0))
        .squircle()
        .bg(move || theme().muted)
        .transition()
        .active(|s| s.opacity(0.7))
        .on_press(move || action())
        .child(
            text(label)
                .text_size(px(11.0))
                .font_weight(FontWeight::MEDIUM)
                .text_color(move || theme().muted_foreground),
        )
}

/// 概览的主操作：cobalt 实心，和其余次级按钮拉开主次。
fn primary_action(
    label: &'static str,
    test_id: &'static str,
    action: impl Fn() + 'static,
) -> impl IntoElement {
    view()
        .test_id(test_id)
        .h(px(44.0))
        .px_4()
        .items_center()
        .justify_center()
        .rounded(px(9.0))
        .squircle()
        .bg(move || theme().primary)
        .transition()
        .active(|s| s.opacity(0.75))
        .on_press(move || action())
        .child(
            text(label)
                .text_size(px(11.0))
                .font_weight(FontWeight::SEMIBOLD)
                .text_color(move || theme().primary_foreground),
        )
}

/// 纯文字返回（无底色）：移动端的「← 全部仓库」，热区按 44px 保留，
/// 视觉上不与卡片抢主次；水平/垂直 padding 让热区不只是一个字宽。
fn text_button(
    label: &'static str,
    test_id: &'static str,
    action: impl Fn() + 'static,
) -> impl IntoElement {
    view()
        .test_id(test_id)
        .min_h(px(44.0))
        .items_center()
        .self_start()
        .px_1()
        .transition()
        .active(|s| s.opacity(0.7))
        .on_press(move || action())
        .child(
            text(label)
                .text_size(px(11.0))
                .font_weight(FontWeight::MEDIUM)
                .text_color(move || theme().primary),
        )
}

fn small_button(
    label: &'static str,
    test_id: &'static str,
    action: impl Fn() + 'static,
) -> impl IntoElement {
    // 外层透明容器承担 44px 热区，内层保持紧凑外观；内层 padding 调到
    // 视觉高度 ~28pt（与左侧路径条 32pt 基本齐平，热区仍是 44）。
    view()
        .test_id(test_id)
        .min_h(px(44.0))
        .items_center()
        .justify_center()
        .transition()
        .active(|s| s.opacity(0.7))
        .on_press(move || action())
        .child(
            view()
                .px_3()
                // 视觉高度：10pt 文本（行高约 14）+ 上下各 7pt ≈ 28pt，
                // 与左侧 32pt 路径条基本齐平；热区仍是外层的 44pt。
                .py(px(7.0))
                .rounded(px(7.0))
                .squircle()
                .bg(move || theme().muted)
                .child(
                    text(label)
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                ),
        )
}
