//! README 速览：搜索收藏仓库，点「看 README」拉取默认分支 README 首屏。

use std::rc::Rc;
use std::sync::{Arc, Mutex};

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine;
use crate::engine::github::Readme;
use crate::engine::stars::StarRepo;
use crate::platform::Platform;
use crate::ui::{Glass, Squircle};
use crate::views::remote::{RemoteState, header};

use super::fmt_stars;

/// README 面板的共享状态。必须在组件作用域（App 根）里创建一次：
/// 加载走 `RemoteState` 的线程 + 槽 + interval，按钮只设置目标并重启请求，
/// 避免把任务挂到按钮的短命 owner 上。
#[derive(Clone)]
pub struct ReadmeState {
    pub readme: RemoteState<Readme>,
    pub query: Signal<String>,
    pub selected: Signal<String>,
    load: Rc<dyn Fn(String)>,
}

impl ReadmeState {
    pub fn new(platform: Arc<dyn Platform>) -> Self {
        let repo_ref: Arc<Mutex<String>> = Arc::new(Mutex::new(String::new()));
        let readme = RemoteState::new(
            platform.clone(),
            "搜索收藏仓库，点「看 README」拉取首屏",
            {
                let platform = platform.clone();
                let repo_ref = repo_ref.clone();
                move |http| {
                    let platform = platform.clone();
                    let repo_ref = repo_ref.clone();
                    Box::pin(async move {
                        let token = platform
                            .load_token()
                            .ok_or_else(|| "请先登录 GitHub 再拉取 README".to_string())?;
                        let repo = repo_ref
                            .lock()
                            .map(|guard| guard.clone())
                            .unwrap_or_default();
                        engine::github::repo_readme(http, &token, &repo).await
                    })
                }
            },
            |readme: &Readme| {
                format!(
                    "已读取 {} 的 README（{} 字）",
                    readme.repo,
                    readme.text.chars().count()
                )
            },
        );
        let query = signal(String::new());
        let selected = signal(String::new());
        let load: Rc<dyn Fn(String)> = {
            let readme = readme.clone();
            let selected = selected;
            Rc::new(move |repo: String| {
                if let Ok(mut guard) = repo_ref.lock() {
                    *guard = repo.clone();
                }
                selected.set(repo);
                readme.restart();
            })
        };
        Self {
            readme,
            query,
            selected,
            load,
        }
    }
}

pub fn panel(stars: RemoteState<Vec<StarRepo>>, state: ReadmeState) -> impl IntoElement {
    stars.ensure_loaded();

    let data = stars.data;
    let query = state.query;
    let selected = state.selected;
    let readme = state.readme;
    let readme_data = readme.data;
    let readme_busy = readme.busy;
    let readme_status = readme.status;
    let load = state.load;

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
        .child(
            input()
                .value(move || query.get())
                .placeholder("搜索收藏仓库，然后点「看 README」")
                .px_3()
                .py_2()
                .glass_field()
                .text_color(move || theme().foreground)
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(12.0))
                .squircle()
                .transition()
                .on_change(move |text: &str| query.set(text.to_string())),
        )
        .child(when(
            move || query.get().trim().is_empty(),
            move || {
                text("输入关键词搜索收藏仓库。")
                    .text_size(px(12.0))
                    .text_color(move || theme().muted_foreground)
            },
        ))
        .child(
            text(move || {
                if query.get().trim().is_empty() || data.get().is_none() {
                    return String::new();
                }
                let list = data.get().unwrap_or_default();
                let hits = engine::stars::search(&list, &query.get(), None);
                format!("命中 {} 个，显示前 15 个", hits.len())
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(each(
            move || {
                if data.get().is_none() || query.get().trim().is_empty() {
                    return Vec::new();
                }
                engine::stars::search(&data.get().unwrap_or_default(), &query.get(), None)
                    .into_iter()
                    .take(15)
                    .cloned()
                    .collect::<Vec<StarRepo>>()
            },
            |repo: &StarRepo| repo.name.clone(),
            move |repo: ReadSignal<StarRepo>, _| {
                let load = load.clone();
                candidate_row(repo, load)
            },
        ))
        .child(when(
            move || !selected.get().is_empty(),
            move || {
                view()
                    .flex_col()
                    .gap_2()
                    .pt_2()
                    .child(when(
                        move || readme_data.get().is_some(),
                        move || {
                            let snapshot = readme_data.get().expect("checked");
                            view()
                                .flex_col()
                                .gap_2()
                                .child(
                                    text(format!("{} 的 README（前 4000 字）", snapshot.repo))
                                        .text_size(px(12.0))
                                        .font_weight(FontWeight::SEMIBOLD),
                                )
                                .child(
                                    view()
                                        .p_3()
                                        .rounded(px(12.0))
                                        .squircle()
                                        .bg(move || theme().muted)
                                        .child(text(snapshot.text).text_size(px(11.0))),
                                )
                        },
                    ))
                    .child(when(
                        move || readme_data.get().is_none() && readme_busy.get(),
                        move || {
                            text("拉取 README…")
                                .text_size(px(12.0))
                                .text_color(move || theme().muted_foreground)
                        },
                    ))
                    .child(when(
                        move || readme_data.get().is_none() && !readme_busy.get(),
                        move || {
                            text(move || readme_status.get())
                                .text_size(px(12.0))
                                .text_color(move || theme().destructive)
                        },
                    ))
            },
        ))
}

fn candidate_row(repo: ReadSignal<StarRepo>, load: Rc<dyn Fn(String)>) -> impl IntoElement {
    view()
        .flex_row()
        .items_center()
        .gap_2()
        .py_1()
        .border_b_1()
        .border_color(move || theme().border)
        .child(
            view()
                .flex_col()
                .gap_1()
                .flex_1()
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
                        format!("{} · ★{}", item.lang, fmt_stars(item.stars))
                    })
                    .text_size(px(10.0))
                    .text_color(move || theme().muted_foreground),
                ),
        )
        .child(
            view()
                .px_2()
                .py_1()
                .rounded(px(8.0))
                .squircle()
                .transition()
                .bg(move || theme().primary)
                .active(|s| s.opacity(0.7))
                .on_press(move || load(repo.get().name.clone()))
                .child(
                    text("看 README")
                        .text_size(px(11.0))
                        .text_color(move || theme().primary_foreground),
                ),
        )
}
