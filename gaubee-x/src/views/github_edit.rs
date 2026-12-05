//! GitHub 单文件编辑 v1：读取（带 blob sha）→ 修改 → 提交。
//!
//! 仓库复用「GitHub 仓库」应用共享的选中槽；只处理已存在的单文件，
//! 文件树、多文件、删除与图片上传不在 v1 范围。

use std::rc::Rc;
use std::sync::{Arc, Mutex};

#[cfg(not(target_arch = "wasm32"))]
use std::time::Duration;

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine::github::{self, CommitResult};
use crate::platform::Platform;
#[cfg(not(target_arch = "wasm32"))]
use crate::platform::Result;
use crate::ui::{Glass, Squircle};

/// 编辑器/路径输入统一用等宽字体。
const MONO: &str = "SF Mono, Menlo, Consolas, monospace";

struct ReadOutcome {
    repo: String,
    path: String,
    text: String,
    sha: String,
}

struct CommitOutcome {
    result: CommitResult,
}

#[cfg(target_arch = "wasm32")]
#[derive(Clone)]
struct ReadRequest {
    token: String,
    repo: String,
    path: String,
}

#[cfg(target_arch = "wasm32")]
#[derive(Clone)]
struct CommitRequest {
    token: String,
    repo: String,
    path: String,
    content: String,
    message: String,
    sha: String,
}

/// 编辑器的全部状态。`new` 必须在组件作用域里调用（轮询/通道常驻）。
#[derive(Clone)]
pub struct EditState {
    pub path: Signal<String>,
    pub content: Signal<String>,
    pub message: Signal<String>,
    pub sha: Signal<String>,
    pub loaded_path: Signal<String>,
    pub loaded_repo: Signal<String>,
    pub status: Signal<String>,
    pub busy: Signal<bool>,
    pub submitting: Signal<bool>,
    pub commit_url: Signal<String>,
    read: Rc<dyn Fn()>,
    submit: Rc<dyn Fn()>,
}

impl EditState {
    pub fn new(platform: Arc<dyn Platform>, repo: Arc<Mutex<String>>) -> Self {
        let path = signal("README.md".to_string());
        let content = signal(String::new());
        let message = signal("更新 README.md".to_string());
        let sha = signal(String::new());
        let loaded_path = signal(String::new());
        let loaded_repo = signal(String::new());
        let status = signal("输入文件路径后点「读取文件」".to_string());
        let busy = signal(false);
        let submitting = signal(false);
        let commit_url = signal(String::new());

        #[cfg(not(target_arch = "wasm32"))]
        let (read, submit) = {
            let read_slot: Arc<Mutex<Option<Result<ReadOutcome>>>> = Arc::new(Mutex::new(None));
            let commit_slot: Arc<Mutex<Option<Result<CommitOutcome>>>> = Arc::new(Mutex::new(None));
            {
                let read_slot = read_slot.clone();
                let commit_slot = commit_slot.clone();
                let handle = set_interval(Duration::from_millis(200), move || {
                    let read_result = read_slot.lock().ok().and_then(|mut slot| slot.take());
                    if let Some(result) = read_result {
                        match result {
                            Ok(outcome) => apply_read(
                                outcome,
                                content,
                                sha,
                                loaded_path,
                                loaded_repo,
                                message,
                                status,
                                commit_url,
                            ),
                            Err(error) => status.set(format!("读取失败：{error}")),
                        }
                        busy.set(false);
                    }
                    let commit_result = commit_slot.lock().ok().and_then(|mut slot| slot.take());
                    if let Some(result) = commit_result {
                        match result {
                            Ok(outcome) => apply_commit(outcome, sha, status, commit_url),
                            Err(error) => status.set(format!("提交失败：{error}")),
                        }
                        submitting.set(false);
                    }
                });
                std::mem::forget(handle);
            }

            let read = {
                let platform = platform.clone();
                let repo = repo.clone();
                let read_slot = read_slot.clone();
                Rc::new(move || {
                    if busy.get() || submitting.get() {
                        return;
                    }
                    let repo_name = repo.lock().map(|guard| guard.clone()).unwrap_or_default();
                    if repo_name.is_empty() {
                        status.set("先在「GitHub 仓库」里选一个仓库".into());
                        return;
                    }
                    let file_path = normalize_path(&path.get());
                    if file_path.is_empty() {
                        status.set("请输入文件路径".into());
                        return;
                    }
                    let Some(token) = token_of(platform.as_ref()) else {
                        status.set("请先登录 GitHub".into());
                        return;
                    };
                    busy.set(true);
                    status.set(format!("正在读取 {file_path}…"));
                    let http = platform.http();
                    let slot = read_slot.clone();
                    let rt = crate::runtime();
                    let request_repo = repo_name.clone();
                    std::thread::spawn(move || {
                        let result = rt.block_on(github::read_file_with_sha(
                            http, &token, &repo_name, &file_path,
                        ));
                        let outcome = result.map(|(text, sha)| ReadOutcome {
                            repo: request_repo,
                            path: file_path,
                            text,
                            sha,
                        });
                        if let Ok(mut guard) = slot.lock() {
                            *guard = Some(outcome);
                        }
                    });
                })
            };

            let submit = {
                let platform = platform.clone();
                let repo = repo.clone();
                let commit_slot = commit_slot.clone();
                Rc::new(move || {
                    if busy.get() || submitting.get() {
                        return;
                    }
                    let repo_name = repo.lock().map(|guard| guard.clone()).unwrap_or_default();
                    if repo_name.is_empty() {
                        status.set("先在「GitHub 仓库」里选一个仓库".into());
                        return;
                    }
                    let file_path = normalize_path(&path.get());
                    if file_path.is_empty() {
                        status.set("请输入文件路径".into());
                        return;
                    }
                    if loaded_repo.get() != repo_name {
                        status.set("当前仓库已切换，请重新读取后再提交".into());
                        return;
                    }
                    let base_sha = sha.get();
                    if base_sha.is_empty() || loaded_path.get() != file_path {
                        status.set("请先读取该文件（提交需要文件当前的 sha）".into());
                        return;
                    }
                    let body = content.get();
                    if body.is_empty() {
                        status.set("文件内容为空，不能提交".into());
                        return;
                    }
                    let commit_message = message.get().trim().to_string();
                    if commit_message.is_empty() {
                        status.set("请填写提交说明".into());
                        return;
                    }
                    let Some(token) = token_of(platform.as_ref()) else {
                        status.set("请先登录 GitHub".into());
                        return;
                    };
                    submitting.set(true);
                    commit_url.set(String::new());
                    status.set(format!("正在提交 {file_path}…"));
                    let http = platform.http();
                    let slot = commit_slot.clone();
                    let rt = crate::runtime();
                    std::thread::spawn(move || {
                        let result = rt.block_on(github::commit_file(
                            http,
                            &token,
                            &repo_name,
                            &file_path,
                            &body,
                            &commit_message,
                            &base_sha,
                        ));
                        let outcome = result.map(|result| CommitOutcome { result });
                        if let Ok(mut guard) = slot.lock() {
                            *guard = Some(outcome);
                        }
                    });
                })
            };

            (read, submit)
        };

        // Web 单线程：组件作用域里常驻两个任务；按钮只投递请求。
        #[cfg(target_arch = "wasm32")]
        let (read, submit) = {
            let (read_tx, mut read_rx) = tokio::sync::mpsc::unbounded_channel::<ReadRequest>();
            let (commit_tx, mut commit_rx) =
                tokio::sync::mpsc::unbounded_channel::<CommitRequest>();
            {
                let platform = platform.clone();
                spawn(async move {
                    while let Some(request) = read_rx.recv().await {
                        let http = platform.http();
                        match github::read_file_with_sha(
                            http,
                            &request.token,
                            &request.repo,
                            &request.path,
                        )
                        .await
                        {
                            Ok((text, sha_value)) => apply_read(
                                ReadOutcome {
                                    repo: request.repo,
                                    path: request.path,
                                    text,
                                    sha: sha_value,
                                },
                                content,
                                sha,
                                loaded_path,
                                loaded_repo,
                                message,
                                status,
                                commit_url,
                            ),
                            Err(error) => status.set(format!("读取失败：{error}")),
                        }
                        busy.set(false);
                    }
                });
            }
            {
                let platform = platform.clone();
                spawn(async move {
                    while let Some(request) = commit_rx.recv().await {
                        let http = platform.http();
                        match github::commit_file(
                            http,
                            &request.token,
                            &request.repo,
                            &request.path,
                            &request.content,
                            &request.message,
                            &request.sha,
                        )
                        .await
                        {
                            Ok(result) => {
                                apply_commit(CommitOutcome { result }, sha, status, commit_url)
                            }
                            Err(error) => status.set(format!("提交失败：{error}")),
                        }
                        submitting.set(false);
                    }
                });
            }

            let read = {
                let platform = platform.clone();
                let repo = repo.clone();
                Rc::new(move || {
                    if busy.get() || submitting.get() {
                        return;
                    }
                    let repo_name = repo.lock().map(|guard| guard.clone()).unwrap_or_default();
                    if repo_name.is_empty() {
                        status.set("先在「GitHub 仓库」里选一个仓库".into());
                        return;
                    }
                    let file_path = normalize_path(&path.get());
                    if file_path.is_empty() {
                        status.set("请输入文件路径".into());
                        return;
                    }
                    let Some(token) = token_of(platform.as_ref()) else {
                        status.set("请先登录 GitHub".into());
                        return;
                    };
                    busy.set(true);
                    status.set(format!("正在读取 {file_path}…"));
                    let _ = read_tx.send(ReadRequest {
                        token,
                        repo: repo_name,
                        path: file_path,
                    });
                })
            };

            let submit = {
                let platform = platform.clone();
                let repo = repo.clone();
                Rc::new(move || {
                    if busy.get() || submitting.get() {
                        return;
                    }
                    let repo_name = repo.lock().map(|guard| guard.clone()).unwrap_or_default();
                    if repo_name.is_empty() {
                        status.set("先在「GitHub 仓库」里选一个仓库".into());
                        return;
                    }
                    let file_path = normalize_path(&path.get());
                    if file_path.is_empty() {
                        status.set("请输入文件路径".into());
                        return;
                    }
                    if loaded_repo.get() != repo_name {
                        status.set("当前仓库已切换，请重新读取后再提交".into());
                        return;
                    }
                    let base_sha = sha.get();
                    if base_sha.is_empty() || loaded_path.get() != file_path {
                        status.set("请先读取该文件（提交需要文件当前的 sha）".into());
                        return;
                    }
                    let body = content.get();
                    if body.is_empty() {
                        status.set("文件内容为空，不能提交".into());
                        return;
                    }
                    let commit_message = message.get().trim().to_string();
                    if commit_message.is_empty() {
                        status.set("请填写提交说明".into());
                        return;
                    }
                    let Some(token) = token_of(platform.as_ref()) else {
                        status.set("请先登录 GitHub".into());
                        return;
                    };
                    submitting.set(true);
                    commit_url.set(String::new());
                    status.set(format!("正在提交 {file_path}…"));
                    let _ = commit_tx.send(CommitRequest {
                        token,
                        repo: repo_name,
                        path: file_path,
                        content: body,
                        message: commit_message,
                        sha: base_sha,
                    });
                })
            };

            (read, submit)
        };

        Self {
            path,
            content,
            message,
            sha,
            loaded_path,
            loaded_repo,
            status,
            busy,
            submitting,
            commit_url,
            read,
            submit,
        }
    }

    pub fn read(&self) -> Rc<dyn Fn()> {
        self.read.clone()
    }

    pub fn submit(&self) -> Rc<dyn Fn()> {
        self.submit.clone()
    }
}

/// 读取成功：把正文/sha 同步进编辑器，并重置上一次提交提示。
fn apply_read(
    outcome: ReadOutcome,
    content: Signal<String>,
    sha: Signal<String>,
    loaded_path: Signal<String>,
    loaded_repo: Signal<String>,
    message: Signal<String>,
    status: Signal<String>,
    commit_url: Signal<String>,
) {
    let count = outcome.text.chars().count();
    content.set(outcome.text);
    sha.set(outcome.sha);
    loaded_path.set(outcome.path.clone());
    loaded_repo.set(outcome.repo);
    // 只覆盖自动生成的默认说明，保留用户自己写的提交信息。
    if message.get().is_empty() || message.get().starts_with("更新 ") {
        message.set(format!("更新 {}", outcome.path));
    }
    commit_url.set(String::new());
    status.set(format!("已读取 {}（{} 字）", outcome.path, count));
}

/// 提交成功：更新新 sha 与提交链接。
fn apply_commit(
    outcome: CommitOutcome,
    sha: Signal<String>,
    status: Signal<String>,
    commit_url: Signal<String>,
) {
    let result = outcome.result;
    if !result.content_sha.is_empty() {
        sha.set(result.content_sha);
    }
    commit_url.set(result.html_url);
    status.set(format!("已提交 {}", github::short_sha(&result.commit_sha)));
}

fn token_of(platform: &dyn Platform) -> Option<String> {
    platform
        .load_token()
        .filter(|token| !token.trim().is_empty())
}

/// 路径统一去掉首尾空白与 `/`（Contents API 路径不需要前导斜杠）。
fn normalize_path(raw: &str) -> String {
    raw.trim().trim_matches('/').to_string()
}

/// 编辑面板。
pub fn panel(
    state: EditState,
    selected: Signal<String>,
    open_url: Rc<dyn Fn(String)>,
    logged_in: bool,
) -> impl IntoElement {
    let read = state.read();
    let submit = state.submit();
    let path = state.path;
    let content = state.content;
    let message = state.message;
    let loaded_path = state.loaded_path;
    let loaded_repo = state.loaded_repo;
    let status = state.status;
    let busy = state.busy;
    let submitting = state.submitting;
    let commit_url = state.commit_url;

    let read_button = read.clone();
    let submit_button = submit.clone();
    let open_commit = open_url.clone();

    view()
        .flex_col()
        .gap_3()
        .p_4()
        .glass()
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .squircle()
        .child(
            text("读取并提交单个文件（需登录，repo scope）。")
                .text_size(px(12.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(when(
            move || !logged_in,
            move || {
                text("未登录：回到首页点「GitHub 登录」后再进这个应用。")
                    .text_size(px(12.0))
                    .text_color(move || theme().muted_foreground)
            },
        ))
        // 仓库：复用「GitHub 仓库」应用已选中的仓库。
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .child(
                    text("仓库")
                        .text_size(px(11.0))
                        .text_color(move || theme().muted_foreground)
                        .w(px(56.0)),
                )
                .child(
                    text(move || {
                        let repo = selected.get();
                        if repo.is_empty() {
                            "未选择：先到「GitHub 仓库」点一个仓库".to_string()
                        } else {
                            repo
                        }
                    })
                    .text_size(px(13.0))
                    .font_weight(FontWeight::SEMIBOLD),
                ),
        )
        // 文件路径 + 读取。
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .child(
                    text("文件")
                        .text_size(px(11.0))
                        .text_color(move || theme().muted_foreground)
                        .w(px(56.0)),
                )
                .child(
                    input()
                        .test_id("github-edit-path")
                        .flex_1()
                        .value(move || path.get())
                        .placeholder("如 README.md")
                        .px_3()
                        .py_2()
                        .glass_field()
                        .border_1()
                        .border_color(move || theme().border)
                        .rounded(px(8.0))
                        .squircle()
                        .font_family(MONO)
                        .text_size(px(12.0))
                        .text_color(move || theme().foreground)
                        .on_change(move |text: &str| path.set(text.to_string())),
                )
                .child(action_button(
                    "读取文件",
                    "github-edit-read",
                    move || !busy.get() && !submitting.get(),
                    read_button,
                )),
        )
        .child(
            text(move || status.get())
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground),
        )
        // 读取成功后的编辑区。
        .child(when(
            move || !loaded_path.get().is_empty(),
            move || {
                let submit_button = submit_button.clone();
                view()
                    .flex_col()
                    .gap_2()
                    .child(
                        text(move || {
                            format!(
                                "{}（{} 字）",
                                loaded_path.get(),
                                content.get().chars().count()
                            )
                        })
                        .text_size(px(11.0))
                        .text_color(move || theme().muted_foreground),
                    )
                    .child(
                        input()
                            .test_id("github-edit-content")
                            .value(move || content.get())
                            .multiline(true)
                            .w_full()
                            .h(px(320.0))
                            .px_3()
                            .py_2()
                            .glass_field()
                            .border_1()
                            .border_color(move || theme().border)
                            .rounded(px(10.0))
                            .squircle()
                            .font_family(MONO)
                            .text_size(px(12.0))
                            .text_color(move || theme().foreground)
                            .on_change(move |text: &str| content.set(text.to_string())),
                    )
                    .child(
                        view()
                            .flex_row()
                            .items_center()
                            .gap_2()
                            .child(
                                text("说明")
                                    .text_size(px(11.0))
                                    .text_color(move || theme().muted_foreground)
                                    .w(px(56.0)),
                            )
                            .child(
                                input()
                                    .test_id("github-edit-message")
                                    .flex_1()
                                    .value(move || message.get())
                                    .placeholder("提交说明")
                                    .px_3()
                                    .py_2()
                                    .glass_field()
                                    .border_1()
                                    .border_color(move || theme().border)
                                    .rounded(px(8.0))
                                    .squircle()
                                    .text_size(px(12.0))
                                    .text_color(move || theme().foreground)
                                    .on_change(move |text: &str| message.set(text.to_string())),
                            )
                            .child(action_button(
                                "提交",
                                "github-edit-submit",
                                move || {
                                    !busy.get()
                                        && !submitting.get()
                                        && !loaded_path.get().is_empty()
                                },
                                submit_button,
                            )),
                    )
                    // 仓库或路径改了但还没重新读取：提醒而不是静默提交旧 sha。
                    .child(when(
                        move || {
                            loaded_repo.get() != selected.get()
                                || loaded_path.get() != normalize_path(&path.get())
                        },
                        move || {
                            text("仓库或路径已改变，请重新读取后再提交。")
                                .text_size(px(10.0))
                                .text_color(move || theme().destructive)
                        },
                    ))
            },
        ))
        // 提交成功后的链接。
        .child(when(
            move || !commit_url.get().is_empty(),
            move || {
                let open = open_commit.clone();
                view().flex_row().items_center().gap_2().child(
                    view()
                        .px_3()
                        .py_1()
                        .rounded(px(8.0))
                        .squircle()
                        .transition()
                        .active(|s| s.opacity(0.7))
                        .bg(move || theme().accent)
                        .on_press(move || open(commit_url.get()))
                        .child(
                            text("在 GitHub 打开提交")
                                .text_size(px(11.0))
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(move || theme().accent_foreground),
                        ),
                )
            },
        ))
}

fn action_button(
    label: &'static str,
    test_id: &'static str,
    enabled: impl Fn() -> bool + 'static,
    action: Rc<dyn Fn()>,
) -> impl IntoElement {
    view()
        .test_id(test_id)
        .px_3()
        .py_1()
        .rounded(px(8.0))
        .squircle()
        .transition()
        .bg(move || theme().primary)
        .opacity(move || if enabled() { 1.0_f32 } else { 0.5_f32 })
        .active(|s| s.opacity(0.7))
        .on_press(move || action())
        .child(
            text(label)
                .text_size(px(11.0))
                .font_weight(FontWeight::SEMIBOLD)
                .text_color(move || theme().primary_foreground),
        )
}
