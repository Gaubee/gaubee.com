//! 策展分类投影 `/tools/data/taxonomy.json`。
//!
//! 分类由主人维护，仓库名指向 stars 投影；浏览时按分类顺序展示。

use std::sync::Arc;

use serde::Deserialize;

use crate::engine::stars::StarRepo;
use crate::platform::{HttpClient, Result};

pub const TAXONOMY_URL: &str = "https://gaubee.com/tools/data/taxonomy.json";

pub fn taxonomy_url() -> String {
    crate::env_store::get_or("GAUBEE_X_TAXONOMY_URL", TAXONOMY_URL)
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct TaxonomySection {
    pub section: String,
    #[serde(default)]
    pub repos: Vec<String>,
}

#[derive(Deserialize)]
struct TaxonomyFile {
    sections: Vec<TaxonomySection>,
}

pub async fn load(http: Arc<dyn HttpClient>) -> Result<Vec<TaxonomySection>> {
    let value = http.get_json(&taxonomy_url()).await?;
    let parsed: TaxonomyFile =
        serde_json::from_value(value).map_err(|e| format!("分类数据格式异常：{e}"))?;
    Ok(parsed.sections)
}

/// 一个分类下的命中仓库。
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct SectionHit {
    pub section: String,
    pub repos: Vec<StarRepo>,
}

/// 按分类浏览：保留分类顺序与仓库存放顺序，关键词过滤 name/desc/topics。
pub fn browse(
    sections: &[TaxonomySection],
    stars: &[StarRepo],
    query: &str,
    section: Option<&str>,
) -> Vec<SectionHit> {
    let by_name: std::collections::HashMap<&str, &StarRepo> =
        stars.iter().map(|r| (r.name.as_str(), r)).collect();
    let q = query.trim().to_lowercase();
    sections
        .iter()
        .filter(|s| section.is_none_or(|only| s.section == only))
        .filter_map(|s| {
            let repos: Vec<StarRepo> = s
                .repos
                .iter()
                .filter_map(|name| by_name.get(name.as_str()).copied())
                .filter(|r| {
                    if q.is_empty() {
                        return true;
                    }
                    format!(
                        "{} {} {}",
                        r.name.to_lowercase(),
                        r.desc.to_lowercase(),
                        r.topics.join(" ").to_lowercase()
                    )
                    .contains(&q)
                })
                .cloned()
                .collect();
            (!repos.is_empty()).then_some(SectionHit {
                section: s.section.clone(),
                repos,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo(name: &str) -> StarRepo {
        StarRepo {
            name: name.into(),
            url: String::new(),
            desc: String::new(),
            lang: String::new(),
            stars: 0,
            archived: false,
            order: 0,
            at: String::new(),
            pushed_at: String::new(),
            topics: Vec::new(),
        }
    }

    #[test]
    fn keeps_taxonomy_order_and_drops_unknown() {
        let sections = vec![
            TaxonomySection {
                section: "AI".into(),
                repos: vec!["a/one".into(), "missing".into()],
            },
            TaxonomySection {
                section: "Web".into(),
                repos: vec!["b/two".into()],
            },
        ];
        let stars = vec![repo("a/one"), repo("b/two")];
        let hits = browse(&sections, &stars, "", None);
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].section, "AI");
        assert_eq!(hits[0].repos.len(), 1);
    }

    #[test]
    fn filters_by_section_and_query() {
        let sections = vec![
            TaxonomySection {
                section: "AI".into(),
                repos: vec!["a/one".into()],
            },
            TaxonomySection {
                section: "Web".into(),
                repos: vec!["b/two".into()],
            },
        ];
        let stars = vec![repo("a/one"), repo("b/two")];
        assert_eq!(browse(&sections, &stars, "", Some("Web")).len(), 1);
        assert_eq!(browse(&sections, &stars, "one", None)[0].section, "AI");
        assert!(browse(&sections, &stars, "nope", None).is_empty());
    }
}
