//! X 动态投影 `/tools/data/x.json`：收藏账号的公开动态（id/作者/时间/正文/译文/引用）。
//!
//! 只做本地检索与统计，不发任何 X API 请求。

use std::collections::HashMap;
use std::sync::Arc;

use serde::Deserialize;

use crate::platform::{HttpClient, Result};

pub const X_URL: &str = "https://gaubee.com/tools/data/x.json";

pub fn x_url() -> String {
    crate::env_store::get_or("GAUBEE_X_X_URL", X_URL)
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct Quote {
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub zh: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct XItem {
    pub id: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub at: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub zh: String,
    #[serde(default)]
    pub quote: Option<Quote>,
}

#[derive(Deserialize)]
struct XFile {
    items: Vec<XItem>,
}

pub async fn load(http: Arc<dyn HttpClient>) -> Result<Vec<XItem>> {
    let value = http.get_json(&x_url()).await?;
    let parsed: XFile =
        serde_json::from_value(value).map_err(|e| format!("X 动态数据格式异常：{e}"))?;
    Ok(parsed.items)
}

/// 多关键词 AND，命中正文、译文、作者与引用原帖。
pub fn search(items: &[XItem], query: &str) -> Vec<XItem> {
    let terms: Vec<String> = query
        .split(|c: char| c.is_whitespace() || matches!(c, ',' | '，' | '、'))
        .map(|t| t.to_lowercase())
        .filter(|t| !t.is_empty())
        .collect();
    if terms.is_empty() {
        return items.to_vec();
    }
    items
        .iter()
        .filter(|it| {
            let quote_author = it.quote.as_ref().map(|q| q.author.as_str()).unwrap_or("");
            let quote_text = it.quote.as_ref().map(|q| q.text.as_str()).unwrap_or("");
            let quote_zh = it.quote.as_ref().map(|q| q.zh.as_str()).unwrap_or("");
            let hay = format!(
                "{}\n{}\n{}\n{}\n{}\n{}",
                it.text.to_lowercase(),
                it.zh.to_lowercase(),
                it.author.to_lowercase(),
                quote_author.to_lowercase(),
                quote_text.to_lowercase(),
                quote_zh.to_lowercase()
            );
            terms.iter().all(|term| hay.contains(term))
        })
        .cloned()
        .collect()
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct AuthorCount {
    pub author: String,
    pub count: usize,
    pub latest: String,
}

/// 按出现次数排列的作者（次数降序，同次数按最近日期降序）。
pub fn top_authors(items: &[XItem], limit: usize) -> Vec<AuthorCount> {
    let mut by: HashMap<&str, (usize, &str)> = HashMap::new();
    for it in items {
        if it.author.is_empty() {
            continue;
        }
        let entry = by.entry(it.author.as_str()).or_insert((0, ""));
        entry.0 += 1;
        if it.at.as_str() > entry.1 {
            entry.1 = &it.at;
        }
    }
    let mut out: Vec<AuthorCount> = by
        .into_iter()
        .map(|(author, (count, latest))| AuthorCount {
            author: author.to_string(),
            count,
            latest: latest.to_string(),
        })
        .collect();
    out.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| b.latest.cmp(&a.latest)));
    out.truncate(limit);
    out
}

/// 某位作者的动态（时间倒序）。
pub fn by_author(items: &[XItem], author: &str, limit: usize) -> Vec<XItem> {
    let mut out: Vec<XItem> = items
        .iter()
        .filter(|it| it.author == author)
        .cloned()
        .collect();
    out.sort_by(|a, b| b.at.cmp(&a.at));
    out.truncate(limit);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(author: &str, at: &str, text: &str) -> XItem {
        XItem {
            id: format!("{author}-{at}-{text}"),
            author: author.into(),
            kind: "liked".into(),
            at: at.into(),
            text: text.into(),
            ..XItem::default()
        }
    }

    #[test]
    fn searches_text_zh_and_quote() {
        let mut quoted = item("bob", "2026-01-02", "有人试过吗");
        quoted.zh = "有人试过吗".into();
        quoted.quote = Some(Quote {
            author: "alice".into(),
            text: "svelte 5 runes".into(),
            url: String::new(),
            zh: "svelte 5 符文".into(),
        });
        let items = vec![item("alice", "2026-01-01", "hello world"), quoted];

        assert_eq!(search(&items, "svelte runes").len(), 1);
        assert_eq!(search(&items, "符文").len(), 1);
        // 「alice」既是第一条的作者，也是引用帖的作者。
        assert_eq!(search(&items, "alice").len(), 2);
        assert_eq!(search(&items, "").len(), 2);
    }

    #[test]
    fn top_authors_sorted_by_count_then_latest() {
        let items = vec![
            item("a", "2026-01-01", "1"),
            item("a", "2026-01-03", "2"),
            item("b", "2026-01-05", "3"),
        ];
        let top = top_authors(&items, 10);
        assert_eq!(top[0].author, "a");
        assert_eq!(top[0].count, 2);
        assert_eq!(top[0].latest, "2026-01-03");
        assert_eq!(top[1].author, "b");
    }

    #[test]
    fn by_author_is_newest_first() {
        let items = vec![
            item("a", "2026-01-01", "old"),
            item("a", "2026-01-09", "new"),
        ];
        let posts = by_author(&items, "a", 10);
        assert_eq!(posts[0].text, "new");
    }
}
