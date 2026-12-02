//! 星标数据：拉取站点公开投影 `/tools/data/stars.json`。
//!
//! 收藏是公开数据，不需要登录；解析结果在内存里保存一次，
//! 之后按关键词做本地过滤（与站点上的迷你应用同一套语义）。

use std::sync::Arc;

use serde::Deserialize;

use crate::platform::{HttpClient, Result};

pub const STARS_URL: &str = "https://gaubee.com/tools/data/stars.json";

/// 数据地址。测试或本地调试可用 `GAUBEE_X_STARS_URL` 指向别处，
/// 默认仍是站点的公开投影。
pub fn stars_url() -> String {
    std::env::var("GAUBEE_X_STARS_URL").unwrap_or_else(|_| STARS_URL.to_string())
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct StarRepo {
    pub name: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub desc: String,
    #[serde(default)]
    pub lang: String,
    #[serde(default)]
    pub stars: u64,
    #[serde(default)]
    pub archived: bool,
    #[serde(default)]
    pub order: u64,
}

#[derive(Deserialize)]
struct StarsFile {
    repos: Vec<StarRepo>,
}

pub async fn load(http: Arc<dyn HttpClient>) -> Result<Vec<StarRepo>> {
    let value = http.get_json(&stars_url()).await?;
    let parsed: StarsFile =
        serde_json::from_value(value).map_err(|e| format!("星标数据格式异常：{e}"))?;
    Ok(parsed.repos)
}

/// 本地多关键词过滤：每个词都要命中 name/desc/lang 之一。
pub fn search<'a>(repos: &'a [StarRepo], query: &str, lang: Option<&str>) -> Vec<&'a StarRepo> {
    let terms: Vec<String> = query
        .split_whitespace()
        .map(|t| t.to_lowercase())
        .filter(|t| !t.is_empty())
        .collect();
    let lang = lang.map(|l| l.to_lowercase());

    repos
        .iter()
        .filter(|repo| {
            if let Some(lang) = &lang {
                if repo.lang.to_lowercase() != *lang {
                    return false;
                }
            }
            if terms.is_empty() {
                return true;
            }
            let haystack = format!(
                "{}\n{}\n{}",
                repo.name.to_lowercase(),
                repo.desc.to_lowercase(),
                repo.lang.to_lowercase()
            );
            terms.iter().all(|term| haystack.contains(term))
        })
        .collect()
}

/// 数据里出现过的语言（按仓库数降序）。
pub fn languages(repos: &[StarRepo]) -> Vec<(String, usize)> {
    let mut counts: std::collections::HashMap<&str, usize> = std::collections::HashMap::new();
    for repo in repos {
        if !repo.lang.is_empty() {
            *counts.entry(repo.lang.as_str()).or_insert(0) += 1;
        }
    }
    let mut out: Vec<(String, usize)> = counts
        .into_iter()
        .map(|(lang, count)| (lang.to_string(), count))
        .collect();
    out.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo(name: &str, desc: &str, lang: &str) -> StarRepo {
        StarRepo {
            name: name.into(),
            url: String::new(),
            desc: desc.into(),
            lang: lang.into(),
            stars: 0,
            archived: false,
            order: 0,
        }
    }

    #[test]
    fn all_terms_must_match() {
        let data = vec![
            repo("sveltejs/svelte", "cybernetically enhanced web apps", "TypeScript"),
            repo("tokio-rs/tokio", "async runtime", "Rust"),
        ];
        assert_eq!(search(&data, "svelte", None).len(), 1);
        assert_eq!(search(&data, "runtime tokio", None).len(), 1);
        assert_eq!(search(&data, "svelte runtime", None).len(), 0);
    }

    #[test]
    fn language_filter_is_exact() {
        let data = vec![repo("a/one", "x", "Rust"), repo("b/two", "x", "TypeScript")];
        let hits = search(&data, "", Some("Rust"));
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].name, "a/one");
    }

    #[test]
    fn languages_sorted_by_count() {
        let data = vec![
            repo("a/1", "", "Rust"),
            repo("a/2", "", "Rust"),
            repo("a/3", "", "TypeScript"),
        ];
        let langs = languages(&data);
        assert_eq!(langs[0], ("Rust".to_string(), 2));
    }
}
