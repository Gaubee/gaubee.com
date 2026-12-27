//! 星标数据：拉取站点公开投影 `/tools/data/stars.json`。
//!
//! 收藏是公开数据，不需要登录；解析结果在内存里保存一次，
//! 之后的所有查询（搜索、序号反查、保鲜、时间线、主题漂移）都在本地做，
//! 与站点上的迷你应用同一套语义。

use std::collections::HashMap;
use std::sync::Arc;

use serde::Deserialize;

use crate::engine::taxonomy::TaxonomySection;
use crate::platform::{HttpClient, Result};

pub const STARS_URL: &str = "https://gaubee.com/tools/data/stars.json";

/// 数据地址。测试或本地调试可用 `GAUBEE_X_STARS_URL` 指向别处，
/// 默认仍是站点的公开投影。
pub fn stars_url() -> String {
    crate::env_store::get_or("GAUBEE_X_STARS_URL", STARS_URL)
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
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
    /// 收藏顺序（1 = 最早）。
    #[serde(default)]
    pub order: u64,
    /// 收藏日期（YYYY-MM-DD）。
    #[serde(default)]
    pub at: String,
    /// 最近推送日期（YYYY-MM-DD）。
    #[serde(default, rename = "pushedAt")]
    pub pushed_at: String,
    #[serde(default)]
    pub topics: Vec<String>,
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

/// 本地多关键词过滤：每个词都要命中 name/desc/lang/topics 之一。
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
                "{}\n{}\n{}\n{}",
                repo.name.to_lowercase(),
                repo.desc.to_lowercase(),
                repo.lang.to_lowercase(),
                repo.topics.join(" ").to_lowercase()
            );
            terms.iter().all(|term| haystack.contains(term))
        })
        .collect()
}

/// 数据里出现过的语言（按仓库数降序）。
pub fn languages(repos: &[StarRepo]) -> Vec<(String, usize)> {
    let mut counts: HashMap<&str, usize> = HashMap::new();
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

/// 收藏序号 / 仓库名反查的结果。
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct StarAtResult {
    pub by_order: bool,
    pub order: Option<u64>,
    pub repo: Option<StarRepo>,
    pub hits: Vec<StarRepo>,
}

/// 输入纯数字时按收藏序号反查，否则按仓库名包含匹配（星数降序，前 20）。
pub fn star_at(repos: &[StarRepo], query: &str) -> StarAtResult {
    let q = query.trim();
    if q.is_empty() {
        return StarAtResult::default();
    }
    let digits = q.strip_prefix('#').unwrap_or(q);
    if !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit()) {
        let order = digits.parse::<u64>().unwrap_or(0);
        let repo = repos.iter().find(|r| r.order == order).cloned();
        return StarAtResult {
            by_order: true,
            order: Some(order),
            hits: repo.iter().cloned().collect(),
            repo,
        };
    }
    let needle = q.to_lowercase();
    let mut hits: Vec<StarRepo> = repos
        .iter()
        .filter(|r| r.name.to_lowercase().contains(&needle))
        .cloned()
        .collect();
    hits.sort_by(|a, b| b.stars.cmp(&a.stars));
    hits.truncate(20);
    StarAtResult {
        by_order: false,
        hits,
        ..StarAtResult::default()
    }
}

/// 已归档 / 多年未推送的收藏。
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct StaleReport {
    pub archived: Vec<StarRepo>,
    pub stale: Vec<StarRepo>,
}

/// 保鲜检查：archived，以及非归档但超过 `years` 年没推送的仓库。
pub fn stale_repos(repos: &[StarRepo], years: u64) -> StaleReport {
    let cutoff = years_ago(&today_ymd(), years);
    let mut archived: Vec<StarRepo> = repos.iter().filter(|r| r.archived).cloned().collect();
    archived.sort_by(|a, b| a.name.cmp(&b.name));
    let mut stale: Vec<StarRepo> = repos
        .iter()
        .filter(|r| !r.archived && !r.pushed_at.is_empty() && r.pushed_at < cutoff)
        .cloned()
        .collect();
    stale.sort_by(|a, b| a.pushed_at.cmp(&b.pushed_at));
    StaleReport { archived, stale }
}

/// 时间线的一天：当天新增与期末累计。
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct TimelinePoint {
    pub date: String,
    pub added: usize,
    pub total: usize,
}

/// 按收藏日聚合最近 `since_days` 天的新增与累计。
pub fn timeline(repos: &[StarRepo], since_days: u64) -> Vec<TimelinePoint> {
    let mut by_day: HashMap<&str, usize> = HashMap::new();
    for repo in repos {
        if !repo.at.is_empty() {
            *by_day.entry(repo.at.as_str()).or_default() += 1;
        }
    }
    let mut dates: Vec<&str> = by_day.keys().copied().collect();
    dates.sort_unstable();

    let mut total = 0usize;
    let cutoff = days_ago(&today_ymd(), since_days);
    let mut out = Vec::new();
    for date in dates {
        let added = by_day[date];
        total += added;
        if date >= cutoff.as_str() {
            out.push(TimelinePoint {
                date: date.to_string(),
                added,
                total,
            });
        }
    }
    out
}

/// 主题漂移：最近 `days` 天 vs 前一个 `days` 天。
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct TopicDrift {
    pub days: u64,
    pub recent: usize,
    pub prior: usize,
    /// (topic, 近期, 前期, 差值)，已按差值排序。
    pub topics: Vec<(String, usize, usize, i64)>,
    /// (语言, 近期, 前期)，按近期数量排序。
    pub languages: Vec<(String, usize, usize)>,
}

pub fn topic_drift(repos: &[StarRepo], days: u64) -> TopicDrift {
    let today = today_ymd();
    let cut = days_ago(&today, days);
    let cut2 = days_ago(&today, days * 2);

    let mut recent: Vec<&StarRepo> = Vec::new();
    let mut prior: Vec<&StarRepo> = Vec::new();
    for repo in repos {
        if repo.at.is_empty() {
            continue;
        }
        if repo.at >= cut {
            recent.push(repo);
        } else if repo.at >= cut2 {
            prior.push(repo);
        }
    }

    fn count<'a>(
        list: &[&'a StarRepo],
        keys: impl Fn(&'a StarRepo) -> Vec<String>,
    ) -> HashMap<String, usize> {
        let mut map = HashMap::new();
        for repo in list {
            for key in keys(repo) {
                *map.entry(key).or_default() += 1;
            }
        }
        map
    }

    let tc = count(&recent, |r| {
        r.topics.iter().map(|t| t.to_lowercase()).collect()
    });
    let tp = count(&prior, |r| {
        r.topics.iter().map(|t| t.to_lowercase()).collect()
    });
    let mut topics: Vec<(String, usize, usize, i64)> = tc
        .keys()
        .chain(tp.keys())
        .cloned()
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .map(|topic| {
            let recent = tc.get(&topic).copied().unwrap_or(0);
            let prior = tp.get(&topic).copied().unwrap_or(0);
            (topic, recent, prior, recent as i64 - prior as i64)
        })
        .filter(|(_, recent, _, _)| *recent >= 2)
        .collect();
    topics.sort_by(|a, b| b.3.cmp(&a.3).then_with(|| b.1.cmp(&a.1)));
    topics.truncate(20);

    let lc = count(&recent, |r| {
        if r.lang.is_empty() {
            Vec::new()
        } else {
            vec![r.lang.clone()]
        }
    });
    let lp = count(&prior, |r| {
        if r.lang.is_empty() {
            Vec::new()
        } else {
            vec![r.lang.clone()]
        }
    });
    let mut languages: Vec<(String, usize, usize)> = lc
        .keys()
        .chain(lp.keys())
        .cloned()
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .map(|lang| {
            (
                lang.clone(),
                lc.get(&lang).copied().unwrap_or(0),
                lp.get(&lang).copied().unwrap_or(0),
            )
        })
        .filter(|(_, recent, _)| *recent > 0)
        .collect();
    languages.sort_by(|a, b| b.1.cmp(&a.1));
    languages.truncate(8);

    TopicDrift {
        days,
        recent: recent.len(),
        prior: prior.len(),
        topics,
        languages,
    }
}

/// 周流向的一行：一个策展分类在窗口内新增了多少收藏。
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct WeeklyFlowRow {
    pub section: String,
    pub count: usize,
}

/// 最近 `days` 天（含今天）的新增收藏，按策展分类聚合。
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct WeeklyFlow {
    pub total: usize,
    pub rows: Vec<WeeklyFlowRow>,
}

/// 与站点 `weeklyStarFlow` 同语义：仓库按收藏日期窗口过滤，
/// 分类取 taxonomy 里最后一次出现的位置；没有分类的归「未分类」。
pub fn weekly_star_flow(repos: &[StarRepo], sections: &[TaxonomySection], days: u64) -> WeeklyFlow {
    let cutoff = days_ago(&today_ymd(), days);
    let mut repo_section: HashMap<&str, &str> = HashMap::new();
    for section in sections {
        for name in &section.repos {
            repo_section.insert(name.as_str(), section.section.as_str());
        }
    }

    let mut counts: HashMap<&str, usize> = HashMap::new();
    let mut total = 0usize;
    for repo in repos {
        if repo.at.is_empty() || repo.at < cutoff {
            continue;
        }
        total += 1;
        let section = repo_section
            .get(repo.name.as_str())
            .copied()
            .unwrap_or("未分类");
        *counts.entry(section).or_default() += 1;
    }

    let mut rows: Vec<WeeklyFlowRow> = counts
        .into_iter()
        .map(|(section, count)| WeeklyFlowRow {
            section: section.to_string(),
            count,
        })
        .collect();
    rows.sort_by(|a, b| {
        b.count
            .cmp(&a.count)
            .then_with(|| a.section.cmp(&b.section))
    });
    WeeklyFlow { total, rows }
}

// ---------- 日期工具（UTC；不做时区转换） ----------

/// 今天的 UTC 日期（YYYY-MM-DD）。
pub fn today_ymd() -> String {
    #[cfg(not(target_arch = "wasm32"))]
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    #[cfg(target_arch = "wasm32")]
    let secs = (js_sys::Date::now() / 1000.0) as i64;
    format_days(secs.div_euclid(86_400))
}

/// `date` 往前 `days` 天。
pub fn days_ago(date: &str, days: u64) -> String {
    format_days(parse_days(date).unwrap_or(0) - days as i64)
}

/// `date` 往前 `years` 年（2 月 29 日落到 2 月 28 日）。
pub fn years_ago(date: &str, years: u64) -> String {
    let Some((y, m, d)) = parse_ymd(date) else {
        return date.to_string();
    };
    let y = y - years as i64;
    let d = if m == 2 && d == 29 { 28 } else { d };
    format!("{y:04}-{m:02}-{d:02}")
}

fn parse_days(date: &str) -> Option<i64> {
    let (y, m, d) = parse_ymd(date)?;
    Some(days_from_civil(y, m, d))
}

fn parse_ymd(date: &str) -> Option<(i64, u32, u32)> {
    let mut parts = date.split('-');
    let y = parts.next()?.parse().ok()?;
    let m = parts.next()?.parse().ok()?;
    let d = parts.next()?.parse().ok()?;
    Some((y, m, d))
}

fn format_days(days: i64) -> String {
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Howard Hinnant 的 days → civil 算法。
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// civil → days 的逆算法。
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let mp = if m > 2 { m - 3 } else { m + 9 } as u64;
    let doy = (153 * mp + 2) / 5 + d as u64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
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
            at: String::new(),
            pushed_at: String::new(),
            topics: Vec::new(),
        }
    }

    #[test]
    fn all_terms_must_match() {
        let data = vec![
            repo(
                "sveltejs/svelte",
                "cybernetically enhanced web apps",
                "TypeScript",
            ),
            repo("tokio-rs/tokio", "async runtime", "Rust"),
        ];
        assert_eq!(search(&data, "svelte", None).len(), 1);
        assert_eq!(search(&data, "runtime tokio", None).len(), 1);
        assert_eq!(search(&data, "svelte runtime", None).len(), 0);
    }

    #[test]
    fn search_reads_topics() {
        let mut data = vec![repo("a/one", "x", "Rust")];
        data[0].topics = vec!["wasm".into(), "editor".into()];
        assert_eq!(search(&data, "wasm", None).len(), 1);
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

    #[test]
    fn star_at_by_order_and_name() {
        let mut one = repo("sveltejs/svelte", "", "TypeScript");
        one.order = 42;
        one.stars = 100;
        let mut two = repo("sveltejs/kit", "", "TypeScript");
        two.order = 7;
        two.stars = 50;
        let data = vec![one, two];

        let by_order = star_at(&data, "#42");
        assert!(by_order.by_order);
        assert_eq!(by_order.repo.as_ref().unwrap().name, "sveltejs/svelte");

        let missing = star_at(&data, "999");
        assert!(missing.by_order);
        assert!(missing.repo.is_none());

        let by_name = star_at(&data, "SVELTE");
        assert!(!by_name.by_order);
        assert_eq!(by_name.hits.len(), 2);
        assert_eq!(by_name.hits[0].name, "sveltejs/svelte");
    }

    #[test]
    fn stale_splits_archived_and_old() {
        let today = today_ymd();
        let mut archived = repo("a/archived", "", "Rust");
        archived.archived = true;
        let mut old = repo("a/old", "", "Go");
        old.pushed_at = years_ago(&today, 6);
        let mut fresh = repo("a/fresh", "", "Rust");
        fresh.pushed_at = days_ago(&today, 10);

        let report = stale_repos(&[archived, old, fresh], 5);
        assert_eq!(report.archived.len(), 1);
        assert_eq!(report.stale.len(), 1);
        assert_eq!(report.stale[0].name, "a/old");
    }

    #[test]
    fn timeline_accumulates_every_day() {
        let today = today_ymd();
        let mut a = repo("a/1", "", "Rust");
        a.at = days_ago(&today, 2);
        let mut b = repo("a/2", "", "Rust");
        b.at = days_ago(&today, 1);
        let mut c = repo("a/3", "", "Rust");
        c.at = days_ago(&today, 1);
        let mut old = repo("a/old", "", "Rust");
        old.at = days_ago(&today, 200);

        let points = timeline(&[a, b, c, old], 30);
        assert_eq!(points.len(), 2);
        assert_eq!(points[0].added, 1);
        assert_eq!(points[1].added, 2);
        // 累计包含窗口外的历史。
        assert_eq!(points[1].total, 4);
    }

    #[test]
    fn drift_compares_two_windows() {
        let today = today_ymd();
        let mut old = repo("a/old", "", "Rust");
        old.at = days_ago(&today, 45);
        old.topics = vec!["ai".into()];
        let mut new1 = repo("a/new1", "", "Rust");
        new1.at = days_ago(&today, 3);
        new1.topics = vec!["ai".into(), "wasm".into()];
        let mut new2 = repo("a/new2", "", "TypeScript");
        new2.at = days_ago(&today, 2);
        new2.topics = vec!["ai".into()];

        let drift = topic_drift(&[old, new1, new2], 30);
        assert_eq!(drift.recent, 2);
        assert_eq!(drift.prior, 1);
        assert_eq!(drift.topics[0].0, "ai");
        assert_eq!(drift.topics[0].3, 1);
        assert!(
            drift
                .languages
                .iter()
                .any(|(lang, recent, _)| lang == "Rust" && *recent == 1)
        );
    }

    #[test]
    fn weekly_flow_groups_by_curated_section() {
        let today = today_ymd();
        let mut one = repo("a/one", "", "Rust");
        one.at = days_ago(&today, 1);
        let mut two = repo("b/two", "", "TypeScript");
        two.at = days_ago(&today, 3);
        let sections = vec![
            TaxonomySection {
                section: "AI".into(),
                repos: vec!["a/one".into(), "b/two".into()],
            },
            TaxonomySection {
                section: "Web".into(),
                repos: vec!["b/two".into()],
            },
        ];

        let flow = weekly_star_flow(&[one, two], &sections, 7);
        assert_eq!(flow.total, 2);
        // b/two 在 taxonomy 里最后归 Web；a/one 归 AI。
        assert_eq!(
            flow.rows,
            vec![
                WeeklyFlowRow {
                    section: "AI".into(),
                    count: 1
                },
                WeeklyFlowRow {
                    section: "Web".into(),
                    count: 1
                },
            ]
        );
    }

    #[test]
    fn weekly_flow_marks_unclassified() {
        let today = today_ymd();
        let mut item = repo("a/unclassified", "", "Go");
        item.at = days_ago(&today, 2);

        let flow = weekly_star_flow(&[item], &[], 7);
        assert_eq!(flow.total, 1);
        assert_eq!(flow.rows[0].section, "未分类");
        assert_eq!(flow.rows[0].count, 1);
    }

    #[test]
    fn weekly_flow_skips_repos_older_than_window() {
        let today = today_ymd();
        let mut recent = repo("a/recent", "", "Rust");
        recent.at = days_ago(&today, 7);
        let mut old = repo("a/old", "", "Rust");
        old.at = days_ago(&today, 8);
        let mut missing_date = repo("a/missing", "", "Rust");
        missing_date.at = String::new();

        let flow = weekly_star_flow(&[recent, old, missing_date], &[], 7);
        // 窗口含第 7 天；第 8 天与没有收藏日期的都排除。
        assert_eq!(flow.total, 1);
    }

    #[test]
    fn weekly_flow_empty_data() {
        let flow = weekly_star_flow(&[], &[], 7);
        assert_eq!(flow.total, 0);
        assert!(flow.rows.is_empty());
    }

    #[test]
    fn date_math_round_trips() {
        assert_eq!(days_ago("2026-03-01", 1), "2026-02-28");
        assert_eq!(days_ago("2024-03-01", 1), "2024-02-29");
        assert_eq!(years_ago("2024-02-29", 2), "2022-02-28");
        assert_eq!(format_days(0), "1970-01-01");
    }
}
