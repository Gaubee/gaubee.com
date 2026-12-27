//! GitHub API 只读：仓库列表与最近提交（需要登录 token）。

use std::sync::Arc;

use serde::Deserialize;

use crate::platform::{HttpClient, Result};

pub const API_BASE: &str = "https://api.github.com";

/// API 根地址。测试用 `GAUBEE_X_GITHUB_API` 指向本地夹具。
pub fn api_base() -> String {
    crate::env_store::get_or("GAUBEE_X_GITHUB_API", API_BASE)
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct RepoSummary {
    pub full_name: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub private: bool,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub stargazers_count: u64,
    #[serde(default)]
    pub pushed_at: String,
    #[serde(default)]
    pub default_branch: String,
    #[serde(default)]
    pub fork: bool,
    #[serde(default)]
    pub archived: bool,
}

/// 仓库列表的本地筛选。API 只拉一次，视图在内存里过滤。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RepoFilter {
    All,
    Private,
    Fork,
    Archived,
}

impl RepoFilter {
    pub fn from_id(id: &str) -> Self {
        match id {
            "private" => Self::Private,
            "fork" => Self::Fork,
            "archived" => Self::Archived,
            _ => Self::All,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::All => "全部",
            Self::Private => "私有",
            Self::Fork => "Fork",
            Self::Archived => "已归档",
        }
    }

    fn matches(self, repo: &RepoSummary) -> bool {
        match self {
            Self::All => true,
            Self::Private => repo.private,
            Self::Fork => repo.fork,
            Self::Archived => repo.archived,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct RepoCounts {
    pub all: usize,
    pub private: usize,
    pub fork: usize,
    pub archived: usize,
    pub temp: usize,
}

/// 临时 e2e 仓库：默认折叠，避免把真正的仓库列表淹没。
pub fn is_temp_repo(full_name: &str) -> bool {
    full_name
        .rsplit('/')
        .next()
        .unwrap_or(full_name)
        .starts_with("keei-test-superagent-e2e-")
}

/// 按关键词与类型过滤仓库；关键词匹配 full_name 或 description。
pub fn filter_repos(repos: &[RepoSummary], query: &str, filter: RepoFilter) -> Vec<RepoSummary> {
    let query = query.trim().to_lowercase();
    repos
        .iter()
        .filter(|repo| filter.matches(repo))
        .filter(|repo| {
            if query.is_empty() {
                return true;
            }
            repo.full_name.to_lowercase().contains(&query)
                || repo
                    .description
                    .as_deref()
                    .unwrap_or_default()
                    .to_lowercase()
                    .contains(&query)
        })
        .cloned()
        .collect()
}

pub fn repo_counts(repos: &[RepoSummary]) -> RepoCounts {
    let mut counts = RepoCounts {
        all: repos.len(),
        ..RepoCounts::default()
    };
    for repo in repos {
        if repo.private {
            counts.private += 1;
        }
        if repo.fork {
            counts.fork += 1;
        }
        if repo.archived {
            counts.archived += 1;
        }
        if is_temp_repo(&repo.full_name) {
            counts.temp += 1;
        }
    }
    counts
}

pub async fn list_repos(http: Arc<dyn HttpClient>, token: &str) -> Result<Vec<RepoSummary>> {
    // 最多翻 10 页（1000 个仓库）；不足 100 即最后一页。
    let mut all = Vec::new();
    for page in 1..=10 {
        let url = format!(
            "{}/user/repos?per_page=100&page={page}&sort=updated&affiliation=owner,collaborator,organization_member",
            api_base()
        );
        let value = http.get_json_bearer(&url, token).await?;
        let mut batch: Vec<RepoSummary> =
            serde_json::from_value(value).map_err(|e| format!("GitHub 仓库列表格式异常：{e}"))?;
        let last = batch.len() < 100;
        all.append(&mut batch);
        if last {
            break;
        }
    }
    Ok(all)
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct CommitPerson {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub date: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct CommitInfo {
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub author: Option<CommitPerson>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct CommitSummary {
    #[serde(default)]
    pub sha: String,
    #[serde(default)]
    pub commit: CommitInfo,
}

pub async fn list_commits(
    http: Arc<dyn HttpClient>,
    token: &str,
    full_name: &str,
) -> Result<Vec<CommitSummary>> {
    let url = format!("{}/repos/{full_name}/commits?per_page=30", api_base());
    let value = http.get_json_bearer(&url, token).await?;
    serde_json::from_value(value).map_err(|e| format!("GitHub 提交列表格式异常：{e}"))
}

/// 提交 SHA 的前 7 位。
pub fn short_sha(sha: &str) -> String {
    sha.chars().take(7).collect()
}

/// 提交信息的第一行。
pub fn first_line(message: &str) -> String {
    message.lines().next().unwrap_or("").to_string()
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct IssueUser {
    #[serde(default)]
    pub login: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct IssueLabel {
    #[serde(default)]
    pub name: String,
}

/// Issues API 的条目；PR 也会出现在同一个列表里（带 `pull_request` 字段）。
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct IssueItem {
    #[serde(default)]
    pub number: u64,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub user: Option<IssueUser>,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub comments: u64,
    #[serde(default)]
    pub labels: Vec<IssueLabel>,
    #[serde(default)]
    pub pull_request: Option<serde_json::Value>,
    #[serde(default)]
    pub html_url: String,
}

impl IssueItem {
    pub fn is_pull_request(&self) -> bool {
        self.pull_request.is_some()
    }
}

pub async fn list_issues(
    http: Arc<dyn HttpClient>,
    token: &str,
    full_name: &str,
    state: &str,
) -> Result<Vec<IssueItem>> {
    let url = format!(
        "{}/repos/{full_name}/issues?state={state}&per_page=50&sort=updated",
        api_base()
    );
    let value = http.get_json_bearer(&url, token).await?;
    serde_json::from_value(value).map_err(|e| format!("GitHub Issues 格式异常：{e}"))
}

/// 目录项或文件项（GitHub Contents API）。
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct ContentEntry {
    pub name: String,
    pub path: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub sha: String,
}

impl ContentEntry {
    pub fn is_dir(&self) -> bool {
        self.kind == "dir"
    }
}

/// 目录在前、文件在后；同类按名字大小写不敏感排序（稳定），
/// 让文件选择器与浏览面板的展示顺序不受 API 返回顺序影响。
pub fn sorted_entries(mut entries: Vec<ContentEntry>) -> Vec<ContentEntry> {
    entries.sort_by(|left, right| {
        right
            .is_dir()
            .cmp(&left.is_dir())
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
    entries
}

/// 仓库语言的展示名：API 的 `None` 或空串统一显示为「未标注」，
/// 不再出现字面「?」。
pub fn language_label(language: Option<&str>) -> String {
    let language = language.unwrap_or("").trim();
    if language.is_empty() {
        "未标注".to_string()
    } else {
        language.to_string()
    }
}

/// 仓库描述的展示文本：GitHub 的 description 是纯文本字段，但不少人直接
/// 在里面写 Markdown（如 `[OpenSpec](https://…)`）。仓库列表与概览共用这
/// 一份剥离逻辑：保留链接文字、丢掉目标与包裹符号，避免把 `](https://…)`
/// 原样渲染出来。
pub fn description_text(description: Option<&str>) -> String {
    let raw = description.unwrap_or("").trim();
    if raw.is_empty() {
        return String::new();
    }
    let mut out = String::new();
    let mut rest = raw;
    while let Some(open) = rest.find('[') {
        // 方括号前的内容原样保留。
        let (head, tail) = rest.split_at(open);
        out.push_str(head);
        let Some(close) = tail.find(']') else {
            out.push_str(tail);
            rest = "";
            break;
        };
        let label = &tail[1..close];
        let after = &tail[close + 1..];
        // `[label](target)` 与 `[label][ref]` 保留 label；目标是纯文本
        // 字段里最常见的两种写法，不尝试解析嵌套括号等罕见形态。
        let strip_link = after
            .strip_prefix('(')
            .and_then(|inner| inner.find(')').map(|end| &inner[end + 1..]))
            .or_else(|| {
                after
                    .strip_prefix('[')
                    .and_then(|inner| inner.find(']').map(|end| &inner[end + 1..]))
            });
        match strip_link {
            Some(remainder) => {
                out.push_str(label);
                rest = remainder;
            }
            // 不是链接语法的方括号：原样输出，继续往后找。
            None => {
                out.push_str(&tail[..=close]);
                rest = after;
            }
        }
    }
    if !rest.is_empty() {
        out.push_str(rest);
    }
    out.trim().to_string()
}

/// 父目录路径；根目录或单段路径返回空字符串。
pub fn parent_path(path: &str) -> String {
    let path = path.trim().trim_matches('/');
    path.rsplit_once('/')
        .map(|(parent, _)| parent.to_string())
        .unwrap_or_default()
}

pub async fn list_contents(
    http: Arc<dyn HttpClient>,
    token: &str,
    full_name: &str,
    path: &str,
) -> Result<Vec<ContentEntry>> {
    let url = if path.is_empty() {
        format!("{}/repos/{full_name}/contents", api_base())
    } else {
        format!("{}/repos/{full_name}/contents/{path}", api_base())
    };
    let value = http.get_json_bearer(&url, token).await?;
    if value.is_array() {
        let entries: Vec<ContentEntry> =
            serde_json::from_value(value).map_err(|e| format!("GitHub 目录格式异常：{e}"))?;
        // 所有目录消费者（文件面板、编辑选择器、终端 ls）共享同一顺序：
        // 目录优先、再按名称；之前文件面板直接吃 API 原始顺序，`.vscode`
        // 这类目录会夹在文件中间。
        Ok(sorted_entries(entries))
    } else {
        let one: ContentEntry =
            serde_json::from_value(value).map_err(|e| format!("GitHub 文件条目格式异常：{e}"))?;
        Ok(vec![one])
    }
}

/// 读取文本文件（Contents API 的 base64 内容）。超过 1 MB 时 GitHub 不返回内容。
pub async fn read_file(
    http: Arc<dyn HttpClient>,
    token: &str,
    full_name: &str,
    path: &str,
) -> Result<String> {
    let url = format!("{}/repos/{full_name}/contents/{path}", api_base());
    let value = http.get_json_bearer(&url, token).await?;
    let encoding = value
        .get("encoding")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let content = value
        .get("content")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "这个文件没有可读内容（可能大于 1 MB）".to_string())?;
    decode_content(content, encoding)
}

/// 解码 Contents API 的内容（base64 或原文）。
pub fn decode_content(content: &str, encoding: &str) -> Result<String> {
    if encoding == "base64" {
        use base64::Engine as _;
        let cleaned: String = content.chars().filter(|c| !c.is_whitespace()).collect();
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(cleaned)
            .map_err(|e| format!("文件内容解码失败：{e}"))?;
        Ok(String::from_utf8_lossy(&bytes).to_string())
    } else {
        Ok(content.to_string())
    }
}

/// 读取文件正文与 blob sha（提交时需要文件当前 sha）。
pub async fn read_file_with_sha(
    http: Arc<dyn HttpClient>,
    token: &str,
    full_name: &str,
    path: &str,
) -> Result<(String, String)> {
    let url = format!(
        "{}/repos/{full_name}/contents/{}",
        api_base(),
        encode_content_path(path)
    );
    let value = http.get_json_bearer(&url, token).await?;
    parse_file_with_sha(&value)
}

/// 解析 Contents API 的单文件响应，返回（正文, sha）。
pub fn parse_file_with_sha(value: &serde_json::Value) -> Result<(String, String)> {
    let sha = value
        .get("sha")
        .and_then(|v| v.as_str())
        .filter(|sha| !sha.is_empty())
        .ok_or_else(|| "Contents API 没有返回文件 sha，无法安全提交".to_string())?;
    let encoding = value.get("encoding").and_then(|v| v.as_str()).unwrap_or("");
    let content = value
        .get("content")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "这个文件没有可读内容（可能大于 1 MB）".to_string())?;
    let text = decode_content(content, encoding)?;
    Ok((text, sha.to_string()))
}

/// 一次 Contents API 提交的结果。
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct CommitResult {
    /// 提交后文件的新 blob sha。
    pub content_sha: String,
    /// 新提交的 commit sha。
    pub commit_sha: String,
    /// GitHub 上的提交页面。
    pub html_url: String,
}

/// 提交单个文件（新建或更新）。`sha` 为空时省略，表示新建文件。
pub async fn commit_file(
    http: Arc<dyn HttpClient>,
    token: &str,
    full_name: &str,
    path: &str,
    content: &str,
    message: &str,
    sha: &str,
) -> Result<CommitResult> {
    let url = format!(
        "{}/repos/{full_name}/contents/{}",
        api_base(),
        encode_content_path(path)
    );
    let body = commit_body(content, message, sha);
    let value = http.put_json_bearer(&url, token, body).await?;
    parse_commit_result(&value)
}

/// 构造 Contents 提交请求体（base64 内容 + 可选旧 sha）。
pub fn commit_body(content: &str, message: &str, sha: &str) -> serde_json::Value {
    use base64::Engine as _;
    let encoded = base64::engine::general_purpose::STANDARD.encode(content.as_bytes());
    let mut body = serde_json::Map::new();
    body.insert(
        "message".to_string(),
        serde_json::Value::String(message.to_string()),
    );
    body.insert("content".to_string(), serde_json::Value::String(encoded));
    if !sha.is_empty() {
        body.insert(
            "sha".to_string(),
            serde_json::Value::String(sha.to_string()),
        );
    }
    serde_json::Value::Object(body)
}

/// 解析 Contents 提交响应（content.sha / commit.sha / commit.html_url）。
pub fn parse_commit_result(value: &serde_json::Value) -> Result<CommitResult> {
    let content_sha = value
        .pointer("/content/sha")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let commit_sha = value
        .pointer("/commit/sha")
        .and_then(|v| v.as_str())
        .filter(|sha| !sha.is_empty())
        .ok_or_else(|| "提交响应缺少 commit sha".to_string())?
        .to_string();
    let html_url = value
        .pointer("/commit/html_url")
        .and_then(|v| v.as_str())
        .or_else(|| value.pointer("/content/html_url").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();
    Ok(CommitResult {
        content_sha,
        commit_sha,
        html_url,
    })
}

/// 文件路径的最小百分号编码：保留 `/` 与 RFC 3986 非保留字符，
/// 其余字节（空格、`#`、`?`、非 ASCII 等）编码为 `%XX`。
pub fn encode_content_path(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for &byte in path.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// 一个仓库的 README 首屏。
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct Readme {
    pub repo: String,
    pub name: String,
    pub text: String,
}

/// README 正文最多保留的字符数。
pub const README_LIMIT: usize = 4000;

/// 通过 GitHub README API 拉取默认分支的 README，并截断到 4000 字。
///
/// API 返回的 `content` 是 base64，且每 60 字符带换行；`decode_content`
/// 会先忽略空白再解码。非 base64（超大文件）与空内容都返回中文错误。
pub async fn repo_readme(
    http: Arc<dyn HttpClient>,
    token: &str,
    full_name: &str,
) -> Result<Readme> {
    let full_name = full_name.trim();
    if full_name.is_empty() {
        return Err("先选一个收藏仓库".to_string());
    }
    if token.trim().is_empty() {
        return Err("请先登录 GitHub 再拉取 README".to_string());
    }
    let url = format!("{}/repos/{full_name}/readme", api_base());
    let value = http.get_json_bearer(&url, token).await.map_err(|error| {
        if error.contains("401") {
            format!("GitHub 登录已失效，请重新登录后再试（{error}）")
        } else if error.contains("404") {
            "没有找到这个仓库的 README".to_string()
        } else {
            error
        }
    })?;
    parse_readme(value, full_name)
}

/// 解析 README API 的 JSON（纯函数，便于单测 base64 / 非 base64 / 空内容）。
pub fn parse_readme(value: serde_json::Value, repo: &str) -> Result<Readme> {
    let name = value
        .get("name")
        .and_then(|v| v.as_str())
        .filter(|name| !name.is_empty())
        .unwrap_or("README")
        .to_string();
    let encoding = value.get("encoding").and_then(|v| v.as_str()).unwrap_or("");
    let content = value.get("content").and_then(|v| v.as_str()).unwrap_or("");
    if content.trim().is_empty() {
        return Err("README 内容为空（可能大于 1 MB 或没有权限读取）".to_string());
    }
    if encoding != "base64" {
        return Err(format!("README 编码不受支持（{encoding}），无法解码"));
    }
    let text = decode_content(content, encoding)?;
    let text: String = text.chars().take(README_LIMIT).collect();
    Ok(Readme {
        repo: repo.to_string(),
        name,
        text,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_readme_base64_with_line_breaks() {
        let value = serde_json::json!({
            "name": "README.md",
            "encoding": "base64",
            // "hello readme" 每 8 字符插入换行，覆盖 GitHub 的 60 字符换行格式。
            "content": "aGVsbG8g\ncmVhZG1l\n"
        });
        let readme = parse_readme(value, "sveltejs/svelte").unwrap();
        assert_eq!(readme.repo, "sveltejs/svelte");
        assert_eq!(readme.name, "README.md");
        assert_eq!(readme.text, "hello readme");
    }

    #[test]
    fn rejects_non_base64_and_empty_readme() {
        let plain = serde_json::json!({
            "name": "README.md",
            "encoding": "none",
            "content": "plain text"
        });
        assert!(parse_readme(plain, "a/b").unwrap_err().contains("编码"));

        let empty = serde_json::json!({
            "name": "README.md",
            "encoding": "base64",
            "content": ""
        });
        let error = parse_readme(empty, "a/b").unwrap_err();
        assert!(error.contains("内容为空"), "{error}");
    }

    #[test]
    fn readme_text_is_truncated_to_limit() {
        use base64::Engine as _;
        let long = "字".repeat(README_LIMIT + 20);
        let content = base64::engine::general_purpose::STANDARD.encode(long.as_bytes());
        let value = serde_json::json!({
            "name": "README.md",
            "encoding": "base64",
            "content": content
        });
        let readme = parse_readme(value, "a/b").unwrap();
        assert_eq!(readme.text.chars().count(), README_LIMIT);
    }

    #[test]
    fn parses_repos_and_commits() {
        let repos: Vec<RepoSummary> = serde_json::from_str(
            r#"[{"full_name":"Gaubee/gaubee.com","name":"gaubee.com","description":"blog","language":"TypeScript","stargazers_count":3,"pushed_at":"2026-12-01T00:00:00Z","default_branch":"main"}]"#,
        )
        .unwrap();
        assert_eq!(repos[0].full_name, "Gaubee/gaubee.com");
        assert_eq!(repos[0].stargazers_count, 3);
        assert!(!repos[0].private);

        let commits: Vec<CommitSummary> = serde_json::from_str(
            r#"[{"sha":"abcdef1234567","commit":{"message":"fix: thing\n\nbody","author":{"name":"Gaubee","date":"2026-12-01T00:00:00Z"}}}]"#,
        )
        .unwrap();
        assert_eq!(short_sha(&commits[0].sha), "abcdef1");
        assert_eq!(first_line(&commits[0].commit.message), "fix: thing");
        assert_eq!(commits[0].commit.author.as_ref().unwrap().name, "Gaubee");
    }

    #[test]
    fn parses_issues_and_flags_pull_requests() {
        let items: Vec<IssueItem> = serde_json::from_str(
            r#"[
              {"number":12,"title":"修复 bug","state":"open","user":{"login":"Gaubee"},"comments":2,"labels":[{"name":"bug"}],"html_url":"https://github.com/x/y/issues/12"},
              {"number":13,"title":"新功能","state":"open","pull_request":{"url":"..."},"html_url":"https://github.com/x/y/pull/13"}
            ]"#,
        )
        .unwrap();
        assert!(!items[0].is_pull_request());
        assert_eq!(items[0].labels[0].name, "bug");
        assert!(items[1].is_pull_request());
    }

    #[test]
    fn short_sha_is_char_safe() {
        assert_eq!(short_sha("abc"), "abc");
        assert_eq!(short_sha("提交abcdef"), "提交abcde");
    }

    #[test]
    fn parses_contents_and_decodes_base64() {
        let dir: Vec<ContentEntry> = serde_json::from_str(
            r#"[{"name":"src","path":"src","type":"dir"},{"name":"README.md","path":"README.md","type":"file","size":12}]"#,
        )
        .unwrap();
        assert!(dir[0].is_dir());
        assert_eq!(dir[1].size, 12);

        let file: ContentEntry = serde_json::from_str(
            r#"{"name":"README.md","path":"README.md","type":"file","size":12}"#,
        )
        .unwrap();
        assert!(!file.is_dir());

        assert_eq!(decode_content("aGVsbG8=", "base64").unwrap(), "hello");
        assert_eq!(decode_content("aGVs\nbG8=", "base64").unwrap(), "hello");
        assert_eq!(decode_content("plain", "none").unwrap(), "plain");
    }

    #[test]
    fn sorts_directories_first_and_names_case_insensitively() {
        let entries: Vec<ContentEntry> = serde_json::from_str(
            r#"[
              {"name":"zebra","path":"zebra","type":"file"},
              {"name":"Beta","path":"Beta","type":"dir"},
              {"name":"alpha","path":"alpha","type":"dir"},
              {"name":"Apple.md","path":"Apple.md","type":"file"}
            ]"#,
        )
        .unwrap();
        let names: Vec<String> = sorted_entries(entries)
            .into_iter()
            .map(|entry| entry.name)
            .collect();
        assert_eq!(names, ["alpha", "Beta", "Apple.md", "zebra"]);
    }

    #[test]
    fn parent_path_walks_back_to_the_root() {
        assert_eq!(parent_path(""), "");
        assert_eq!(parent_path("README.md"), "");
        assert_eq!(parent_path("/src"), "");
        assert_eq!(parent_path("src"), "");
        assert_eq!(parent_path("src/main.ts"), "src");
        assert_eq!(parent_path("src/lib/mod.ts"), "src/lib");
        assert_eq!(parent_path("src/lib/mod.ts/"), "src/lib");
    }

    #[test]
    fn language_label_replaces_the_question_mark() {
        assert_eq!(language_label(Some("Rust")), "Rust");
        assert_eq!(language_label(Some("")), "未标注");
        assert_eq!(language_label(Some("   ")), "未标注");
        assert_eq!(language_label(None), "未标注");
    }

    #[test]
    fn description_text_strips_markdown_links() {
        // v0.1.24 线上真实描述：直接写了 Markdown 链接。
        assert_eq!(
            description_text(Some(
                "Dream for [OpenSpec](https://github.com/Fission-AI/OpenSpec)"
            )),
            "Dream for OpenSpec"
        );
        // 纯文本原样保留。
        assert_eq!(description_text(Some("博客")), "博客");
        // 空值与空串归一。
        assert_eq!(description_text(None), "");
        assert_eq!(description_text(Some("   ")), "");
        // 引用式链接与相对链接。
        assert_eq!(description_text(Some("see [docs][ref]")), "see docs");
        assert_eq!(description_text(Some("[站点](/x)")), "站点");
        // 多个链接与夹在中间的普通文本。
        assert_eq!(
            description_text(Some("[a](http://a) 与 [b](http://b)")),
            "a 与 b"
        );
        // 不成对的方括号不当链接，原样保留。
        assert_eq!(description_text(Some("array[0] 索引")), "array[0] 索引");
        assert_eq!(description_text(Some("未闭合 [括号")), "未闭合 [括号");
    }

    #[test]
    fn sorts_files_and_dirs_from_any_api_order() {
        // API 原始顺序里目录 `.vscode`/`.github` 夹在文件中间（v0.1.24 截图）。
        let entries: Vec<ContentEntry> = serde_json::from_str(
            r#"[
              {"name":".gitignore","path":".gitignore","type":"file"},
              {"name":".github","path":".github","type":"dir"},
              {"name":"README.md","path":"README.md","type":"file"},
              {"name":".vscode","path":".vscode","type":"dir"},
              {"name":"Cargo.toml","path":"Cargo.toml","type":"file"},
              {"name":"src","path":"src","type":"dir"}
            ]"#,
        )
        .unwrap();
        let names: Vec<String> = sorted_entries(entries)
            .into_iter()
            .map(|entry| entry.name)
            .collect();
        assert_eq!(
            names,
            [
                ".github",
                ".vscode",
                "src",
                ".gitignore",
                "Cargo.toml",
                "README.md"
            ]
        );
    }

    #[test]
    fn parses_file_text_and_blob_sha() {
        let value = serde_json::json!({
            "name": "README.md",
            "path": "README.md",
            "sha": "oldsha",
            "encoding": "base64",
            "content": "aGVsbG8gcmVhZG1l"
        });
        let (text, sha) = parse_file_with_sha(&value).unwrap();
        assert_eq!(text, "hello readme");
        assert_eq!(sha, "oldsha");

        let missing = serde_json::json!({
            "encoding": "base64",
            "content": "aGVsbG8="
        });
        assert!(parse_file_with_sha(&missing).unwrap_err().contains("sha"));
    }

    #[test]
    fn parses_commit_result_and_requires_commit_sha() {
        let value = serde_json::json!({
            "content": {"sha": "newsha"},
            "commit": {
                "sha": "1234567abcdef",
                "html_url": "https://github.com/Gaubee/gaubee.com/commit/1234567abcdef"
            }
        });
        let result = parse_commit_result(&value).unwrap();
        assert_eq!(result.content_sha, "newsha");
        assert_eq!(result.commit_sha, "1234567abcdef");
        assert_eq!(
            result.html_url,
            "https://github.com/Gaubee/gaubee.com/commit/1234567abcdef"
        );

        let missing = serde_json::json!({"content": {"sha": "newsha"}});
        assert!(
            parse_commit_result(&missing)
                .unwrap_err()
                .contains("commit sha")
        );
    }

    #[test]
    fn commit_body_base64_encodes_and_omits_empty_sha() {
        use base64::Engine as _;
        let body = commit_body("hello 世界", "更新 README.md", "oldsha");
        assert_eq!(body["message"], "更新 README.md");
        assert_eq!(body["sha"], "oldsha");
        let encoded = body["content"].as_str().unwrap();
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .unwrap();
        assert_eq!(String::from_utf8(decoded).unwrap(), "hello 世界");

        let new_file = commit_body("hi", "新建文件", "");
        assert!(new_file.get("sha").is_none());
    }

    #[test]
    fn encodes_paths_minimally_but_keeps_slashes() {
        assert_eq!(encode_content_path("README.md"), "README.md");
        assert_eq!(encode_content_path("src/my file.md"), "src/my%20file.md");
        assert_eq!(encode_content_path("docs/a#b?.md"), "docs/a%23b%3F.md");
        assert_eq!(
            encode_content_path("文档/说明.md"),
            "%E6%96%87%E6%A1%A3/%E8%AF%B4%E6%98%8E.md"
        );
    }

    fn repo(full_name: &str, private: bool, fork: bool, archived: bool) -> RepoSummary {
        RepoSummary {
            full_name: full_name.into(),
            name: full_name.rsplit('/').next().unwrap_or(full_name).into(),
            description: Some("desc".into()),
            private,
            language: Some("Rust".into()),
            stargazers_count: 1,
            pushed_at: "2026-12-01T00:00:00Z".into(),
            default_branch: "main".into(),
            fork,
            archived,
        }
    }

    #[test]
    fn temp_repos_are_recognized_by_name() {
        assert!(is_temp_repo(
            "Gaubee/keei-test-superagent-e2e-20261126-205544"
        ));
        assert!(!is_temp_repo("Gaubee/gaubee-x"));
        assert!(!is_temp_repo("Gaubee/not-a-temp-repo"));
    }

    #[test]
    fn filters_repos_and_counts_types() {
        let repos = vec![
            repo("Gaubee/gaubee.com", false, false, false),
            repo("Gaubee/private", true, false, false),
            repo("Gaubee/fork", false, true, false),
            repo("Gaubee/old", false, false, true),
            repo("Gaubee/keei-test-superagent-e2e-1", false, false, false),
        ];
        let counts = repo_counts(&repos);
        assert_eq!(
            counts,
            RepoCounts {
                all: 5,
                private: 1,
                fork: 1,
                archived: 1,
                temp: 1
            }
        );
        assert_eq!(
            filter_repos(&repos, "", RepoFilter::All).len(),
            5,
            "全部包含临时仓库，视图再单独折叠"
        );
        assert_eq!(
            filter_repos(&repos, "private", RepoFilter::All)
                .iter()
                .map(|item| item.full_name.as_str())
                .collect::<Vec<_>>(),
            vec!["Gaubee/private"]
        );
        assert_eq!(
            filter_repos(&repos, "", RepoFilter::Private).len(),
            1,
            "私有筛选只看 private 标记"
        );
        assert_eq!(filter_repos(&repos, "", RepoFilter::Fork).len(), 1);
        assert_eq!(filter_repos(&repos, "", RepoFilter::Archived).len(), 1);
    }
}
