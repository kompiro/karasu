//! The texts of the canvas's own, which a host may translate
//! (`empty-state-labels.ts`).

use serde::Deserialize;

/// Without a text of the host's, the English one is used. An empty text is one.
#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EmptyStateLabels {
    system_no_nodes: Option<String>,
    system_no_diagram: Option<String>,
    org_placeholder: Option<String>,
    deploy_title: Option<String>,
    deploy_hint: Option<String>,
    deploy_job_band: Option<String>,
    deploy_unclassified: Option<String>,
    org_no_teams: Option<String>,
    team_dependency_none: Option<String>,
    team_dependency_unowned: Option<String>,
    team_dependency_overlap: Option<String>,
    control_expand: Option<String>,
    control_collapse: Option<String>,
    control_infra: Option<String>,
    control_external: Option<String>,
}

fn text<'a>(own: &'a Option<String>, default: &'a str) -> &'a str {
    own.as_deref().unwrap_or(default)
}

fn with_count(template: &str, count: usize) -> String {
    template.replacen("{count}", &count.to_string(), 1)
}

impl EmptyStateLabels {
    pub fn system_no_nodes(&self) -> &str {
        text(&self.system_no_nodes, "No nodes to render")
    }

    pub fn system_no_diagram(&self) -> &str {
        text(&self.system_no_diagram, "No diagram")
    }

    pub fn org_placeholder(&self) -> &str {
        text(&self.org_placeholder, "No org diagram")
    }

    pub fn deploy_title(&self) -> &str {
        text(&self.deploy_title, "No deploy block defined")
    }

    pub fn deploy_hint(&self) -> &str {
        text(&self.deploy_hint, "Add a deploy block to your .krs file")
    }

    pub fn deploy_job_band(&self) -> &str {
        text(&self.deploy_job_band, "Scheduled jobs")
    }

    pub fn deploy_unclassified(&self) -> &str {
        text(&self.deploy_unclassified, "Unclassified")
    }

    pub fn org_no_teams(&self) -> &str {
        text(&self.org_no_teams, "No teams defined")
    }

    pub fn team_dependency_none(&self) -> &str {
        text(&self.team_dependency_none, "No team dependencies derived")
    }

    pub fn team_dependency_unowned(&self, count: usize) -> String {
        let default = "{count} endpoint(s) owned by no team";
        with_count(text(&self.team_dependency_unowned, default), count)
    }

    pub fn team_dependency_overlap(&self, count: usize) -> String {
        let default = "{count} node(s) owned across a containment boundary";
        with_count(text(&self.team_dependency_overlap, default), count)
    }

    pub fn infra(&self) -> &str {
        text(&self.control_infra, "infrastructure")
    }

    pub fn external(&self) -> &str {
        text(&self.control_external, "external systems")
    }

    /// The name of a control for a screen reader: whether it opens or folds, and
    /// what.
    pub fn control(&self, expands: bool, name: &str) -> String {
        let template = match expands {
            true => text(&self.control_expand, "Expand {name}"),
            false => text(&self.control_collapse, "Collapse {name}"),
        };
        template.replacen("{name}", name, 1)
    }
}
