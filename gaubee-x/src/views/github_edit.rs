//! GitHub 单文件编辑：从已选仓库浏览文件（只读树）→ 选中路径 → 读取（带 blob
//! sha）→ 修改 → 提交，或直接进入新建模式提交一个新文件。
//!
//! 仓库复用「GitHub 仓库」应用共享的选中槽；删除、图片上传与分支切换不在范围内。
//! 新建模式复用 `commit_file` 的空 sha 语义：请求体不携带 `sha`，文件已存在时
//! 由 GitHub 返回失败。

use std::rc::Rc;
use std::sync::{Arc, Mutex};

#[cfg(not(target_arch = "wasm32"))]
use std::time::Duration;

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine::github::{self, CommitResult, ContentEntry};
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

/// 一次目录加载的结果：仓库与目录都随响应返回，避免用户中途切换后串数据。
struct DirOutcome {
    repo: String,
    dir: String,
    entries: Vec<ContentEntry>,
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

#[cfg(target_arch = "wasm32")]
#[derive(Clone)]
struct DirRequest {
    token: String,
    repo: String,
    dir: String,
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
    /// 新建模式：提交时不带 sha；读取任意文件或提交成功后退出。
    pub new_mode: Signal<bool>,
    /// 文件选择器：是否展开。
    pub picker_open: Signal<bool>,
    /// 当前浏览目录（相对仓库根，空串表示根目录）。
    pub picker_dir: Signal<String>,
    /// 当前目录数据所属的仓库；与已选仓库不一致时提示刷新。
    pub picker_repo: Signal<String>,
    pub picker_entries: Signal<Vec<ContentEntry>>,
    pub picker_loaded: Signal<bool>,
    pub picker_busy: Signal<bool>,
    pub picker_error: Signal<bool>,
    pub picker_status: Signal<String>,
    read: Rc<dyn Fn()>,
    submit: Rc<dyn Fn()>,
    new_file: Rc<dyn Fn()>,
    load_dir: Rc<dyn Fn(String)>,
    toggle_picker: Rc<dyn Fn()>,
    pick_file: Rc<dyn Fn(String)>,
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
        let new_mode = signal(false);
        let picker_open = signal(false);
        let picker_dir = signal(String::new());
        let picker_repo = signal(String::new());
        let picker_entries = signal(Vec::<ContentEntry>::new());
        let picker_loaded = signal(false);
        let picker_busy = signal(false);
        let picker_error = signal(false);
        let picker_status = signal("点「浏览文件」从已选仓库根目录选择".to_string());

        #[cfg(not(target_arch = "wasm32"))]
        let (read, submit, load_dir) = {
            let read_slot: Arc<Mutex<Option<Result<ReadOutcome>>>> = Arc::new(Mutex::new(None));
            let commit_slot: Arc<Mutex<Option<Result<CommitOutcome>>>> = Arc::new(Mutex::new(None));
            let dir_slot: Arc<Mutex<Option<Result<DirOutcome>>>> = Arc::new(Mutex::new(None));
            {
                let read_slot = read_slot.clone();
                let commit_slot = commit_slot.clone();
                let dir_slot = dir_slot.clone();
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
                                new_mode,
                            ),
                            Err(error) => status.set(format!("读取失败：{error}")),
                        }
                        busy.set(false);
                    }
                    let commit_result = commit_slot.lock().ok().and_then(|mut slot| slot.take());
                    if let Some(result) = commit_result {
                        match result {
                            Ok(outcome) => apply_commit(
                                outcome,
                                sha,
                                loaded_path,
                                new_mode,
                                status,
                                commit_url,
                            ),
                            Err(error) => status.set(format!("提交失败：{error}")),
                        }
                        submitting.set(false);
                    }
                    let dir_result = dir_slot.lock().ok().and_then(|mut slot| slot.take());
                    if let Some(result) = dir_result {
                        match result {
                            Ok(outcome) => apply_dir(
                                outcome,
                                picker_entries,
                                picker_dir,
                                picker_repo,
                                picker_loaded,
                                picker_error,
                                picker_status,
                            ),
                            Err(error) => apply_dir_error(
                                error,
                                picker_entries,
                                picker_loaded,
                                picker_error,
                                picker_status,
                            ),
                        }
                        picker_busy.set(false);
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
                        status.set("先在「仓库」里选一个仓库".into());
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
                        status.set("先在「仓库」里选一个仓库".into());
                        return;
                    }
                    let file_path = normalize_path(&path.get());
                    if file_path.is_empty() {
                        status.set("请输入文件路径".into());
                        return;
                    }
                    let is_new = new_mode.get();
                    if is_new {
                        if loaded_repo.get() != repo_name || loaded_path.get() != file_path {
                            status.set("仓库或路径已改变，请重新读取或重新新建后再提交".into());
                            return;
                        }
                    } else {
                        if loaded_repo.get() != repo_name {
                            status.set("当前仓库已切换，请重新读取后再提交".into());
                            return;
                        }
                        if sha.get().is_empty() || loaded_path.get() != file_path {
                            status.set("请先读取该文件（提交需要文件当前的 sha）".into());
                            return;
                        }
                    }
                    let base_sha = if is_new { String::new() } else { sha.get() };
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

            let load_dir = {
                let platform = platform.clone();
                let repo = repo.clone();
                let dir_slot = dir_slot.clone();
                Rc::new(move |raw_dir: String| {
                    if picker_busy.get() {
                        return;
                    }
                    let repo_name = repo.lock().map(|guard| guard.clone()).unwrap_or_default();
                    if repo_name.is_empty() {
                        picker_loaded.set(false);
                        picker_status.set("先在「仓库」里选一个仓库".into());
                        return;
                    }
                    let Some(token) = token_of(platform.as_ref()) else {
                        picker_loaded.set(false);
                        picker_status.set("请先登录 GitHub".into());
                        return;
                    };
                    let dir = normalize_path(&raw_dir);
                    picker_busy.set(true);
                    picker_error.set(false);
                    picker_loaded.set(false);
                    picker_entries.set(Vec::new());
                    picker_status.set(if dir.is_empty() {
                        "正在加载仓库根目录…".to_string()
                    } else {
                        format!("正在加载 {dir}…")
                    });
                    let http = platform.http();
                    let slot = dir_slot.clone();
                    let rt = crate::runtime();
                    let request_repo = repo_name.clone();
                    std::thread::spawn(move || {
                        let result =
                            rt.block_on(github::list_contents(http, &token, &repo_name, &dir));
                        let outcome = result.map(|entries| DirOutcome {
                            repo: request_repo,
                            dir,
                            entries: github::sorted_entries(entries),
                        });
                        if let Ok(mut guard) = slot.lock() {
                            *guard = Some(outcome);
                        }
                    });
                })
            };

            (read, submit, load_dir)
        };

        // Web 单线程：组件作用域里常驻三个任务；按钮只投递请求。
        #[cfg(target_arch = "wasm32")]
        let (read, submit, load_dir) = {
            let (read_tx, mut read_rx) = tokio::sync::mpsc::unbounded_channel::<ReadRequest>();
            let (commit_tx, mut commit_rx) =
                tokio::sync::mpsc::unbounded_channel::<CommitRequest>();
            let (dir_tx, mut dir_rx) = tokio::sync::mpsc::unbounded_channel::<DirRequest>();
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
                                new_mode,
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
                            Ok(result) => apply_commit(
                                CommitOutcome { result },
                                sha,
                                loaded_path,
                                new_mode,
                                status,
                                commit_url,
                            ),
                            Err(error) => status.set(format!("提交失败：{error}")),
                        }
                        submitting.set(false);
                    }
                });
            }
            {
                let platform = platform.clone();
                spawn(async move {
                    while let Some(request) = dir_rx.recv().await {
                        let http = platform.http();
                        match github::list_contents(
                            http,
                            &request.token,
                            &request.repo,
                            &request.dir,
                        )
                        .await
                        {
                            Ok(entries) => apply_dir(
                                DirOutcome {
                                    repo: request.repo,
                                    dir: request.dir,
                                    entries: github::sorted_entries(entries),
                                },
                                picker_entries,
                                picker_dir,
                                picker_repo,
                                picker_loaded,
                                picker_error,
                                picker_status,
                            ),
                            Err(error) => apply_dir_error(
                                error,
                                picker_entries,
                                picker_loaded,
                                picker_error,
                                picker_status,
                            ),
                        }
                        picker_busy.set(false);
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
                        status.set("先在「仓库」里选一个仓库".into());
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
                        status.set("先在「仓库」里选一个仓库".into());
                        return;
                    }
                    let file_path = normalize_path(&path.get());
                    if file_path.is_empty() {
                        status.set("请输入文件路径".into());
                        return;
                    }
                    let is_new = new_mode.get();
                    if is_new {
                        if loaded_repo.get() != repo_name || loaded_path.get() != file_path {
                            status.set("仓库或路径已改变，请重新读取或重新新建后再提交".into());
                            return;
                        }
                    } else {
                        if loaded_repo.get() != repo_name {
                            status.set("当前仓库已切换，请重新读取后再提交".into());
                            return;
                        }
                        if sha.get().is_empty() || loaded_path.get() != file_path {
                            status.set("请先读取该文件（提交需要文件当前的 sha）".into());
                            return;
                        }
                    }
                    let base_sha = if is_new { String::new() } else { sha.get() };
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

            let load_dir = {
                let platform = platform.clone();
                let repo = repo.clone();
                Rc::new(move |raw_dir: String| {
                    if picker_busy.get() {
                        return;
                    }
                    let repo_name = repo.lock().map(|guard| guard.clone()).unwrap_or_default();
                    if repo_name.is_empty() {
                        picker_loaded.set(false);
                        picker_status.set("先在「仓库」里选一个仓库".into());
                        return;
                    }
                    let Some(token) = token_of(platform.as_ref()) else {
                        picker_loaded.set(false);
                        picker_status.set("请先登录 GitHub".into());
                        return;
                    };
                    let dir = normalize_path(&raw_dir);
                    picker_busy.set(true);
                    picker_error.set(false);
                    picker_loaded.set(false);
                    picker_entries.set(Vec::new());
                    picker_status.set(if dir.is_empty() {
                        "正在加载仓库根目录…".to_string()
                    } else {
                        format!("正在加载 {dir}…")
                    });
                    let _ = dir_tx.send(DirRequest {
                        token,
                        repo: repo_name,
                        dir,
                    });
                })
            };

            (read, submit, load_dir)
        };

        // 新建模式：不读网络，只把编辑区清成待写入状态；
        // 后续提交由 `commit_file` 的空 sha 语义生成不带 sha 的 PUT。
        let new_file = {
            let repo = repo.clone();
            Rc::new(move || {
                if busy.get() || submitting.get() {
                    return;
                }
                let repo_name = repo.lock().map(|guard| guard.clone()).unwrap_or_default();
                if repo_name.is_empty() {
                    status.set("先在「仓库」里选一个仓库".into());
                    return;
                }
                let file_path = normalize_path(&path.get());
                if file_path.is_empty() {
                    status.set("请输入文件路径".into());
                    return;
                }
                content.set(String::new());
                sha.set(String::new());
                commit_url.set(String::new());
                loaded_path.set(file_path.clone());
                loaded_repo.set(repo_name);
                message.set(format!("新建 {file_path}"));
                new_mode.set(true);
                status.set("新建模式：输入内容后点提交（文件已存在会失败）".into());
            })
        };

        let toggle_picker = {
            let load_dir = load_dir.clone();
            Rc::new(move || {
                if picker_open.get() {
                    picker_open.set(false);
                    return;
                }
                picker_open.set(true);
                load_dir(String::new());
            })
        };

        let pick_file = {
            let read = read.clone();
            Rc::new(move |file_path: String| {
                path.set(file_path);
                picker_open.set(false);
                read();
            })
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
            new_mode,
            picker_open,
            picker_dir,
            picker_repo,
            picker_entries,
            picker_loaded,
            picker_busy,
            picker_error,
            picker_status,
            read,
            submit,
            new_file,
            load_dir,
            toggle_picker,
            pick_file,
        }
    }

    pub fn read(&self) -> Rc<dyn Fn()> {
        self.read.clone()
    }

    pub fn submit(&self) -> Rc<dyn Fn()> {
        self.submit.clone()
    }

    /// 进入新建模式：清空正文与 sha，路径/仓库取当前输入；提交时不带 sha。
    pub fn new_file(&self) -> Rc<dyn Fn()> {
        self.new_file.clone()
    }

    /// 进入某个目录（空串回到仓库根目录）。
    pub fn load_dir(&self) -> Rc<dyn Fn(String)> {
        self.load_dir.clone()
    }

    /// 展开 / 收起文件选择器；展开时从仓库根目录重新加载。
    pub fn toggle_picker(&self) -> Rc<dyn Fn()> {
        self.toggle_picker.clone()
    }

    /// 选中文件：填入路径输入框并立即读取（复用 read 流程）。
    pub fn pick_file(&self) -> Rc<dyn Fn(String)> {
        self.pick_file.clone()
    }
}

/// 读取成功：把正文/sha 同步进编辑器，退出新建模式，并重置上一次提交提示。
#[allow(clippy::too_many_arguments)]
fn apply_read(
    outcome: ReadOutcome,
    content: Signal<String>,
    sha: Signal<String>,
    loaded_path: Signal<String>,
    loaded_repo: Signal<String>,
    message: Signal<String>,
    status: Signal<String>,
    commit_url: Signal<String>,
    new_mode: Signal<bool>,
) {
    let count = outcome.text.chars().count();
    content.set(outcome.text);
    sha.set(outcome.sha);
    loaded_path.set(outcome.path.clone());
    loaded_repo.set(outcome.repo);
    new_mode.set(false);
    // 只覆盖自动生成的默认说明，保留用户自己写的提交信息。
    if message.get().is_empty()
        || message.get().starts_with("更新 ")
        || message.get().starts_with("新建 ")
    {
        message.set(format!("更新 {}", outcome.path));
    }
    commit_url.set(String::new());
    status.set(format!("已读取 {}（{} 字）", outcome.path, count));
}

/// 提交成功：更新新 sha 与提交链接；新建模式提交成功后退出，后续按正常更新。
fn apply_commit(
    outcome: CommitOutcome,
    sha: Signal<String>,
    loaded_path: Signal<String>,
    new_mode: Signal<bool>,
    status: Signal<String>,
    commit_url: Signal<String>,
) {
    let result = outcome.result;
    if !result.content_sha.is_empty() {
        sha.set(result.content_sha);
    }
    commit_url.set(result.html_url);
    let was_new = new_mode.get();
    new_mode.set(false);
    if was_new {
        status.set(format!(
            "已新建 {}（提交 {}）",
            loaded_path.get(),
            github::short_sha(&result.commit_sha)
        ));
    } else {
        status.set(format!("已提交 {}", github::short_sha(&result.commit_sha)));
    }
}

/// 目录加载成功：更新列表与当前位置；仓库随响应写入，避免串数据。
fn apply_dir(
    outcome: DirOutcome,
    entries: Signal<Vec<ContentEntry>>,
    dir: Signal<String>,
    repo: Signal<String>,
    loaded: Signal<bool>,
    error: Signal<bool>,
    status: Signal<String>,
) {
    let count = outcome.entries.len();
    let label = dir_label(&outcome.repo, &outcome.dir);
    entries.set(outcome.entries);
    dir.set(outcome.dir);
    repo.set(outcome.repo);
    loaded.set(true);
    error.set(false);
    status.set(if count == 0 {
        format!("{label} 是空目录")
    } else {
        format!("{count} 项")
    });
}

/// 目录加载失败：清空列表并把错误留在选择器内，不污染编辑器的读写状态。
fn apply_dir_error(
    error_text: String,
    entries: Signal<Vec<ContentEntry>>,
    loaded: Signal<bool>,
    error: Signal<bool>,
    status: Signal<String>,
) {
    entries.set(Vec::new());
    loaded.set(false);
    error.set(true);
    status.set(format!("加载目录失败：{error_text}"));
}

/// 选择器标题：根目录显示仓库名，子目录拼相对路径。
fn dir_label(repo: &str, dir: &str) -> String {
    if repo.is_empty() {
        "未选择仓库".to_string()
    } else if dir.is_empty() {
        format!("{repo}（根目录）")
    } else {
        format!("{repo}/{dir}")
    }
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
    let new_file = state.new_file();
    let load_dir = state.load_dir();
    let toggle_picker = state.toggle_picker();
    let pick_file = state.pick_file();
    let path = state.path;
    let content = state.content;
    let message = state.message;
    let loaded_path = state.loaded_path;
    let loaded_repo = state.loaded_repo;
    let status = state.status;
    let busy = state.busy;
    let submitting = state.submitting;
    let commit_url = state.commit_url;
    let picker_open = state.picker_open;
    let picker_dir = state.picker_dir;
    let picker_repo = state.picker_repo;
    let picker_entries = state.picker_entries;
    let picker_loaded = state.picker_loaded;
    let picker_busy = state.picker_busy;
    let picker_error = state.picker_error;
    let picker_status = state.picker_status;

    let read_button = read.clone();
    let submit_button = submit.clone();
    let open_commit = open_url.clone();
    let toggle_button = toggle_picker.clone();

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
            view()
                .flex_row()
                .items_center()
                .justify_between()
                .gap_2()
                .child(
                    view()
                        .flex_col()
                        .gap_1()
                        .child(
                            text("编辑文件")
                                .text_size(px(15.0))
                                .font_weight(FontWeight::BOLD),
                        )
                        .child(
                            text("读取单个文件并提交 · repo scope")
                                .text_size(px(10.0))
                                .text_color(move || theme().muted_foreground),
                        ),
                )
                .child(
                    text(move || {
                        let repo = selected.get();
                        if repo.is_empty() {
                            "未选择仓库".to_string()
                        } else {
                            repo
                        }
                    })
                    .font_family(MONO)
                    .text_size(px(10.0))
                    .text_color(move || theme().muted_foreground),
                ),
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
                        .w(px(44.0)),
                )
                .child(
                    text(move || {
                        let repo = selected.get();
                        if repo.is_empty() {
                            "先在「仓库」里选一个仓库".to_string()
                        } else {
                            repo
                        }
                    })
                    .font_family(MONO)
                    .text_size(px(11.0))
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
                        .w(px(44.0)),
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
                .child(secondary_button(
                    "读取",
                    "github-edit-read",
                    move || !busy.get() && !submitting.get(),
                    read_button,
                ))
                .child(secondary_button(
                    "新建",
                    "github-edit-new",
                    move || !busy.get() && !submitting.get(),
                    new_file,
                )),
        )
        // 浏览文件：展开后从已选仓库根目录逐层选择。
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .flex_wrap()
                .child(view().w(px(44.0)))
                .child(
                    view()
                        .test_id("github-edit-picker-toggle")
                        .px_3()
                        .py_1()
                        .rounded(px(8.0))
                        .squircle()
                        .transition()
                        .bg(move || theme().muted)
                        .active(|s| s.opacity(0.7))
                        .on_press(move || toggle_button())
                        .child(
                            text(move || {
                                if picker_open.get() {
                                    "收起浏览".to_string()
                                } else {
                                    "浏览文件".to_string()
                                }
                            })
                            .text_size(px(11.0))
                            .text_color(move || theme().muted_foreground),
                        ),
                )
                .child(
                    text(if logged_in {
                        "只读文件树：点目录进入，点文件填入路径并读取"
                    } else {
                        "需要登录后才能浏览仓库文件"
                    })
                    .text_size(px(10.0))
                    .text_color(move || theme().muted_foreground),
                ),
        )
        .child(when(move || picker_open.get(), {
            let load_parent = load_dir.clone();
            let load_refresh = load_dir.clone();
            let load_rows = load_dir.clone();
            let pick_rows = pick_file.clone();
            move || {
                let load_parent = load_parent.clone();
                let load_refresh = load_refresh.clone();
                view()
                    .test_id("github-edit-picker")
                    .flex_col()
                    .gap_2()
                    .p_3()
                    .bg(move || theme().muted)
                    .border_1()
                    .border_color(move || theme().border)
                    .rounded(px(10.0))
                    .squircle()
                    .child(
                        view()
                            .flex_row()
                            .items_center()
                            .gap_2()
                            .child(
                                text(move || {
                                    let repo = selected.get();
                                    if repo.is_empty() {
                                        "未选择仓库".to_string()
                                    } else {
                                        dir_label(&repo, &picker_dir.get())
                                    }
                                })
                                .flex_1()
                                .font_family(MONO)
                                .text_size(px(11.0))
                                .font_weight(FontWeight::SEMIBOLD),
                            )
                            .child(when(
                                move || {
                                    !picker_dir.get().is_empty()
                                        && picker_repo.get() == selected.get()
                                },
                                {
                                    let load_parent = load_parent.clone();
                                    move || {
                                        let load = load_parent.clone();
                                        small_button(
                                            "↑ 上一级",
                                            "github-edit-picker-parent",
                                            Rc::new(move || {
                                                load(github::parent_path(&picker_dir.get()))
                                            }),
                                        )
                                    }
                                },
                            ))
                            .child({
                                let load_refresh = load_refresh.clone();
                                small_button(
                                    "刷新",
                                    "github-edit-picker-refresh",
                                    Rc::new(move || {
                                        // 同仓库刷新当前目录；仓库已切换则回到新仓库根目录。
                                        let dir = if picker_repo.get() == selected.get() {
                                            picker_dir.get()
                                        } else {
                                            String::new()
                                        };
                                        load_refresh(dir);
                                    }),
                                )
                            }),
                    )
                    .child(
                        text(move || {
                            if picker_busy.get() || picker_error.get() || !picker_loaded.get() {
                                picker_status.get()
                            } else if picker_repo.get() != selected.get() {
                                "仓库已切换，点「刷新」从新仓库根目录浏览。".to_string()
                            } else {
                                let entries = picker_entries.get();
                                if entries.is_empty() {
                                    format!(
                                        "{} 是空目录",
                                        dir_label(&selected.get(), &picker_dir.get())
                                    )
                                } else {
                                    format!("{} 项", entries.len())
                                }
                            }
                        })
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                    )
                    .child(when(move || picker_repo.get() == selected.get(), {
                        let load_rows = load_rows.clone();
                        let pick_rows = pick_rows.clone();
                        move || {
                            let load_rows = load_rows.clone();
                            let pick_rows = pick_rows.clone();
                            each(
                                move || picker_entries.get(),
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
                                    let load = load_rows.clone();
                                    let pick = pick_rows.clone();
                                    view()
                                        .flex_row()
                                        .items_center()
                                        .gap_2()
                                        .py_1()
                                        .border_b_1()
                                        .border_color(move || theme().border)
                                        .transition()
                                        .active(|s| s.opacity(0.7))
                                        .on_press(move || {
                                            if is_dir {
                                                load(entry_path.clone());
                                            } else {
                                                pick(entry_path.clone());
                                            }
                                        })
                                        .child(
                                            text(label)
                                                .flex_1()
                                                .font_family(MONO)
                                                .text_size(px(12.0))
                                                .font_weight(FontWeight::SEMIBOLD),
                                        )
                                        .child(
                                            text(meta)
                                                .text_size(px(10.0))
                                                .text_color(move || theme().muted_foreground),
                                        )
                                },
                            )
                        }
                    }))
            }
        }))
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
                        text("内容")
                            .text_size(px(10.0))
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
                            text("仓库或路径已改变，请重新读取或重新新建后再提交。")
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

fn small_button(
    label: &'static str,
    test_id: &'static str,
    action: Rc<dyn Fn()>,
) -> impl IntoElement {
    view()
        .test_id(test_id)
        .px_2()
        .py_1()
        .rounded(px(6.0))
        .squircle()
        .transition()
        .bg(move || theme().accent)
        .active(|s| s.opacity(0.7))
        .on_press(move || action())
        .child(
            text(label)
                .text_size(px(10.0))
                .text_color(move || theme().accent_foreground),
        )
}

fn secondary_button(
    label: &'static str,
    test_id: &'static str,
    enabled: impl Fn() -> bool + 'static,
    action: Rc<dyn Fn()>,
) -> impl IntoElement {
    view()
        .test_id(test_id)
        .px_3()
        .py_2()
        .rounded(px(8.0))
        .squircle()
        .transition()
        .bg(move || theme().muted)
        .opacity(move || if enabled() { 1.0_f32 } else { 0.5_f32 })
        .active(|s| s.opacity(0.7))
        .on_press(move || action())
        .child(
            text(label)
                .text_size(px(11.0))
                .font_weight(FontWeight::MEDIUM)
                .text_color(move || theme().muted_foreground),
        )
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_edit_paths() {
        assert_eq!(normalize_path("  README.md  "), "README.md");
        assert_eq!(normalize_path("/src/main.ts/"), "src/main.ts");
        assert_eq!(normalize_path("///"), "");
    }

    #[test]
    fn picker_labels_name_the_current_directory() {
        assert_eq!(dir_label("", ""), "未选择仓库");
        assert_eq!(
            dir_label("Gaubee/gaubee.com", ""),
            "Gaubee/gaubee.com（根目录）"
        );
        assert_eq!(
            dir_label("Gaubee/gaubee.com", "src"),
            "Gaubee/gaubee.com/src"
        );
    }
}
