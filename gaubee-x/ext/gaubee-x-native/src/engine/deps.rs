//! 公开仓依赖投影 `/tools/data/deps.json` 与依赖变更快照。

use std::sync::Arc;

use serde::Deserialize;

use crate::platform::{HttpClient, Result};

pub const DEPS_URL: &str = "https://gaubee.com/tools/data/deps.json";
pub const DEPS_CHANGES_URL: &str = "https://gaubee.com/tools/data/deps-changes.json";

pub fn deps_url() -> String {
    crate::env_store::get_or("GAUBEE_X_DEPS_URL", DEPS_URL)
}

pub fn deps_changes_url() -> String {
    crate::env_store::get_or("GAUBEE_X_DEPS_CHANGES_URL", DEPS_CHANGES_URL)
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct Dep {
    pub name: String,
    #[serde(default)]
    pub v: String,
    #[serde(default)]
    pub sec: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct DepRepo {
    pub repo: String,
    #[serde(default)]
    pub deps: Vec<Dep>,
}

#[derive(Deserialize)]
struct DepsFile {
    repos: Vec<DepRepo>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct DepChange {
    pub name: String,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub to: Option<String>,
    /// added / removed / bumped
    pub kind: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct DepRepoChanges {
    pub repo: String,
    #[serde(default)]
    pub changes: Vec<DepChange>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct DepsChanges {
    pub from: String,
    pub to: String,
    #[serde(default)]
    pub count: usize,
    #[serde(default)]
    pub repos: Vec<DepRepoChanges>,
}

pub async fn load(http: Arc<dyn HttpClient>) -> Result<Vec<DepRepo>> {
    let value = http.get_json(&deps_url()).await?;
    let parsed: DepsFile =
        serde_json::from_value(value).map_err(|e| format!("依赖数据格式异常：{e}"))?;
    Ok(parsed.repos)
}

pub async fn load_changes(http: Arc<dyn HttpClient>) -> Result<DepsChanges> {
    let value = http.get_json(&deps_changes_url()).await?;
    serde_json::from_value(value).map_err(|e| format!("依赖变更数据格式异常：{e}"))
}

/// 依赖溯源：某个包被哪些公开仓使用（包名包含匹配）。
pub fn find_dep(repos: &[DepRepo], pkg: &str) -> Vec<DepRepo> {
    let q = pkg.trim().to_lowercase();
    if q.is_empty() {
        return Vec::new();
    }
    repos
        .iter()
        .filter_map(|repo| {
            let deps: Vec<Dep> = repo
                .deps
                .iter()
                .filter(|d| d.name.to_lowercase().contains(&q))
                .cloned()
                .collect();
            (!deps.is_empty()).then_some(DepRepo {
                repo: repo.repo.clone(),
                deps,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dep_repo(repo: &str, deps: &[(&str, &str)]) -> DepRepo {
        DepRepo {
            repo: repo.into(),
            deps: deps
                .iter()
                .map(|(name, v)| Dep {
                    name: (*name).into(),
                    v: (*v).into(),
                    sec: String::new(),
                })
                .collect(),
        }
    }

    #[test]
    fn finds_every_repo_using_a_package() {
        let repos = vec![
            dep_repo("a/one", &[("svelte", "5.0.0"), ("vite", "7.0.0")]),
            dep_repo("b/two", &[("react", "19.0.0")]),
            dep_repo("c/three", &[]),
        ];
        let hits = find_dep(&repos, "SVELTE");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].repo, "a/one");
        assert_eq!(hits[0].deps.len(), 1);
        assert!(find_dep(&repos, "  ").is_empty());
    }

    #[test]
    fn matches_scope_substrings() {
        let repos = vec![dep_repo("a/one", &[("@codemirror/view", "6.0.0")])];
        assert_eq!(find_dep(&repos, "codemirror").len(), 1);
    }
}
