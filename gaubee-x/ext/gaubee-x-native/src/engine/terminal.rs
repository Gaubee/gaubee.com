//! 终端：应用命令面板的纯逻辑（与旧 `views/terminal.rs` 同语义）。
//! 不启动本地进程；网络命令走 GitHub Contents/README API 与本地 JSON。

use std::sync::Arc;

use crate::engine::github::{self, README_LIMIT};
use crate::platform::{HttpClient, Platform, Result};

/// `help` 的完整文案（每条命令单独一行，`—` 分隔）。
pub const HELP: &str = "\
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

/// 输出日志最多保留的字符数。
pub const LOG_LIMIT: usize = 60000;
/// 命令历史最多保留条数。
pub const HISTORY_LIMIT: usize = 50;

/// 一次要执行的网络命令。
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Job {
    Ls { repo: String, path: String },
    Cat { repo: String, path: String },
    Readme { repo: String },
}

impl Job {
    pub fn label(&self) -> &'static str {
        match self {
            Job::Ls { .. } => "ls",
            Job::Cat { .. } => "cat",
            Job::Readme { .. } => "readme",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    Ls {
        repo: String,
        path: String,
        entries: Vec<github::ContentEntry>,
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

/// 把一次输入解析成两种结果：立即完成的本地输出，或需要网络的 Job。
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Step {
    /// 追加输出并设置状态；`log` 里包含 `> cmd` 回显。`clear=true` 表示清空全部输出。
    Done { log: String, status: String, clear: bool },
    /// 需要网络的命令（调用方检查仓库与登录态后再执行）。
    Network { job: Job, status: String },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct History {
    entries: Vec<String>,
    cursor: Option<usize>,
}

impl Default for History {
    fn default() -> Self {
        Self {
            entries: Vec::new(),
            cursor: None,
        }
    }
}

impl History {
    /// 记录一条命令（相邻重复只留一条，最多 HISTORY_LIMIT 条）。
    pub fn push(&mut self, command: &str) {
        if self.entries.last().map(String::as_str) != Some(command) {
            self.entries.push(command.to_string());
            if self.entries.len() > HISTORY_LIMIT {
                self.entries.remove(0);
            }
        }
        self.cursor = None;
    }

    pub fn previous(&mut self) -> Option<String> {
        let (command, cursor) = history_step(&self.entries, self.cursor, true)?;
        self.cursor = cursor;
        Some(command)
    }

    pub fn next(&mut self) -> Option<String> {
        let (command, cursor) = history_step(&self.entries, self.cursor, false)?;
        self.cursor = cursor;
        Some(command)
    }
}

pub fn split_command(raw: &str) -> (&str, &str) {
    let trimmed = raw.trim();
    match trimmed.split_once(|c: char| c.is_whitespace()) {
        Some((name, rest)) => (name, rest.trim_start()),
        None => (trimmed, ""),
    }
}

/// 校验并规范化 `owner/repo`；不合法返回 None。
pub fn parse_repo(raw: &str) -> Option<String> {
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

/// 路径统一去掉首尾空白与 `/`。
pub fn normalize_path(raw: &str) -> String {
    raw.trim().trim_matches('/').to_string()
}

/// 本地 JSON 格式化/压缩；非法 JSON 返回 serde_json 的中文上下文错误。
pub fn format_json(text: &str, pretty: bool) -> Result<String> {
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

pub fn truncate_chars(text: &str, limit: usize) -> (String, bool) {
    let count = text.chars().count();
    if count > limit {
        (text.chars().take(limit).collect(), true)
    } else {
        (text.to_string(), false)
    }
}

/// 追加一段输出；超过上限时从头部裁掉旧内容。
pub fn push_block(log: &mut String, block: &str) {
    if !log.is_empty() && !block.is_empty() {
        log.push('\n');
    }
    log.push_str(block);
    let count = log.chars().count();
    if count > LOG_LIMIT {
        *log = log.chars().skip(count - LOG_LIMIT).collect();
    }
}

pub fn token_of(platform: &dyn Platform) -> Option<String> {
    platform
        .load_token()
        .filter(|token| !token.trim().is_empty())
}

/// 执行一次输入（纯逻辑；网络命令返回 Job 交给调用方）。
pub fn step(command: &str, selected_repo: &str) -> Step {
    let command = command.trim();
    if command.is_empty() {
        return Step::Done { log: String::new(), status: String::new(), clear: false };
    }
    let mut log = String::new();
    push_block(&mut log, &format!("> {command}"));
    let (name, rest) = split_command(command);
    let lower = name.to_ascii_lowercase();
    let network = |job: Job| Step::Network {
        status: format!("执行中：{}", job.label()),
        job,
    };
    let start_network = |job: Job, log: &mut String| -> Step {
        if selected_repo.is_empty() {
            push_block(log, "未选择仓库：先运行 use <owner/repo>。");
            return Step::Done {
                log: log.clone(),
                status: "未选择仓库".into(),
                clear: false,
            };
        }
        network(job)
    };
    let done = |log: &mut String, status: &str| Step::Done {
        log: log.clone(),
        status: status.to_string(),
        clear: false,
    };
    match lower.as_str() {
        "help" => {
            push_block(&mut log, HELP);
            done(&mut log, "就绪。")
        }
        "clear" => Step::Done {
            log: String::new(),
            status: "输出已清空。".into(),
            clear: true,
        },
        "repo" => {
            if selected_repo.is_empty() {
                push_block(
                    &mut log,
                    "当前未选择仓库。用 use <owner/repo> 选择，或到「GitHub 仓库」点一个仓库。",
                );
            } else {
                push_block(&mut log, &format!("当前仓库：{selected_repo}"));
            }
            done(&mut log, "就绪。")
        }
        "use" => match parse_repo(rest) {
            Some(target) => {
                push_block(&mut log, &format!("已切换仓库：{target}（与 GitHub 应用同步）"));
                Step::Done {
                    log,
                    status: format!("已切换仓库：{target}"),
                    clear: false,
                }
            }
            None => {
                push_block(&mut log, "用法：use <owner/repo>，例如 use Gaubee/gaubee.com。");
                done(&mut log, "仓库格式不对")
            }
        },
        "ls" => {
            let path = normalize_path(rest);
            let job = Job::Ls {
                repo: selected_repo.to_string(),
                path,
            };
            start_network(job, &mut log)
        }
        "cat" => {
            let path = normalize_path(rest);
            if path.is_empty() {
                push_block(&mut log, "用法：cat <path>，例如 cat README.md。");
                done(&mut log, "缺少文件路径")
            } else {
                let job = Job::Cat {
                    repo: selected_repo.to_string(),
                    path,
                };
                start_network(job, &mut log)
            }
        }
        "readme" => {
            let job = Job::Readme {
                repo: selected_repo.to_string(),
            };
            start_network(job, &mut log)
        }
        "json" => {
            let (sub, text) = split_command(rest);
            match sub.to_ascii_lowercase().as_str() {
                "format" | "minify" if text.is_empty() => {
                    push_block(&mut log, &format!("用法：json {sub} <text>"));
                    done(&mut log, "缺少 JSON 文本")
                }
                "format" => match format_json(text, true) {
                    Ok(pretty) => {
                        push_block(&mut log, &format!("JSON 格式化结果：\n{pretty}"));
                        done(&mut log, "json format 完成")
                    }
                    Err(error) => {
                        push_block(&mut log, &format!("JSON 解析失败：{error}"));
                        done(&mut log, "JSON 解析失败")
                    }
                },
                "minify" => match format_json(text, false) {
                    Ok(compact) => {
                        push_block(&mut log, &format!("JSON 压缩结果：\n{compact}"));
                        done(&mut log, "json minify 完成")
                    }
                    Err(error) => {
                        push_block(&mut log, &format!("JSON 解析失败：{error}"));
                        done(&mut log, "JSON 解析失败")
                    }
                },
                _ => {
                    push_block(&mut log, "用法：json format <text> 或 json minify <text>。");
                    done(&mut log, "未知的 json 子命令")
                }
            }
        }
        _ => {
            push_block(
                &mut log,
                &format!("未知命令：{name}\n输入 help 查看可用命令。"),
            );
            done(&mut log, "未知命令")
        }
    }
}

/// 执行一次网络命令。
pub async fn run_job(http: Arc<dyn HttpClient>, token: &str, job: &Job) -> Result<Outcome> {
    match job {
        Job::Ls { repo, path } => {
            let entries = github::list_contents(http, token, repo, path).await?;
            Ok(Outcome::Ls {
                repo: repo.clone(),
                path: path.clone(),
                entries: github::sorted_entries(entries),
            })
        }
        Job::Cat { repo, path } => {
            let (text, _sha) = github::read_file_with_sha(http, token, repo, path).await?;
            Ok(Outcome::Cat {
                path: path.clone(),
                text,
            })
        }
        Job::Readme { repo } => {
            let readme = github::repo_readme(http, token, repo).await?;
            Ok(Outcome::Readme {
                repo: repo.clone(),
                name: readme.name,
                text: readme.text,
            })
        }
    }
}

/// 把网络命令结果格式化为追加输出与状态。
pub fn format_outcome(job: &Job, result: Result<Outcome>) -> (String, String) {
    match result {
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
            (lines.join("\n"), format!("ls 完成：{count} 项"))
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
                (format!("{header}\n（空文件）"), "cat 完成。".into())
            } else {
                (format!("{header}\n{shown}"), "cat 完成。".into())
            }
        }
        Ok(Outcome::Readme { repo, name, text }) => {
            let count = text.chars().count();
            let header = format!("{repo} 的 {name}（前 {README_LIMIT} 字）");
            if text.is_empty() {
                (
                    format!("{header}\n（README 为空）"),
                    format!("readme 完成：{count} 字"),
                )
            } else {
                (format!("{header}\n{text}"), format!("readme 完成：{count} 字"))
            }
        }
        Err(error) => {
            let label = job.label();
            (format!("{label} 失败：{error}"), format!("{label} 失败"))
        }
    }
}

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_commands() {
        assert_eq!(split_command("help"), ("help", ""));
        assert_eq!(split_command("  ls  src  "), ("ls", "src"));
        assert_eq!(
            split_command(r#"json format {"a": 1}"#),
            ("json", r#"format {"a": 1}"#)
        );
    }

    #[test]
    fn parses_repo_and_path() {
        assert_eq!(parse_repo(" Gaubee/gaubee.com "), Some("Gaubee/gaubee.com".into()));
        assert_eq!(parse_repo("bad"), None);
        assert_eq!(parse_repo("a/b/c"), None);
        assert_eq!(normalize_path("/src/main.ts/"), "src/main.ts");
    }

    #[test]
    fn formats_json_locally() {
        assert_eq!(format_json(r#"{"a":1}"#, true).unwrap(), "{\n  \"a\": 1\n}");
        assert_eq!(format_json(r#"{"a":1}"#, false).unwrap(), r#"{"a":1}"#);
        assert!(format_json("{nope", true).unwrap_err().contains("不是合法 JSON"));
    }

    #[test]
    fn history_steps_like_before() {
        let mut history = History::default();
        history.push("help");
        history.push("ls");
        history.push("ls");
        assert_eq!(history.previous().as_deref(), Some("ls"));
        assert_eq!(history.previous().as_deref(), Some("help"));
        assert_eq!(history.previous().as_deref(), Some("help"));
        assert_eq!(history.next().as_deref(), Some("ls"));
        assert_eq!(history.next().as_deref(), Some(""));
        assert_eq!(history.next(), None);
    }

    #[test]
    fn help_has_each_command_on_its_own_line() {
        for line in [
            "help — 显示这份帮助",
            "clear — 清空输出",
            "repo — 显示当前共享的已选仓库",
            "use <owner/repo> — 设置共享仓库（GitHub 应用同步可见）",
            "ls [path] — 列出仓库目录（目录在前，按名称排序）",
            "cat <path> — 读取文件正文（最多 4000 字）",
            "readme — 拉取默认分支 README（最多 4000 字）",
            "json format <text> — 本地格式化 JSON",
            "json minify <text> — 本地压缩 JSON",
            "不是系统 shell",
        ] {
            assert!(HELP.contains(line), "missing: {line}");
        }
    }

    #[test]
    fn step_handles_local_commands() {
        let Step::Done { log, status, .. } = step("help", "") else { panic!("help should be local"); };
        assert!(log.contains("> help"));
        assert_eq!(status, "就绪。");
        let Step::Done { log, clear, .. } = step("clear", "") else { panic!("clear local"); };
        assert!(clear);
        assert!(log.is_empty());
        let Step::Done { log, status, .. } = step("use sveltejs/svelte", "") else { panic!("use local"); };
        assert!(log.contains("已切换仓库：sveltejs/svelte"));
        assert!(status.contains("sveltejs/svelte"));
        let Step::Done { log, .. } = step("use bad", "") else { panic!("bad use"); };
        assert!(log.contains("用法：use"));
        let Step::Done { log, .. } = step("json format {\"a\":1}", "") else { panic!("json local"); };
        assert!(log.contains("JSON 格式化结果"));
        assert!(log.contains("\"a\": 1"));
        let Step::Done { log, .. } = step("nope", "") else { panic!("unknown local"); };
        assert!(log.contains("未知命令：nope"));
        assert!(log.contains("输入 help 查看可用命令。"));
    }

    #[test]
    fn step_routes_network_commands_and_checks_repo() {
        let Step::Done { log, status, .. } = step("ls", "") else { panic!("no repo should not return job"); };
        assert!(log.contains("未选择仓库：先运行 use"));
        assert_eq!(status, "未选择仓库");
        let Step::Network { job, status } = step("ls src", "Gaubee/gaubee.com") else { panic!("ls should need network"); };
        assert_eq!(
            job,
            Job::Ls {
                repo: "Gaubee/gaubee.com".into(),
                path: "src".into()
            }
        );
        assert_eq!(status, "执行中：ls");
    }

    #[test]
    fn formats_outcomes() {
        let job = Job::Ls {
            repo: "Gaubee/gaubee.com".into(),
            path: String::new(),
        };
        let entries = vec![serde_json::from_value::<github::ContentEntry>(serde_json::json!({
            "name": "src", "path": "src", "type": "dir"
        }))
        .unwrap()];
        let (text, status) = format_outcome(
            &job,
            Ok(Outcome::Ls {
                repo: "Gaubee/gaubee.com".into(),
                path: String::new(),
                entries,
            }),
        );
        assert!(text.contains("Gaubee/gaubee.com/（根目录） · 1 项"));
        assert!(text.contains("  [目录] src"));
        assert_eq!(status, "ls 完成：1 项");
        let (text, status) = format_outcome(
            &Job::Readme {
                repo: "sveltejs/svelte".into(),
            },
            Ok(Outcome::Readme {
                repo: "sveltejs/svelte".into(),
                name: "README.md".into(),
                text: "hello readme".into(),
            }),
        );
        assert!(text.contains("sveltejs/svelte 的 README.md（前 4000 字）"));
        assert!(text.contains("hello readme"));
        assert_eq!(status, "readme 完成：12 字");
    }
}
