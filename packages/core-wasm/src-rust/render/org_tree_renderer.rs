//! The teams as trees from the left to the right (`org-tree-renderer.ts` and
//! `org-tree-layout.ts`).
//!
//! TypeScript goes through a tree by recursion. Here a tree is a list with each team
//! before those in it, so that no input decides how deep the calls go.

use std::collections::HashSet;

use serde::Deserialize;

use super::badge::render_badge;
use super::empty_state_labels::EmptyStateLabels;
use super::geometry::Point;
use super::org_card::{
    DiffStates, EMPTY_HEIGHT, OrgNodeStyles, contact_text, count_text, empty_text, render_canvas,
};
use super::palette::{Palette, Theme};
use super::resolved_styles::{EdgeStyle, LayoutHints, NodeStyle};
use super::svg_builder::{Element, escape_xml};
use super::svg_number::coordinate;
use crate::group_key::{names_team, team_key};
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;

const TEAM_W: f64 = 180.0;
const TEAM_H: f64 = 64.0;
const MEMBER_W: f64 = 140.0;
const MEMBER_H: f64 = 52.0;
const H_GAP: f64 = 60.0;
const V_GAP: f64 = 16.0;
const TREE_GAP: f64 = V_GAP * 3.0;
const MEMBER_COL_GAP: f64 = 12.0;
const MEMBER_ROW_GAP: f64 = 10.0;
const MEMBERS_PER_ROW: f64 = 3.0;
const CANVAS_PADDING: f64 = 32.0;

const FONT: &str = "system-ui, sans-serif";

/// The arguments of `renderOrgTreeView()`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrgTreeCall {
    /// Every team and member. A table, so that a deep organization is no deep JSON.
    nodes: Vec<OrgNode>,
    /// The teams of the top: the id of the organization, and the place in `nodes`.
    top_teams: Vec<(String, usize)>,
    /// By the key of a team, or by an id for every team that has it.
    expanded_team_ids: HashSet<String>,
    /// Whether every team is drawn as an expanded one.
    #[serde(default)]
    for_export: bool,
    styles: Option<TreeStyles>,
    #[serde(default)]
    diff: DiffStates,
    #[serde(default)]
    empty_labels: EmptyStateLabels,
    #[serde(default)]
    theme: Theme,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TreeStyles {
    cards: OrgNodeStyles,
    default_edge_style: EdgeStyle,
    layout_hints: OrderedMap<String, LayoutHints>,
    /// By the path of the team, with an entry for each team the styles know.
    org_layout_hints_by_path: OrderedMap<String, LayoutHints>,
}

/// A team or a member, with the fields of both.
#[derive(Deserialize)]
struct OrgNode {
    kind: Kind,
    id: String,
    label: Option<String>,
    #[serde(default)]
    owns: Vec<Vec<String>>,
    slack: Option<String>,
    github: Option<String>,
    /// Places in the same table.
    #[serde(default)]
    children: Vec<usize>,
}

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Team,
    Member,
}

impl OrgNode {
    fn name(&self) -> &str {
        self.label.as_ref().unwrap_or(&self.id)
    }
}

/// A team on the canvas.
struct TreeNode<'a> {
    team: &'a OrgNode,
    above: Above<'a>,
    at: Point,
    /// What the team and all that is right of it take.
    subtree_height: f64,
    /// Places in the same list, all after this one.
    children: Vec<usize>,
    members: Vec<&'a OrgNode>,
    /// The members of an expanded team that has some.
    grid: Option<MemberGrid>,
}

/// What a team is in. A path is made from it where one is needed: with a path in each
/// team, a deep tree would take the square of its depth.
#[derive(Clone, Copy)]
enum Above<'a> {
    Organization(&'a str),
    /// The place in the list of teams.
    Team(usize),
}

/// The path of what has this id, organization first.
fn path_of<'a>(trees: &[TreeNode<'a>], mut above: Above<'a>, id: &'a str) -> Vec<&'a str> {
    let mut path = vec![id];
    while let Above::Team(at) = above {
        path.push(&trees[at].team.id);
        above = trees[at].above;
    }
    if let Above::Organization(id) = above {
        path.push(id);
    }
    path.reverse();
    path
}

struct MemberGrid {
    at: Point,
    width: f64,
    height: f64,
    columns: f64,
}

/// The extent of `count` cards in a row.
fn extent(count: f64, size: f64, gap: f64) -> f64 {
    count * size + (count - 1.0).max(0.0) * gap
}

impl MemberGrid {
    fn new(count: usize, columns: f64) -> Self {
        let count = count as f64;
        Self {
            at: Point { x: 0.0, y: 0.0 },
            width: extent(count.min(columns), MEMBER_W, MEMBER_COL_GAP),
            height: extent((count / columns).ceil(), MEMBER_H, MEMBER_ROW_GAP),
            columns,
        }
    }

    fn place(&self, index: usize) -> Point {
        let index = index as f64;
        let column = index % self.columns;
        let row = (index / self.columns).floor();
        Point {
            x: self.at.x + column * (MEMBER_W + MEMBER_COL_GAP),
            y: self.at.y + row * (MEMBER_H + MEMBER_ROW_GAP),
        }
    }
}

impl TreeNode<'_> {
    fn middle(&self) -> f64 {
        self.at.y + TEAM_H / 2.0
    }
}

/// How a card is drawn: by its style, else by the look of its kind.
struct Look<'a> {
    fill: &'a str,
    stroke: &'a str,
    stroke_width: f64,
    radius: f64,
    color: &'a str,
    font_family: &'a str,
    font_size: f64,
    font_weight: &'a str,
}

impl<'a> From<&'a NodeStyle> for Look<'a> {
    fn from(style: &'a NodeStyle) -> Self {
        Self {
            fill: &style.background_color,
            stroke: &style.border_color,
            stroke_width: style.border_width,
            radius: style.border_radius,
            color: &style.color,
            font_family: &style.font_family,
            font_size: style.font_size,
            font_weight: &style.font_weight,
        }
    }
}

impl Look<'_> {
    fn background(&self, width: f64, height: f64) -> String {
        Element::new("rect")
            .at("width", width)
            .at("height", height)
            .attr("fill", self.fill)
            .attr("stroke", self.stroke)
            .attr("stroke-width", self.stroke_width)
            .at("rx", self.radius)
            .empty()
    }

    fn name(&self, width: f64, y: f64, name: &str) -> String {
        self.text(width, y, self.color, self.font_size)
            .attr("font-weight", self.font_weight)
            .text(name)
    }

    /// The start of a text in the middle of a card.
    fn text(&self, card_width: f64, y: f64, color: &str, font_size: f64) -> Element {
        Element::new("text")
            .at("x", card_width / 2.0)
            .at("y", y)
            .attr("text-anchor", "middle")
            .attr("fill", color)
            .attr("font-family", self.font_family)
            .attr("font-size", font_size)
    }
}

fn card_group(id: &str, path_id: &str, at: Point, is_team: bool) -> Element {
    // The ids are escaped twice, as in TypeScript.
    let id = escape_xml(id);
    Element::new("g")
        .attr(
            "transform",
            format!("translate({},{})", coordinate(at.x), coordinate(at.y)),
        )
        .attr("data-team-id", is_team.then_some(&id))
        .attr("data-node-id", &id)
        .attr("data-node-path", path_id)
}

impl OrgTreeCall {
    pub fn run(self) -> String {
        let palette = self.theme.palette();
        if self.top_teams.is_empty() {
            let width = 200.0;
            let text = empty_text(width, FONT, palette).attr("font-size", 13.0);
            let text = text.text(self.empty_labels.org_no_teams());
            return render_canvas(width, EMPTY_HEIGHT, palette, vec![text]);
        }
        let mut trees = self.list_teams();
        self.measure(&mut trees);
        let height = self.place(&mut trees);
        let right = trees.iter().map(|node| match &node.grid {
            // A grid is right of its team.
            Some(grid) => grid.at.x + grid.width,
            None => node.at.x + TEAM_W,
        });
        let width = right.fold(0.0, f64::max);
        let mut parts = Vec::new();
        for node in &trees {
            self.render_team(node, &trees, palette, &mut parts);
        }
        render_canvas(
            width + CANVAS_PADDING,
            height + CANVAS_PADDING,
            palette,
            parts,
        )
    }

    fn is_expanded(&self, path: &[&str]) -> bool {
        self.for_export || names_team(&self.expanded_team_ids, &team_key(path))
    }

    fn columns_of(&self, team: &OrgNode, path: &[&str]) -> f64 {
        let hints = self.styles.as_ref().and_then(|styles| {
            let own = styles.org_layout_hints_by_path.get(&node_path_ref_id(path));
            own.or_else(|| styles.layout_hints.get(&team.id))
        });
        let columns = hints.and_then(|hints| hints.grid_columns);
        columns.filter(|&own| own > 0.0).unwrap_or(MEMBERS_PER_ROW)
    }

    /// The teams, each before those in it, in the order they are drawn in.
    fn list_teams(&self) -> Vec<TreeNode<'_>> {
        let mut trees: Vec<TreeNode> = Vec::new();
        let top_teams = self.top_teams.iter().rev();
        let mut next: Vec<(usize, Above)> = top_teams
            .map(|(organization, at)| (*at, Above::Organization(organization)))
            .collect();
        while let Some((at, above)) = next.pop() {
            let place = trees.len();
            if let Above::Team(parent) = above {
                trees[parent].children.push(place);
            }
            let team = &self.nodes[at];
            let children = || team.children.iter().copied();
            let teams = children().filter(|&at| self.nodes[at].kind == Kind::Team);
            next.extend(teams.rev().map(|at| (at, Above::Team(place))));
            let members = children().map(|at| &self.nodes[at]);
            let members: Vec<_> = members.filter(|node| node.kind == Kind::Member).collect();
            // Only a team with members can be seen to be expanded.
            let grid = (!members.is_empty()).then(|| path_of(&trees, above, &team.id));
            let grid = grid.filter(|path| self.is_expanded(path));
            let grid =
                grid.map(|path| MemberGrid::new(members.len(), self.columns_of(team, &path)));
            trees.push(TreeNode {
                team,
                above,
                at: Point { x: 0.0, y: 0.0 },
                subtree_height: 0.0,
                children: Vec::new(),
                grid,
                members,
            });
        }
        trees
    }

    /// Finds the heights, from the ends of the trees to their roots.
    fn measure(&self, trees: &mut [TreeNode]) {
        for at in (0..trees.len()).rev() {
            let node = &trees[at];
            let children = node.children.iter().map(|&child| &trees[child]);
            let heights = children.map(|child| child.subtree_height);
            let heights = heights.chain(node.grid.as_ref().map(|grid| grid.height));
            let taken = heights.map(|height| height + V_GAP).sum::<f64>() - V_GAP;
            trees[at].subtree_height = taken.max(TEAM_H);
        }
    }

    /// Finds the places, from the roots on. Answers where the last tree ends.
    fn place(&self, trees: &mut [TreeNode]) -> f64 {
        let mut tops = vec![None; trees.len()];
        let mut end = CANVAS_PADDING - TREE_GAP;
        for at in 0..trees.len() {
            let height = trees[at].subtree_height;
            let start = tops[at].unwrap_or(Point {
                x: CANVAS_PADDING,
                y: end + TREE_GAP,
            });
            if tops[at].is_none() {
                end = start.y + height;
            }
            trees[at].at = Point {
                x: start.x,
                y: start.y + (height - TEAM_H) / 2.0,
            };
            let mut next = Point {
                x: start.x + TEAM_W + H_GAP,
                y: start.y,
            };
            for &child in &trees[at].children {
                tops[child] = Some(next);
                next.y += trees[child].subtree_height + V_GAP;
            }
            let has_teams = !trees[at].children.is_empty();
            if let Some(grid) = &mut trees[at].grid {
                if !has_teams {
                    next.y += (height - grid.height) / 2.0;
                }
                grid.at = next;
            }
        }
        end
    }

    /// The team with the lines from it, its members, and what it owns.
    fn render_team(
        &self,
        node: &TreeNode,
        trees: &[TreeNode],
        palette: &Palette,
        parts: &mut Vec<String>,
    ) {
        let start = Point {
            x: node.at.x + TEAM_W,
            y: node.middle(),
        };
        let teams = node.children.iter().map(|&child| Point {
            x: trees[child].at.x,
            y: trees[child].middle(),
        });
        let grid = node.grid.iter().map(|grid| Point {
            x: grid.at.x,
            y: grid.at.y + grid.height / 2.0,
        });
        parts.extend(
            teams
                .chain(grid)
                .map(|end| self.connector(start, end, palette)),
        );
        let team = node.team;
        let mut path = path_of(trees, node.above, &team.id);
        parts.push(self.team_card(node, &node_path_ref_id(&path), palette));

        for path in &team.owns {
            // Nothing to see: it tells a reader of the SVG how the ownership differs.
            let reference = node_path_ref_id(path);
            if let Some(state) = self.diff.of_owned(&team.id, &reference) {
                let marker = Element::new("g")
                    .attr("data-owned-service", reference)
                    .attr("data-team-id", escape_xml(&team.id))
                    .attr("data-diff-state", state);
                parts.push(marker.empty());
            }
        }
        if let Some(grid) = &node.grid {
            let members = node.members.iter().enumerate();
            let cards = members.map(|(at, member)| {
                path.push(&member.id);
                let path_id = node_path_ref_id(&path);
                path.pop();
                self.member_card(member, &path_id, grid.place(at), palette)
            });
            parts.push(cards.collect());
        }
    }

    fn connector(&self, start: Point, end: Point, palette: &Palette) -> String {
        let style = self
            .styles
            .as_ref()
            .map(|styles| &styles.default_edge_style);
        let middle = coordinate((start.x + end.x) / 2.0);
        let [x1, y1, x2, y2] = [start.x, start.y, end.x, end.y].map(coordinate);
        Element::new("path")
            .attr(
                "d",
                format!("M {x1} {y1} C {middle} {y1}, {middle} {y2}, {x2} {y2}"),
            )
            .attr("fill", "none")
            .attr(
                "stroke",
                style.map_or(palette.muted_border, |style| style.color.as_str()),
            )
            .attr(
                "stroke-width",
                style.map_or(1.5, |style| style.stroke_width),
            )
            .empty()
    }

    fn style_of(&self, id: &str, path_id: &str) -> Option<&NodeStyle> {
        let styles = self.styles.as_ref()?;
        Some(styles.cards.of(id, Some(path_id)))
    }

    fn team_card(&self, node: &TreeNode, path_id: &str, palette: &Palette) -> String {
        let team = node.team;
        let style = self.style_of(&team.id, path_id);
        let look = style.map_or(
            Look {
                fill: palette.surface_bg,
                stroke: palette.muted_border,
                stroke_width: 1.5,
                radius: 8.0,
                color: palette.text_primary,
                font_family: FONT,
                font_size: 13.0,
                font_weight: "bold",
            },
            Look::from,
        );
        let count = count_text(node.members.len(), "member");
        let name_y = if count.is_some() { 24.0 } else { 36.0 };
        let mut parts = vec![
            look.background(TEAM_W, TEAM_H),
            look.name(TEAM_W, name_y, team.name()),
        ];
        parts.extend(style.and_then(|style| render_badge(style, &team.id, TEAM_W, palette)));
        if let Some(count) = &count {
            let indicator = if node.grid.is_some() { "▴" } else { "▾" };
            let text = look.text(TEAM_W, 44.0, palette.text_subtle, 11.0);
            parts.push(text.text(&format!("{count} {indicator}")));
        }
        card_group(&team.id, path_id, node.at, true)
            .attr("data-diff-state", self.diff.of_node(&team.id))
            .attr("style", count.map(|_| "cursor: pointer"))
            .around(&parts)
    }

    fn member_card(&self, member: &OrgNode, path_id: &str, at: Point, palette: &Palette) -> String {
        let look = self.style_of(&member.id, path_id).map_or(
            Look {
                fill: palette.canvas_bg,
                stroke: palette.border,
                stroke_width: 1.0,
                radius: 6.0,
                color: palette.text_primary,
                font_family: FONT,
                font_size: 12.0,
                font_weight: "normal",
            },
            Look::from,
        );
        let contact = contact_text(&member.slack, &member.github);
        let name_y = if contact.is_empty() { 30.0 } else { 20.0 };
        let mut parts = vec![
            look.background(MEMBER_W, MEMBER_H),
            look.name(MEMBER_W, name_y, member.name()),
        ];
        if !contact.is_empty() {
            let text = look.text(MEMBER_W, 38.0, palette.text_subtle, 10.0);
            parts.push(text.text(&contact));
        }
        card_group(&member.id, path_id, at, false)
            .attr("data-diff-state", self.diff.of_node(&member.id))
            .around(&parts)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A chain of teams, each with one member.
    fn chain(depth: usize) -> OrgTreeCall {
        let nodes = (0..depth * 2).map(|at| OrgNode {
            kind: if at < depth { Kind::Team } else { Kind::Member },
            id: format!("n{at}"),
            label: None,
            owns: Vec::new(),
            slack: None,
            github: None,
            children: match at {
                _ if at + 1 < depth => vec![at + depth, at + 1],
                _ if at < depth => vec![at + depth],
                _ => Vec::new(),
            },
        });
        OrgTreeCall {
            nodes: nodes.collect(),
            top_teams: vec![("acme".into(), 0)],
            expanded_team_ids: HashSet::from(["n0".to_string()]),
            for_export: false,
            styles: None,
            diff: DiffStates::default(),
            empty_labels: EmptyStateLabels::default(),
            theme: Theme::Dark,
        }
    }

    #[test]
    fn members_are_below_the_teams_in_a_team() {
        let call = chain(2);
        let mut trees = call.list_teams();
        call.measure(&mut trees);
        assert_eq!(call.place(&mut trees), 32.0 + 64.0 + 16.0 + 52.0);
        assert_eq!((trees[0].at.x, trees[0].at.y), (32.0, 66.0));
        assert_eq!((trees[1].at.x, trees[1].at.y), (272.0, 32.0));
        let grid = trees[0].grid.as_ref().unwrap();
        assert_eq!((grid.at.x, grid.at.y), (272.0, 112.0));
        assert!(trees[1].grid.is_none());
    }

    #[test]
    fn a_grid_lower_than_its_team_is_in_the_middle() {
        let call = chain(1);
        let mut trees = call.list_teams();
        call.measure(&mut trees);
        call.place(&mut trees);
        assert_eq!(trees[0].grid.as_ref().unwrap().at.y, 38.0);
    }

    #[test]
    fn a_very_deep_tree_is_drawn() {
        // The paths in the drawing grow with the square of the depth.
        let svg = chain(3_000).run();
        assert_eq!(svg.matches("data-team-id").count(), 3_000);
    }

    /// Two organizations have a team of one id, each with a member.
    #[test]
    fn a_key_expands_one_team_and_an_id_every_team_that_has_it() {
        let paths_of = |expanded: &str| {
            let mut call = chain(1);
            call.top_teams = vec![("a".into(), 0), ("b".into(), 0)];
            call.expanded_team_ids = HashSet::from([expanded.to_string()]);
            let svg = call.run();
            ["a.n0.n1", "b.n0.n1"].map(|path| svg.contains(&format!(r#"data-node-path="{path}""#)))
        };
        assert_eq!(paths_of(r#"["b","n0"]"#), [false, true]);
        assert_eq!(paths_of("n0"), [true, true]);
    }
}
