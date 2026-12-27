//! 技术采用图谱 `/skill-graph/data.json`。
//!
//! 只读节点与 `uses` 边：技术 → 项目、项目 → 技术。

use std::collections::HashMap;
use std::sync::Arc;

use serde::Deserialize;

use crate::platform::{HttpClient, Result};

pub const GRAPH_URL: &str = "https://gaubee.com/skill-graph/data.json";

pub fn graph_url() -> String {
    crate::env_store::get_or("GAUBEE_X_GRAPH_URL", GRAPH_URL)
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct GraphStats {
    #[serde(default)]
    pub projects: u64,
    #[serde(default)]
    pub techs: u64,
    #[serde(default)]
    pub stars: u64,
    #[serde(default)]
    pub edges: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct GraphNode {
    pub id: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub label: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct EdgeMeta {
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub section: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct GraphEdge {
    pub from: String,
    #[serde(default)]
    pub rel: String,
    pub to: String,
    #[serde(default)]
    pub meta: Option<EdgeMeta>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub struct SkillGraph {
    #[serde(default)]
    pub stats: GraphStats,
    #[serde(default)]
    pub nodes: Vec<GraphNode>,
    #[serde(default)]
    pub edges: Vec<GraphEdge>,
}

pub async fn load(http: Arc<dyn HttpClient>) -> Result<SkillGraph> {
    let value = http.get_json(&graph_url()).await?;
    serde_json::from_value(value).map_err(|e| format!("技术图谱格式异常：{e}"))
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct VersionedProject {
    pub project: String,
    pub version: String,
    pub section: String,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct VersionedTech {
    pub tech: String,
    pub version: String,
    pub section: String,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct TechProjects {
    pub tech: String,
    pub projects: Vec<VersionedProject>,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct ProjectTechs {
    pub project: String,
    pub techs: Vec<VersionedTech>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct TechAdoption {
    pub techs: Vec<TechProjects>,
    pub projects: Vec<ProjectTechs>,
}

/// 技术名或项目名包含查询；两个方向都返回（各最多 12 个匹配）。
pub fn tech_adoption(graph: &SkillGraph, query: &str) -> TechAdoption {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return TechAdoption::default();
    }
    let by_id: HashMap<&str, &GraphNode> = graph.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    let uses: Vec<&GraphEdge> = graph
        .edges
        .iter()
        .filter(|e| {
            e.rel == "uses" && e.from.starts_with("project:") && e.to.starts_with("tech:")
        })
        .collect();

    let techs: Vec<TechProjects> = graph
        .nodes
        .iter()
        .filter(|n| n.kind == "tech")
        .filter(|n| {
            n.label.to_lowercase().contains(&q) || n.id.to_lowercase().contains(&q)
        })
        .take(12)
        .map(|tech| TechProjects {
            tech: tech.label.clone(),
            projects: uses
                .iter()
                .filter(|e| e.to == tech.id)
                .take(30)
                .map(|e| VersionedProject {
                    project: by_id
                        .get(e.from.as_str())
                        .map(|n| n.label.clone())
                        .unwrap_or_else(|| e.from.trim_start_matches("project:").to_string()),
                    version: e.meta.as_ref().map(|m| m.version.clone()).unwrap_or_default(),
                    section: e.meta.as_ref().map(|m| m.section.clone()).unwrap_or_default(),
                })
                .collect(),
        })
        .collect();

    let projects: Vec<ProjectTechs> = graph
        .nodes
        .iter()
        .filter(|n| n.kind == "project")
        .filter(|n| n.label.to_lowercase().contains(&q))
        .take(12)
        .map(|project| ProjectTechs {
            project: project.label.clone(),
            techs: uses
                .iter()
                .filter(|e| e.from == project.id)
                .take(60)
                .map(|e| VersionedTech {
                    tech: by_id
                        .get(e.to.as_str())
                        .map(|n| n.label.clone())
                        .unwrap_or_else(|| e.to.trim_start_matches("tech:").to_string()),
                    version: e.meta.as_ref().map(|m| m.version.clone()).unwrap_or_default(),
                    section: e.meta.as_ref().map(|m| m.section.clone()).unwrap_or_default(),
                })
                .collect(),
        })
        .collect();

    TechAdoption { techs, projects }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn graph() -> SkillGraph {
        SkillGraph {
            stats: GraphStats {
                projects: 2,
                techs: 2,
                stars: 0,
                edges: 3,
            },
            nodes: vec![
                GraphNode {
                    id: "project:gaubee".into(),
                    kind: "project".into(),
                    label: "gaubee.com".into(),
                },
                GraphNode {
                    id: "project:x".into(),
                    kind: "project".into(),
                    label: "gaubee-x".into(),
                },
                GraphNode {
                    id: "tech:svelte".into(),
                    kind: "tech".into(),
                    label: "svelte".into(),
                },
                GraphNode {
                    id: "tech:rust".into(),
                    kind: "tech".into(),
                    label: "rust".into(),
                },
            ],
            edges: vec![
                GraphEdge {
                    from: "project:gaubee".into(),
                    rel: "uses".into(),
                    to: "tech:svelte".into(),
                    meta: Some(EdgeMeta {
                        version: "5".into(),
                        section: "frontend".into(),
                    }),
                },
                GraphEdge {
                    from: "project:x".into(),
                    rel: "uses".into(),
                    to: "tech:rust".into(),
                    meta: None,
                },
                GraphEdge {
                    from: "tech:rust".into(),
                    rel: "related".into(),
                    to: "tech:svelte".into(),
                    meta: None,
                },
            ],
        }
    }

    #[test]
    fn tech_query_lists_projects() {
        let out = tech_adoption(&graph(), "svelte");
        assert_eq!(out.techs.len(), 1);
        assert_eq!(out.techs[0].tech, "svelte");
        assert_eq!(out.techs[0].projects.len(), 1);
        assert_eq!(out.techs[0].projects[0].project, "gaubee.com");
        assert_eq!(out.techs[0].projects[0].version, "5");
    }

    #[test]
    fn project_query_lists_techs() {
        let out = tech_adoption(&graph(), "gaubee-x");
        assert_eq!(out.projects.len(), 1);
        assert_eq!(out.projects[0].techs[0].tech, "rust");
    }

    #[test]
    fn empty_query_returns_nothing() {
        let out = tech_adoption(&graph(), "  ");
        assert!(out.techs.is_empty() && out.projects.is_empty());
    }
}
