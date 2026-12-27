//! 收藏 × X 动态交叉。
//!
//! 两种信号：
//! - 显式 `github.com/owner/repo` 链接：收藏与未收藏的都算；
//! - 裸写的 `owner/repo`：只有命中已收藏仓库才计入（避免误报）。
//!
//! 引用帖的原帖正文也算正文。

use std::collections::{BTreeSet, HashMap, HashSet};

use crate::engine::stars::StarRepo;
use crate::engine::xposts::XItem;

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct CrossHit {
    pub repo: StarRepo,
    pub count: usize,
    pub latest: String,
    pub authors: Vec<String>,
    pub sample: String,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct CrossCandidate {
    pub repo: String,
    pub count: usize,
    pub latest: String,
    pub authors: Vec<String>,
    pub sample: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct StarXCross {
    pub stars: usize,
    pub posts: usize,
    pub hit_count: usize,
    pub mention_count: usize,
    pub hits: Vec<CrossHit>,
    pub candidates: Vec<CrossCandidate>,
}

const RESERVED_OWNERS: &[&str] = &[
    "about", "apps", "assets", "collections", "contact", "dashboard", "enterprise", "explore",
    "features", "github", "join", "login", "marketplace", "new", "notifications", "orgs", "pricing",
    "readme", "search", "security", "settings", "site", "sponsors", "team", "teams", "topics",
    "trending", "users",
];

fn is_name_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '/')
}

fn is_segment_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-')
}

fn normalize(raw: &str) -> String {
    let lower = raw.to_lowercase();
    let lower = lower.strip_suffix(".git").unwrap_or(&lower);
    lower
        .trim_end_matches(|c: char| {
            matches!(
                c,
                ')' | ']' | '}' | '.' | ',' | '，' | '。' | '；' | ';' | ':' | '：' | '!' | '?' | '！' | '？' | '\''
                    | '"' | '’' | '”' | '）' | '】'
            )
        })
        .to_string()
}

/// `github.com/owner/repo` 显式链接。
fn explicit_names(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(pos) = rest.find("github.com/") {
        rest = &rest[pos + "github.com/".len()..];
        let owner_end = rest.find(|c: char| !is_segment_char(c)).unwrap_or(rest.len());
        let owner = &rest[..owner_end];
        let after_owner = &rest[owner_end..];
        let Some(after_slash) = after_owner.strip_prefix('/') else {
            continue;
        };
        let repo_end = after_slash
            .find(|c: char| !is_segment_char(c))
            .unwrap_or(after_slash.len());
        let repo = &after_slash[..repo_end];
        if !owner.is_empty() && !repo.is_empty() && !RESERVED_OWNERS.contains(&owner.to_lowercase().as_str()) {
            out.push(normalize(&format!("{owner}/{repo}")));
        }
    }
    out
}

/// 裸写的 `owner/repo`（取每个名字字符片段的前两段）。
fn bare_names(text: &str) -> Vec<String> {
    text.split(|c: char| !is_name_char(c) && c != '-')
        .filter(|token| !token.is_empty())
        .filter_map(|token| {
            let mut parts = token.split('/');
            let owner = parts.next()?;
            let repo = parts.next()?;
            if owner.is_empty() || repo.is_empty() {
                return None;
            }
            Some(normalize(&format!("{owner}/{repo}")))
        })
        .collect()
}

fn sample_of(item: &XItem) -> String {
    let base = if item.zh.is_empty() {
        item.text.clone()
    } else {
        item.zh.clone()
    };
    match &item.quote {
        Some(quote) => {
            let quote_text = if quote.zh.is_empty() {
                &quote.text
            } else {
                &quote.zh
            };
            format!("{base} ｜ 引用 @{}：{quote_text}", quote.author)
        }
        None => base,
    }
}

pub fn star_x_cross(repos: &[StarRepo], items: &[XItem], query: &str) -> StarXCross {
    let star_map: HashMap<&str, &StarRepo> =
        repos.iter().map(|r| (r.name.as_str(), r)).collect();
    let known: HashSet<String> = star_map.keys().map(|name| name.to_lowercase()).collect();

    struct Candidate {
        count: usize,
        latest: String,
        authors: BTreeSet<String>,
        sample: String,
    }

    let mut mentions: Vec<(String, &XItem)> = Vec::new();
    let mut candidates: HashMap<String, Candidate> = HashMap::new();

    for item in items {
        let quote_text = item.quote.as_ref().map(|q| q.text.as_str()).unwrap_or("");
        let text = format!("{}\n{quote_text}", item.text);
        if text.trim().is_empty() {
            continue;
        }
        let mut seen: HashSet<String> = HashSet::new();

        for name in explicit_names(&text) {
            if !seen.insert(name.clone()) {
                continue;
            }
            if known.contains(&name) {
                mentions.push((name, item));
            } else {
                let candidate = candidates.entry(name).or_insert_with(|| Candidate {
                    count: 0,
                    latest: String::new(),
                    authors: BTreeSet::new(),
                    sample: sample_of(item),
                });
                candidate.count += 1;
                if item.at > candidate.latest {
                    candidate.latest = item.at.clone();
                }
                if !item.author.is_empty() {
                    candidate.authors.insert(item.author.clone());
                }
            }
        }

        for name in bare_names(&text) {
            if !known.contains(&name) || !seen.insert(name.clone()) {
                continue;
            }
            mentions.push((name, item));
        }
    }

    let mut by_repo: HashMap<String, Vec<&XItem>> = HashMap::new();
    for (name, item) in mentions {
        by_repo.entry(name).or_default().push(item);
    }

    let q = query.trim().to_lowercase();
    let mut hits: Vec<CrossHit> = by_repo
        .into_iter()
        .filter_map(|(name, list)| {
            let repo = star_map.get(name.as_str())?;
            let mut authors = Vec::new();
            let mut unique = HashSet::new();
            for item in &list {
                if unique.insert(item.author.as_str()) {
                    authors.push(item.author.clone());
                }
            }
            let latest = list
                .iter()
                .map(|it| it.at.as_str())
                .max()
                .unwrap_or("")
                .to_string();
            Some(CrossHit {
                repo: (*repo).clone(),
                count: list.len(),
                latest,
                authors,
                sample: sample_of(list[0]),
            })
        })
        .collect();
    if !q.is_empty() {
        hits.retain(|hit| {
            format!(
                "{} {} {} {} {}",
                hit.repo.name.to_lowercase(),
                hit.repo.desc.to_lowercase(),
                hit.repo.topics.join(" ").to_lowercase(),
                hit.authors.join(" ").to_lowercase(),
                hit.sample.to_lowercase()
            )
            .contains(&q)
        });
    }
    hits.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| b.latest.cmp(&a.latest)));
    let hit_count = hits.len();
    let mention_count = hits.iter().map(|hit| hit.count).sum();
    hits.truncate(30);

    let mut candidate_list: Vec<CrossCandidate> = candidates
        .into_iter()
        .map(|(repo, c)| CrossCandidate {
            repo,
            count: c.count,
            latest: c.latest,
            authors: c.authors.into_iter().collect(),
            sample: c.sample,
        })
        .collect();
    if !q.is_empty() {
        candidate_list.retain(|c| {
            format!("{} {} {}", c.repo, c.sample, c.authors.join(" "))
                .to_lowercase()
                .contains(&q)
        });
    }
    candidate_list.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| b.latest.cmp(&a.latest)));
    candidate_list.truncate(20);

    StarXCross {
        stars: repos.len(),
        posts: items.len(),
        hit_count,
        mention_count,
        hits,
        candidates: candidate_list,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::xposts::Quote;

    fn star(name: &str) -> StarRepo {
        StarRepo {
            name: name.into(),
            url: String::new(),
            desc: "desc".into(),
            lang: "Rust".into(),
            stars: 1,
            archived: false,
            order: 0,
            at: String::new(),
            pushed_at: String::new(),
            topics: vec![],
        }
    }

    fn post(author: &str, at: &str, text: &str) -> XItem {
        XItem {
            id: format!("{author}{at}"),
            author: author.into(),
            kind: "liked".into(),
            at: at.into(),
            text: text.into(),
            ..XItem::default()
        }
    }

    #[test]
    fn explicit_links_hit_and_candidate() {
        let repos = vec![star("sveltejs/svelte")];
        let items = vec![
            post("alice", "2026-01-01", "试试 https://github.com/sveltejs/svelte"),
            post("bob", "2026-01-02", "看这个 github.com/fresh/repo 真不错"),
        ];
        let cross = star_x_cross(&repos, &items, "");
        assert_eq!(cross.hit_count, 1);
        assert_eq!(cross.hits[0].repo.name, "sveltejs/svelte");
        assert_eq!(cross.hits[0].authors, vec!["alice"]);
        assert_eq!(cross.candidates.len(), 1);
        assert_eq!(cross.candidates[0].repo, "fresh/repo");
    }

    #[test]
    fn bare_mentions_only_count_when_starred() {
        let repos = vec![star("sveltejs/svelte")];
        let items = vec![
            post("alice", "2026-01-01", "sveltejs/svelte 真快"),
            post("bob", "2026-01-02", "unknown/repo 没收藏"),
        ];
        let cross = star_x_cross(&repos, &items, "");
        assert_eq!(cross.hit_count, 1);
        assert!(cross.candidates.is_empty());
    }

    #[test]
    fn quotes_are_part_of_the_text() {
        let repos = vec![star("tokio-rs/tokio")];
        let mut item = post("alice", "2026-01-01", "有人用过吗");
        item.quote = Some(Quote {
            author: "carol".into(),
            text: "https://github.com/tokio-rs/tokio".into(),
            url: String::new(),
            zh: String::new(),
        });
        let cross = star_x_cross(&repos, &[item], "");
        assert_eq!(cross.mention_count, 1);
        assert!(cross.hits[0].sample.contains("引用 @carol"));
    }

    #[test]
    fn reserved_owners_are_ignored() {
        let repos = vec![star("search/thing")];
        let items = vec![post("a", "2026-01-01", "https://github.com/search/thing")];
        let cross = star_x_cross(&repos, &items, "");
        assert_eq!(cross.hit_count, 0);
        assert!(cross.candidates.is_empty());
    }

    #[test]
    fn query_filters_hits() {
        let repos = vec![star("sveltejs/svelte"), star("tokio-rs/tokio")];
        let items = vec![
            post("alice", "2026-01-01", "sveltejs/svelte"),
            post("bob", "2026-01-02", "tokio-rs/tokio"),
        ];
        let cross = star_x_cross(&repos, &items, "tokio");
        assert_eq!(cross.hit_count, 1);
        assert_eq!(cross.hits[0].repo.name, "tokio-rs/tokio");
    }
}
