//! 终端：三端同构的应用命令面板。
//!
//! 迁移的是 gaubee.com 终端里的「应用命令」语义，不是系统 shell：
//! 不启动本地进程、不写文件，只把 `ls/cat/readme/json` 这些操作映射到
//! 已选仓库的 GitHub Contents / README API 和本地 serde_json。
//!
//! 仓库槽与「GitHub 仓库」应用共享：`use <owner/repo>` 会同时更新
//! `Arc<Mutex<String>>` 与 `github_selected` Signal。
//!
//! 异步模式与 `github_edit` 一致：桌面用线程 + 槽 + 组件作用域 interval，
//! Web 用常驻 channel + `spawn`；回调里不注册 interval。

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::{Arc, Mutex};

#[cfg(not(target_arch = "wasm32"))]
use std::time::Duration;

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine::github::{self, ContentEntry, README_LIMIT};
use crate::platform::{HttpClient, Platform, Result};
use crate::ui::{Glass, Squircle};

/// 终端输出统一用等宽字体。
const MONO: &str = "SF Mono, Menlo, Consolas, monospace";

/// 输出日志最多保留的字符数（防止反复 cat/readme 把内存撑大）。
const LOG_LIMIT: usize = 60000;

/// 命令历史最多保留的条数（输入框 ↑/↓ 调出）。
const HISTORY_LIMIT: usize = 50;

/// `help` 的完整文案。
///
/// 每条命令单独一行，命令与说明用 ` — ` 分隔：窄屏或字体回退时说明换行，
/// 命令本身仍完整可读，不依赖空格列对齐。
const HELP: &str = "\
可用命令（每条一行，命令与说明用 — 分隔）：

help — 显示这份帮助
clear — 清空输出
repo — 显示当前共享的已选仓库
use <owner/repo> — 设置共享仓库（GitHub 应用同步可见）
ls [path] — 列出仓库目录（目录在前，按名称排序）
cat <path> — 读取文件正文（最多 4000 字）
readme — 拉取默认分支 README（最多 4000 字）
json format <text> — 本地格式化 JSON
json minify <text> — 本地压缩 JSON

说明：这是应用命令面板，不是系统 shell；不会启动本地进程，也不做文件写入/删除/提交。";

/// 一次需要网络的命令。
#[derive(Clone, Debug, PartialEq, Eq)]
enum Job {
    Ls { repo: String, path: String },
    Cat { repo: String, path: String },
    Readme { repo: String },
}

impl Job {
    fn label(&self) -> &'static str {
        match self {
            Job::Ls { .. } => "ls",
            Job::Cat { .. } => "cat",
            Job::Readme { .. } => "readme",
        }
    }
}

/// 网络命令的结果（只含可直接展示的数据）。
enum Outcome {
    Ls {
        repo: String,
        path: String,
        entries: Vec<ContentEntry>,
    },
    Cat {
        path: String,
        text: String,
    },
    Readme {
        repo: String,
        name: String,
        text: String,
    },
}

struct Finished {
    job: Job,
    result: Result<Outcome>,
}

/// 终端的全部状态。`new` 必须在组件作用域里调用（interval / channel 常驻）。
#[derive(Clone)]
pub struct TerminalState {
    /// 纯文本输出日志（每条命令都回显 `> cmd`）。
    pub log: Signal<String>,
    /// 当前输入的命令。
    pub input: Signal<String>,
    /// 状态行：就绪 / 执行中 / 命令结果。
    pub status: Signal<String>,
    pub busy: Signal<bool>,
    /// 已执行命令（按时间顺序，最新在尾部）。
    history: Rc<RefCell<Vec<String>>>,
    /// 正在浏览的历史位置；`None` 表示不在浏览（停在当前输入）。
    history_cursor: Rc<Cell<Option<usize>>>,
    run: Rc<dyn Fn()>,
}

impl TerminalState {
    pub fn new(
        platform: Arc<dyn Platform>,
        repo: Arc<Mutex<String>>,
        selected: Signal<String>,
    ) -> Self {
        let log = signal(String::new());
        let input = signal(String::new());
        let status = signal("就绪。输入 help 查看命令。".to_string());
        let busy = signal(false);
        let history = Rc::new(RefCell::new(Vec::<String>::new()));
        let history_cursor = Rc::new(Cell::new(None));
        let dispatch = Self::dispatcher(platform.clone(), log, status, busy);

        let run: Rc<dyn Fn()> = {
            let platform = platform.clone();
            let history = history.clone();
            let history_cursor = history_cursor.clone();
            Rc::new(move || {
                if busy.get() {
                    return;
                }
                let command = input.get().trim().to_string();
                if command.is_empty() {
                    return;
                }
                input.set(String::new());
                push_block(log, &format!("> {command}"));

                // 记录历史：相邻重复命令只留一条，最多 HISTORY_LIMIT 条。
                {
                    let mut entries = history.borrow_mut();
                    if entries.last() != Some(&command) {
                        entries.push(command.clone());
                        if entries.len() > HISTORY_LIMIT {
                            entries.remove(0);
                        }
                    }
                }
                history_cursor.set(None);

                let (name, rest) = split_command(&command);
                let lower = name.to_ascii_lowercase();
                let start_network = |job: Job| {
                    if selected.get().is_empty() {
                        push_block(log, "未选择仓库：先运行 use <owner/repo>。");
                        status.set("未选择仓库".into());
                        return;
                    }
                    let Some(token) = token_of(platform.as_ref()) else {
                        push_block(log, "未登录：先回首页完成 GitHub 登录，再运行网络命令。");
                        status.set("未登录".into());
                        return;
                    };
                    busy.set(true);
                    status.set(format!("执行中：{}", job.label()));
                    dispatch(job, token);
                };

                match lower.as_str() {
                    "help" => {
                        push_block(log, HELP);
                        status.set("就绪。".into());
                    }
                    "clear" => {
                        // 清空包括这条 `> clear` 在内的一切输出。
                        log.set(String::new());
                        status.set("输出已清空。".into());
                    }
                    "repo" => {
                        let current = selected.get();
                        if current.is_empty() {
                            push_block(
                                log,
                                "当前未选择仓库。用 use <owner/repo> 选择，或到「GitHub 仓库」点一个仓库。",
                            );
                        } else {
                            push_block(log, &format!("当前仓库：{current}"));
                        }
                        status.set("就绪。".into());
                    }
                    "use" => match parse_repo(rest) {
                        Some(target) => {
                            if let Ok(mut guard) = repo.lock() {
                                *guard = target.clone();
                            }
                            selected.set(target.clone());
                            push_block(log, &format!("已切换仓库：{target}（与 GitHub 应用同步）"));
                            status.set("就绪。".into());
                        }
                        None => {
                            push_block(log, "用法：use <owner/repo>，例如 use Gaubee/gaubee.com。");
                            status.set("仓库格式不对".into());
                        }
                    },
                    "ls" => {
                        let current = selected.get();
                        start_network(Job::Ls {
                            repo: current,
                            path: normalize_path(rest),
                        });
                    }
                    "cat" => {
                        let path = normalize_path(rest);
                        if path.is_empty() {
                            push_block(log, "用法：cat <path>，例如 cat README.md。");
                            status.set("缺少文件路径".into());
                        } else {
                            let current = selected.get();
                            start_network(Job::Cat {
                                repo: current,
                                path,
                            });
                        }
                    }
                    "readme" => {
                        let current = selected.get();
                        start_network(Job::Readme { repo: current });
                    }
                    "json" => {
                        let (sub, text) = split_command(rest);
                        match sub.to_ascii_lowercase().as_str() {
                            "format" | "minify" if text.is_empty() => {
                                push_block(log, &format!("用法：json {sub} <text>"));
                                status.set("缺少 JSON 文本".into());
                            }
                            "format" => match format_json(text, true) {
                                Ok(pretty) => {
                                    push_block(log, &format!("JSON 格式化结果：\n{pretty}"));
                                    status.set("json format 完成".into());
                                }
                                Err(error) => {
                                    push_block(log, &format!("JSON 解析失败：{error}"));
                                    status.set("JSON 解析失败".into());
                                }
                            },
                            "minify" => match format_json(text, false) {
                                Ok(compact) => {
                                    push_block(log, &format!("JSON 压缩结果：\n{compact}"));
                                    status.set("json minify 完成".into());
                                }
                                Err(error) => {
                                    push_block(log, &format!("JSON 解析失败：{error}"));
                                    status.set("JSON 解析失败".into());
                                }
                            },
                            _ => {
                                push_block(log, "用法：json format <text> 或 json minify <text>。");
                                status.set("未知的 json 子命令".into());
                            }
                        }
                    }
                    _ => {
                        push_block(log, &format!("未知命令：{name}\n输入 help 查看可用命令。"));
                        status.set("未知命令".into());
                    }
                }
            })
        };

        Self {
            log,
            input,
            status,
            busy,
            history,
            history_cursor,
            run,
        }
    }

    /// ↑：更早的一条历史命令；已在最早一条时停住。
    pub fn history_previous(&self) -> Option<String> {
        let entries = self.history.borrow();
        let (command, cursor) = history_step(&entries, self.history_cursor.get(), true)?;
        self.history_cursor.set(cursor);
        Some(command)
    }

    /// ↓：更新的一条历史命令；越过最新一条回到空输入。
    /// 不在浏览历史时返回 `None`。
    pub fn history_next(&self) -> Option<String> {
        let entries = self.history.borrow();
        let (command, cursor) = history_step(&entries, self.history_cursor.get(), false)?;
        self.history_cursor.set(cursor);
        Some(command)
    }

    /// 构造网络命令的投递器；桌面/ Web 各自的常驻机制在返回前装好。
    fn dispatcher(
        platform: Arc<dyn Platform>,
        log: Signal<String>,
        status: Signal<String>,
        busy: Signal<bool>,
    ) -> Rc<dyn Fn(Job, String)> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let slot: Arc<Mutex<Option<Finished>>> = Arc::new(Mutex::new(None));
            {
                let slot = slot.clone();
                let handle = set_interval(Duration::from_millis(200), move || {
                    let finished = slot.lock().ok().and_then(|mut slot| slot.take());
                    if let Some(finished) = finished {
                        apply_finished(finished, log, status, busy);
                    }
                });
                std::mem::forget(handle);
            }
            let dispatch = {
                let platform = platform.clone();
                let slot = slot.clone();
                Rc::new(move |job: Job, token: String| {
                    let http = platform.http();
                    let rt = crate::runtime();
                    let slot = slot.clone();
                    std::thread::spawn(move || {
                        let result = rt.block_on(run_job(http, &token, job.clone()));
                        if let Ok(mut guard) = slot.lock() {
                            *guard = Some(Finished { job, result });
                        }
                    });
                })
            };
            dispatch
        }

        #[cfg(target_arch = "wasm32")]
        {
            let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<(Job, String)>();
            {
                let platform = platform.clone();
                spawn(async move {
                    while let Some((job, token)) = rx.recv().await {
                        let http = platform.http();
                        let result = run_job(http, &token, job.clone()).await;
                        apply_finished(Finished { job, result }, log, status, busy);
                    }
                });
            }
            let dispatch = Rc::new(move |job: Job, token: String| {
                let _ = tx.send((job, token));
            });
            dispatch
        }
    }

    pub fn run(&self) -> Rc<dyn Fn()> {
        self.run.clone()
    }
}

/// 把命令拆成（命令名, 其余参数），保留参数里的空格。
fn split_command(raw: &str) -> (&str, &str) {
    let trimmed = raw.trim();
    match trimmed.split_once(|c: char| c.is_whitespace()) {
        Some((name, rest)) => (name, rest.trim_start()),
        None => (trimmed, ""),
    }
}

/// 校验并规范化 `owner/repo`；不合法返回 None。
fn parse_repo(raw: &str) -> Option<String> {
    let target = raw.trim();
    let mut parts = target.split('/');
    let owner = parts.next().unwrap_or("");
    let repo = parts.next().unwrap_or("");
    if owner.is_empty()
        || repo.is_empty()
        || parts.next().is_some()
        || owner.chars().any(char::is_whitespace)
        || repo.chars().any(char::is_whitespace)
    {
        return None;
    }
    Some(format!("{owner}/{repo}"))
}

/// 路径统一去掉首尾空白与 `/`（Contents API 不需要前导斜杠）。
fn normalize_path(raw: &str) -> String {
    raw.trim().trim_matches('/').to_string()
}

fn token_of(platform: &dyn Platform) -> Option<String> {
    platform
        .load_token()
        .filter(|token| !token.trim().is_empty())
}

/// 本地 JSON 格式化/压缩；非法 JSON 返回 serde_json 的中文上下文错误。
fn format_json(text: &str, pretty: bool) -> Result<String> {
    let value: serde_json::Value = serde_json::from_str(text).map_err(|error| {
        format!(
            "不是合法 JSON（第 {} 行第 {} 列）：{error}",
            error.line(),
            error.column()
        )
    })?;
    if pretty {
        serde_json::to_string_pretty(&value).map_err(|error| format!("格式化失败：{error}"))
    } else {
        serde_json::to_string(&value).map_err(|error| format!("压缩失败：{error}"))
    }
}

/// 截断到 `limit` 字符，返回（截断后的文本, 是否发生截断）。
fn truncate_chars(text: &str, limit: usize) -> (String, bool) {
    let count = text.chars().count();
    if count > limit {
        (text.chars().take(limit).collect(), true)
    } else {
        (text.to_string(), false)
    }
}

/// 追加一段输出；超过上限时从头部裁掉旧内容。
fn push_block(log: Signal<String>, block: &str) {
    let mut next = log.get();
    if !next.is_empty() && !block.is_empty() {
        next.push('\n');
    }
    next.push_str(block);
    let count = next.chars().count();
    if count > LOG_LIMIT {
        next = next.chars().skip(count - LOG_LIMIT).collect();
    }
    log.set(next);
}

/// 输入框 ↑/↓ 在历史里的落点：`back=true` 是 ↑（更早），false 是 ↓（更新）。
/// 返回（要填回输入框的命令, 新游标）；空历史返回 `None`。
/// ↑ 停在最早一条；↓ 越过最新一条回到空输入并清空游标。
fn history_step(
    entries: &[String],
    cursor: Option<usize>,
    back: bool,
) -> Option<(String, Option<usize>)> {
    if entries.is_empty() {
        return None;
    }
    if back {
        let index = match cursor {
            Some(index) => index.saturating_sub(1),
            None => entries.len() - 1,
        };
        Some((entries[index].clone(), Some(index)))
    } else {
        let index = cursor?;
        if index + 1 < entries.len() {
            Some((entries[index + 1].clone(), Some(index + 1)))
        } else {
            Some((String::new(), None))
        }
    }
}

/// 执行一次网络命令（在桌面线程的 runtime / Web 的 spawn 任务里）。
async fn run_job(http: Arc<dyn HttpClient>, token: &str, job: Job) -> Result<Outcome> {
    match job {
        Job::Ls { repo, path } => {
            let entries = github::list_contents(http, token, &repo, &path).await?;
            Ok(Outcome::Ls {
                repo,
                path,
                entries: github::sorted_entries(entries),
            })
        }
        Job::Cat { repo, path } => {
            let (text, _sha) = github::read_file_with_sha(http, token, &repo, &path).await?;
            Ok(Outcome::Cat { path, text })
        }
        Job::Readme { repo } => {
            let readme = github::repo_readme(http, token, &repo).await?;
            Ok(Outcome::Readme {
                repo,
                name: readme.name,
                text: readme.text,
            })
        }
    }
}

/// 把网络命令结果写回输出日志与状态行。
fn apply_finished(
    finished: Finished,
    log: Signal<String>,
    status: Signal<String>,
    busy: Signal<bool>,
) {
    match finished.result {
        Ok(Outcome::Ls {
            repo,
            path,
            entries,
        }) => {
            let count = entries.len();
            let place = if path.is_empty() {
                format!("{repo}/（根目录）")
            } else {
                format!("{repo}/{path}")
            };
            let mut lines = vec![format!("{place} · {count} 项")];
            if entries.is_empty() {
                lines.push("（空目录）".into());
            }
            for entry in entries {
                if entry.is_dir() {
                    lines.push(format!("  [目录] {}", entry.name));
                } else if entry.size > 0 {
                    lines.push(format!("  [文件] {} · {} 字节", entry.name, entry.size));
                } else {
                    lines.push(format!("  [文件] {}", entry.name));
                }
            }
            push_block(log, &lines.join("\n"));
            status.set(format!("ls 完成：{count} 项"));
        }
        Ok(Outcome::Cat { path, text }) => {
            let total = text.chars().count();
            let (shown, truncated) = truncate_chars(&text, README_LIMIT);
            let header = if truncated {
                format!("{path}（前 {README_LIMIT} 字，原 {total} 字）")
            } else {
                format!("{path}（{total} 字）")
            };
            if shown.is_empty() {
                push_block(log, &format!("{header}\n（空文件）"));
            } else {
                push_block(log, &format!("{header}\n{shown}"));
            }
            status.set("cat 完成。".into());
        }
        Ok(Outcome::Readme { repo, name, text }) => {
            let count = text.chars().count();
            let header = format!("{repo} 的 {name}（前 {README_LIMIT} 字）");
            if text.is_empty() {
                push_block(log, &format!("{header}\n（README 为空）"));
            } else {
                push_block(log, &format!("{header}\n{text}"));
            }
            status.set(format!("readme 完成：{count} 字"));
        }
        Err(error) => {
            let label = finished.job.label();
            push_block(log, &format!("{label} 失败：{error}"));
            status.set(format!("{label} 失败"));
        }
    }
    busy.set(false);
}

/// 终端面板：说明 + 共享仓库 + 输入 + 输出日志。
pub fn panel(state: TerminalState, selected: Signal<String>, logged_in: bool) -> impl IntoElement {
    let key_state = state.clone();
    let run = state.run();
    let run_button = run.clone();
    let log = state.log;
    let input_value = state.input;
    let status = state.status;
    let busy = state.busy;

    // 输出区滚动句柄：日志每次追加后滚到底部，始终显示最新内容。
    // 无定时器：effect 只订阅日志变化，ScrollToEnd 由 core 在下一轮布局后
    // 按真实内容高度解析成 ScrollTo。
    let output_ref = element_ref();
    effect(move || {
        let _ = log.get();
        output_ref.scroll_to_end(false);
    });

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
            text("应用命令面板（不是系统 shell，不启动本地进程）。")
                .text_size(px(12.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(
            text(move || {
                let repo = selected.get();
                if repo.is_empty() {
                    "共享仓库：未选择（用 use <owner/repo> 或到「GitHub 仓库」选择）".to_string()
                } else {
                    format!("共享仓库：{repo}（与 GitHub 应用同步）")
                }
            })
            .font_family(MONO)
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(when(
            move || !logged_in,
            move || {
                text(
                    "未登录：ls / cat / readme 不可用；help / clear / repo / use / json 仍可使用。",
                )
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground)
            },
        ))
        // 输入 + 运行。
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .child(
                    input()
                        .test_id("terminal-input")
                        .flex_1()
                        .value(move || input_value.get())
                        .placeholder("输入命令，如 help / ls / cat README.md")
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
                        .submit_behavior(SubmitBehavior::Submit)
                        .on_change(move |text: &str| input_value.set(text.to_string()))
                        .on_key_press(move |key: &str| match key {
                            "ArrowUp" => {
                                if let Some(command) = key_state.history_previous() {
                                    input_value.set(command);
                                }
                            }
                            "ArrowDown" => {
                                if let Some(command) = key_state.history_next() {
                                    input_value.set(command);
                                }
                            }
                            _ => {}
                        })
                        .on_submit(move |_: &str| run()),
                )
                .child(
                    view()
                        .test_id("terminal-run")
                        .px_3()
                        .py_2()
                        .rounded(px(8.0))
                        .squircle()
                        .transition()
                        .bg(move || theme().primary)
                        .opacity(move || if busy.get() { 0.5_f32 } else { 1.0_f32 })
                        .active(|s| s.opacity(0.7))
                        .on_press(move || run_button())
                        .child(
                            text("运行")
                                .text_size(px(12.0))
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(move || theme().primary_foreground),
                        ),
                ),
        )
        // 状态行：busy 时显示进度。
        .child(
            view()
                .flex_row()
                .items_center()
                .justify_between()
                .gap_2()
                .child(
                    text(move || status.get())
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                )
                .child(when(
                    move || busy.get(),
                    move || {
                        text("执行中…")
                            .text_size(px(10.0))
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(move || theme().accent_foreground)
                    },
                )),
        )
        // 可滚动纯文本日志。
        .child(
            view()
                .test_id("terminal-output")
                .w_full()
                .h(px(420.0))
                .p_3()
                .bg(move || theme().muted)
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(10.0))
                .squircle()
                .child(
                    scroll()
                        .w_full()
                        .h_full()
                        .element_ref(&output_ref)
                        // 首次挂载/尺寸变化后也停在最新一行（返回终端时不必手动滚）。
                        .on_layout(move |_: &Bounds<Points>| output_ref.scroll_to_end(false))
                        .child(
                            text(move || {
                                let value = log.get();
                                if value.is_empty() {
                                    "输出会显示在这里。".to_string()
                                } else {
                                    value
                                }
                            })
                            .w_full()
                            .font_family(MONO)
                            .text_size(px(12.0))
                            .text_color(move || theme().foreground),
                        ),
                ),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_commands_without_losing_arguments() {
        assert_eq!(split_command("help"), ("help", ""));
        assert_eq!(split_command("  ls  src  "), ("ls", "src"));
        assert_eq!(
            split_command(r#"json format {"a": 1}"#),
            ("json", r#"format {"a": 1}"#)
        );
    }

    #[test]
    fn validates_owner_repo_targets() {
        assert_eq!(
            parse_repo("Gaubee/gaubee.com").as_deref(),
            Some("Gaubee/gaubee.com")
        );
        assert_eq!(parse_repo("  a/b  ").as_deref(), Some("a/b"));
        assert_eq!(parse_repo("a"), None);
        assert_eq!(parse_repo("a/b/c"), None);
        assert_eq!(parse_repo("/b"), None);
        assert_eq!(parse_repo("a/"), None);
        assert_eq!(parse_repo("a b/c"), None);
        assert_eq!(parse_repo(""), None);
    }

    #[test]
    fn normalizes_terminal_paths() {
        assert_eq!(normalize_path("  src/main.ts  "), "src/main.ts");
        assert_eq!(normalize_path("/src/"), "src");
        assert_eq!(normalize_path("///"), "");
    }

    #[test]
    fn formats_and_minifies_json_locally() {
        let pretty = format_json(r#"{"a":1}"#, true).unwrap();
        assert!(pretty.contains("\"a\": 1"), "{pretty}");
        let compact = format_json(r#"{ "a": 1 }"#, false).unwrap();
        assert_eq!(compact, r#"{"a":1}"#);

        let error = format_json("not json", true).unwrap_err();
        assert!(error.contains("不是合法 JSON"), "{error}");
    }

    #[test]
    fn truncates_to_limit_and_reports_it() {
        let (short, truncated) = truncate_chars("hello", 10);
        assert_eq!(short, "hello");
        assert!(!truncated);

        let (long, truncated) = truncate_chars("abcdef", 3);
        assert_eq!(long, "abc");
        assert!(truncated);

        let (multi, truncated) = truncate_chars("汉字测试", 2);
        assert_eq!(multi, "汉字");
        assert!(truncated);
    }

    #[test]
    fn help_lists_every_command_on_its_own_line() {
        for command in [
            "help", "clear", "repo", "use", "ls", "cat", "readme", "json",
        ] {
            let line = HELP
                .lines()
                .find(|line| line.starts_with(command))
                .unwrap_or_else(|| panic!("help 缺少 {command} 行"));
            assert!(
                line.contains(" — "),
                "help 的 {command} 行应用「 — 」分隔命令与说明：{line}"
            );
            assert!(
                !line.contains("  "),
                "help 的 {command} 行不应依赖连续空格对齐：{line}"
            );
        }
        assert!(HELP.contains("不是系统 shell"), "help 必须说明不是 shell");
    }

    #[test]
    fn history_walks_back_and_forward() {
        let entries = vec!["help".to_string(), "ls".to_string(), "repo".to_string()];

        // 不在历史里：↑ 从最新一条开始。
        let (command, cursor) = history_step(&entries, None, true).unwrap();
        assert_eq!(command, "repo");
        assert_eq!(cursor, Some(2));

        // 继续 ↑ 到最早；再 ↑ 停在最早。
        let (command, cursor) = history_step(&entries, cursor, true).unwrap();
        assert_eq!(command, "ls");
        let (command, cursor) = history_step(&entries, cursor, true).unwrap();
        assert_eq!(command, "help");
        let (command, cursor) = history_step(&entries, cursor, true).unwrap();
        assert_eq!(command, "help");
        assert_eq!(cursor, Some(0));

        // ↓ 回到更新；越过最新一条回到空输入。
        let (command, cursor) = history_step(&entries, cursor, false).unwrap();
        assert_eq!(command, "ls");
        let (command, cursor) = history_step(&entries, cursor, false).unwrap();
        assert_eq!(command, "repo");
        let (command, cursor) = history_step(&entries, cursor, false).unwrap();
        assert_eq!(command, "");
        assert_eq!(cursor, None);

        // 不在浏览历史时 ↓ 不动作；空历史两端都不动作。
        assert!(history_step(&entries, None, false).is_none());
        assert!(history_step(&[], None, true).is_none());
        assert!(history_step(&[], None, false).is_none());
    }
}
