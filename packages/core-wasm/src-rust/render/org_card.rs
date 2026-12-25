//! What the two views of an organization share (`org-card.ts`, and the key of an
//! ownership of `diff/org-view-diff.ts`).

use serde::Deserialize;

use super::palette::Palette;
use super::resolved_styles::{NodeStyle, ResolvedStyles};
use super::svg_builder::Element;
use super::svg_number::coordinate;
use crate::formatter::quote_id::push_quoted_id;
use crate::ordered_map::OrderedMap;

/// How the cards and what the teams own differ between two revisions.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffStates {
    /// By the id of the team or member.
    pub node_diff_state: Option<OrderedMap<String, String>>,
    /// By [`owns_edge_key`].
    pub edge_diff_state: Option<OrderedMap<String, String>>,
}

/// The styles of the teams and members.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrgNodeStyles {
    nodes: OrderedMap<String, NodeStyle>,
    org_nodes_by_path: OrderedMap<String, NodeStyle>,
    default_node_style: NodeStyle,
}

impl OrgNodeStyles {
    pub fn view(&self) -> OrgStyles<'_> {
        OrgStyles {
            nodes: &self.nodes,
            org_nodes_by_path: &self.org_nodes_by_path,
            default_node_style: &self.default_node_style,
        }
    }
}

/// [`OrgNodeStyles`] as they stand in those of a whole model.
#[derive(Clone, Copy)]
pub struct OrgStyles<'a> {
    nodes: &'a OrderedMap<String, NodeStyle>,
    org_nodes_by_path: &'a OrderedMap<String, NodeStyle>,
    default_node_style: &'a NodeStyle,
}

impl<'a> From<&'a ResolvedStyles> for OrgStyles<'a> {
    fn from(styles: &'a ResolvedStyles) -> Self {
        Self {
            nodes: &styles.nodes,
            org_nodes_by_path: &styles.org_nodes_by_path,
            default_node_style: &styles.default_node_style,
        }
    }
}

impl<'a> OrgStyles<'a> {
    /// The style of a team or member. The id, which others may have too, counts only
    /// where the path (`node_path_ref_id`) is not known.
    pub fn of(&self, id: &str, path_id: Option<&str>) -> &'a NodeStyle {
        let own = path_id.and_then(|path_id| self.org_nodes_by_path.get(path_id));
        own.or_else(|| self.nodes.get(id))
            .unwrap_or(self.default_node_style)
    }
}

/// An empty text is as good as none.
pub fn is_set(text: &Option<String>) -> Option<&str> {
    text.as_deref().filter(|text| !text.is_empty())
}

impl DiffStates {
    pub fn of_node(&self, id: &str) -> Option<&str> {
        state_of(&self.node_diff_state, id)
    }

    pub fn of_owned(&self, team_id: &str, reference: &str) -> Option<&str> {
        // The key is made only where there is something to look it up in.
        self.edge_diff_state.as_ref()?;
        state_of(&self.edge_diff_state, &owns_edge_key(team_id, reference))
    }
}

fn state_of<'a>(states: &'a Option<OrderedMap<String, String>>, key: &str) -> Option<&'a str> {
    let state = states.as_ref()?.get(key)?;
    Some(state.as_str()).filter(|state| !state.is_empty())
}

/// The key of a team owning what `reference` names. A team id that would blur the
/// join is quoted.
pub fn owns_edge_key(team_id: &str, reference: &str) -> String {
    let mut key = String::with_capacity(team_id.len() + reference.len() + 6);
    if team_id.contains(['#', '"', '\\']) {
        push_quoted_id(&mut key, team_id);
    } else {
        key.push_str(team_id);
    }
    key.push_str("#owns#");
    key.push_str(reference);
    key
}

/// Where a member can be reached.
pub fn contact_text(slack: &Option<String>, github: &Option<String>) -> String {
    let parts: Vec<&str> = [slack, github].into_iter().filter_map(is_set).collect();
    parts.join(" · ")
}

/// `1 member`, `2 members`, or nothing for none.
pub fn count_text(count: usize, noun: &str) -> Option<String> {
    let plural = if count > 1 { "s" } else { "" };
    (count > 0).then(|| format!("{count} {noun}{plural}"))
}

/// The whole drawing: `parts` on the background.
pub fn render_canvas(width: f64, height: f64, palette: &Palette, parts: Vec<String>) -> String {
    let background = Element::new("rect")
        .at("width", width)
        .at("height", height)
        .attr("fill", palette.canvas_bg);
    let mut children = vec![background.empty()];
    children.extend(parts);
    let view_box = format!("0 0 {} {}", coordinate(width), coordinate(height));
    Element::new("svg")
        .attr("xmlns", "http://www.w3.org/2000/svg")
        .attr("viewBox", view_box)
        .at("width", width)
        .at("height", height)
        .around(&children)
}

/// The height of a drawing with nothing but a text in it.
pub const EMPTY_HEIGHT: f64 = 100.0;

/// The start of the text of an empty drawing.
pub fn empty_text(width: f64, font_family: &str, palette: &Palette) -> Element {
    Element::new("text")
        .at("x", width / 2.0)
        .at("y", EMPTY_HEIGHT / 2.0)
        .attr("text-anchor", "middle")
        .attr("fill", palette.empty_state_text)
        .attr("font-family", font_family)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_team_id_that_would_blur_the_key_is_quoted() {
        assert_eq!(owns_edge_key("web", "a#owns#b"), "web#owns#a#owns#b");
        assert_eq!(owns_edge_key("a#b", "c"), r##""a#b"#owns#c"##);
        assert_eq!(owns_edge_key(r"a\b", "c"), r##""a\\b"#owns#c"##);
        assert_eq!(owns_edge_key("a.b", "c"), "a.b#owns#c");
    }

    #[test]
    fn an_empty_contact_is_left_out() {
        let text = |text: &str| Some(text.to_string());
        assert_eq!(contact_text(&text(""), &text("@a")), "@a");
        assert_eq!(contact_text(&text("#a"), &text("@a")), "#a · @a");
        assert_eq!(contact_text(&None, &None), "");
    }
}
