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
    fn short_sha_is_char_safe() {
        assert_eq!(short_sha("abc"), "abc");
        assert_eq!(short_sha("提交abcdef"), "提交abcde");
    }
}
