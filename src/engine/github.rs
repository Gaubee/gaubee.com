//! GitHub API 只读：仓库列表与最近提交（需要登录 token）。

use std::sync::Arc;

use serde::Deserialize;

use crate::platform::{HttpClient, Result};

pub const API_BASE: &str = "https://api.github.com";

/// API 根地址。测试用 `GAUBEE_X_GITHUB_API` 指向本地夹具。
pub fn api_base() -> String {
    std::env::var("GAUBEE_X_GITHUB_API").unwrap_or_else(|_| API_BASE.to_string())
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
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

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
pub struct CommitPerson {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub date: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
pub struct CommitInfo {
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub author: Option<CommitPerson>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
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

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
pub struct IssueUser {
    #[serde(default)]
    pub login: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
pub struct IssueLabel {
    #[serde(default)]
    pub name: String,
}

/// Issues API 的条目；PR 也会出现在同一个列表里（带 `pull_request` 字段）。
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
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
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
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
        serde_json::from_value(value).map_err(|e| format!("GitHub 目录格式异常：{e}"))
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

#[cfg(test)]
mod tests {
    use super::*;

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
        assert_eq!(
            commits[0].commit.author.as_ref().unwrap().name,
            "Gaubee"
        );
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
        assert_eq!(
            decode_content("aGVs\nbG8=", "base64").unwrap(),
            "hello"
        );
        assert_eq!(decode_content("plain", "none").unwrap(), "plain");
    }
}
