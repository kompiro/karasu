//! Which teams depend on which, as a graph (`team-dependency-graph.ts`).
//!
//! Two teams may depend on each other. The edges that close a cycle are left out
//! while the teams are put into columns, and are drawn as curves that go back.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use super::empty_state_labels::EmptyStateLabels;
use super::geometry::Point;
use super::node_text::ICON_LABEL_CHAR_WIDTH;
use super::palette::{Palette, Theme};
use super::svg_builder::{DY_CENTER, Element};
use super::svg_number::coordinate;
use super::team_dependency_names::{TeamDisplayName, team_display_names};
use super::text_measure::{estimate_text_width, truncate_to_width, wrap_to_width};
use crate::view::team_dependency_extract::TeamDependencyEdge;

/// `CHROME_FONT_STACK`
const FONT: &str = "system-ui, -apple-system, 'Segoe UI', sans-serif";
const NODE_W: f64 = 168.0;
const NODE_H: f64 = 52.0;
const H_GAP: f64 = 88.0;
const V_GAP: f64 = 24.0;
const PADDING: f64 = 32.0;
const FOOTER_LINE_H: f64 = 18.0;
const FOOTER_FONT_SIZE: f64 = 11.0;
const LABEL_FONT_SIZE: f64 = 13.0;
/// How far apart two edges between the same teams are.
const EDGE_FAN: f64 = 14.0;

/// The room for the text of a card.
const TEXT_W: f64 = NODE_W - 20.0;
/// From one line of a card to the next.
const LINE_H: f64 = 15.0;
const SUBLABEL_FONT_SIZE: f64 = 11.0;
/// How many lines the path of a team may take.
const PATH_MAX_LINES: usize = 2;

/// The names of the arrowheads, which no other diagram on a page has.
const ARROW: &str = "krs-teamdep-arrow";
const ARROW_MUTED: &str = "krs-teamdep-arrow-muted";

/// The arguments of `renderTeamDependencyGraph()`, with the length of the lists of
/// which only that is shown.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamGraphCall {
    teams: Vec<Team>,
    dependencies: Vec<Dependency>,
    unowned: usize,
    overlaps: usize,
    #[serde(default)]
    theme: Theme,
    #[serde(default)]
    empty_labels: EmptyStateLabels,
}

#[derive(Deserialize, Serialize)]
pub struct Team {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// Organization first (`node_path_ref_id`). It tells teams of one id apart.
    pub path: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Dependency {
    pub from_team: String,
    pub to_team: String,
    pub from_team_path: String,
    pub to_team_path: String,
    pub kind: String,
    /// `nested` where one of the teams is in the other, else `cross-team`.
    pub relation: String,
    /// The edges of the model behind this one.
    pub via: Vec<TeamDependencyEdge>,
}

/// The report with a number for each path. The teams have the first ones, in the order
/// they are declared; then come paths that only a dependency names.
struct Graph {
    /// The number of each team, which is the same for teams of one path.
    teams: Vec<usize>,
    team_paths: usize,
    paths: usize,
    /// The ends of each dependency.
    ends: Vec<(usize, usize)>,
}

impl Graph {
    fn new(teams: &[Team], dependencies: &[Dependency]) -> Self {
        let mut numbers = HashMap::new();
        let mut number_of = |path| {
            let next = numbers.len();
            *numbers.entry(path).or_insert(next)
        };
        let teams: Vec<usize> = teams.iter().map(|team| number_of(&team.path)).collect();
        let team_paths = teams.iter().max().map_or(0, |last| last + 1);
        let ends = dependencies
            .iter()
            .map(|dep| (number_of(&dep.from_team_path), number_of(&dep.to_team_path)))
            .collect();
        Self {
            teams,
            team_paths,
            paths: numbers.len(),
            ends,
        }
    }

    /// Whether each dependency leads back to a team it was reached from. The teams are
    /// started from as they are declared, so that the model alone decides which edge
    /// of a cycle that is.
    fn find_back_edges(&self) -> Vec<bool> {
        #[derive(Clone, Copy)]
        enum State {
            New,
            OnPath,
            Done,
        }
        let mut outgoing = vec![Vec::new(); self.paths];
        for (at, &(from, to)) in self.ends.iter().enumerate() {
            outgoing[from].push((at, to));
        }
        let mut states = vec![State::New; self.paths];
        let mut is_back = vec![false; self.ends.len()];
        // The teams from the start to where the search is, each with its next edge. A
        // list and not a recursion: a chain of teams may be long.
        let mut path: Vec<(usize, usize)> = Vec::new();
        for start in 0..self.team_paths {
            if matches!(states[start], State::New) {
                states[start] = State::OnPath;
                path.push((start, 0));
            }
            while let Some((id, next)) = path.last_mut() {
                let Some(&(at, to)) = outgoing[*id].get(*next) else {
                    states[*id] = State::Done;
                    path.pop();
                    continue;
                };
                *next += 1;
                match states[to] {
                    State::OnPath => is_back[at] = true,
                    State::New => {
                        states[to] = State::OnPath;
                        path.push((to, 0));
                    }
                    State::Done => {}
                }
            }
        }
        is_back
    }

    /// The column of each team path: right of all it is reached from, with no column
    /// left empty.
    fn assign_layers(&self) -> Vec<usize> {
        let is_back = self.find_back_edges();
        let forward: Vec<(usize, usize)> = std::iter::zip(&self.ends, is_back)
            .filter(|&(&(from, to), back)| !back && from < self.team_paths && to < self.team_paths)
            .map(|(&ends, _)| ends)
            .collect();
        let mut layers = vec![0; self.team_paths];
        // Without the cycles the longest way has fewer edges than there are teams.
        for _ in 0..self.team_paths {
            let mut changed = false;
            for &(from, to) in &forward {
                if layers[to] <= layers[from] {
                    layers[to] = layers[from] + 1;
                    changed = true;
                }
            }
            if !changed {
                break;
            }
        }
        let mut used = layers.clone();
        used.sort_unstable();
        used.dedup();
        for layer in &mut layers {
            *layer = used.partition_point(|own| own < layer);
        }
        layers
    }
}

/// The middle of the canvas: the cards without the curves around them.
struct Placement<'a> {
    /// The team, the name and the corner of each card, column by column.
    cards: Vec<(&'a Team, &'a TeamDisplayName, Point)>,
    /// The corner of the card of each team path.
    corners: Vec<Point>,
    width: f64,
    height: f64,
}

fn place_teams<'a>(
    teams: &'a [Team],
    names: &'a [TeamDisplayName],
    graph: &Graph,
) -> Placement<'a> {
    let layers = graph.assign_layers();
    let last_layer = layers.iter().copied().max().unwrap_or(0);
    let mut columns = vec![Vec::new(); last_layer + 1];
    // Of teams with one path the last names them all.
    let mut name_at = vec![0; graph.team_paths];
    for (at, (team, &number)) in teams.iter().zip(&graph.teams).enumerate() {
        columns[layers[number]].push((team, number));
        name_at[number] = at;
    }
    let tallest = columns.iter().map(Vec::len).max().unwrap_or(0).max(1);
    let mut cards = Vec::with_capacity(teams.len());
    let mut corners = vec![Point { x: 0.0, y: 0.0 }; graph.team_paths];
    for (layer, column) in columns.iter().enumerate() {
        // A lower column is in the middle of the height.
        let offset = (tallest - column.len()) as f64 * (NODE_H + V_GAP) / 2.0;
        for (row, &(team, number)) in column.iter().enumerate() {
            let corner = Point {
                x: PADDING + layer as f64 * (NODE_W + H_GAP),
                y: PADDING + offset + row as f64 * (NODE_H + V_GAP),
            };
            cards.push((team, &names[name_at[number]], corner));
            corners[number] = corner;
        }
    }
    Placement {
        cards,
        corners,
        width: PADDING * 2.0 + last_layer as f64 * (NODE_W + H_GAP) + NODE_W,
        height: PADDING * 2.0 + tallest as f64 * (NODE_H + V_GAP) - V_GAP,
    }
}

/// A cubic Bézier curve. It stays within the box around its points.
struct Curve([Point; 4]);

impl Curve {
    fn path(&self) -> String {
        let [start, a, b, end] = self
            .0
            .map(|point| format!("{} {}", coordinate(point.x), coordinate(point.y)));
        format!("M {start} C {a}, {b}, {end}")
    }

    fn middle(&self) -> Point {
        let [start, a, b, end] = self.0;
        let middle = |start, a, b, end| (start + 3.0 * a + 3.0 * b + end) / 8.0;
        Point {
            x: middle(start.x, a.x, b.x, end.x),
            y: middle(start.y, a.y, b.y, end.y),
        }
    }
}

/// The way from one card to another, which crosses no card: straight on to the next
/// column, below the cards to one further on, and above them back. `rank` counts the
/// edges between the same teams.
fn edge_curve(from: Point, to: Point, rank: usize) -> Curve {
    let fan = rank as f64 * EDGE_FAN;
    let gap = to.x - (from.x + NODE_W);
    if (0.0..=H_GAP).contains(&gap) {
        let start = Point {
            x: from.x + NODE_W,
            y: from.y + NODE_H / 2.0 + fan,
        };
        let end = Point {
            x: to.x,
            y: to.y + NODE_H / 2.0 + fan,
        };
        let reach = (gap / 2.0).max(32.0);
        let out = Point {
            x: start.x + reach,
            ..start
        };
        let back = Point {
            x: end.x - reach,
            ..end
        };
        return Curve([start, out, back, end]);
    }
    let detour = NODE_H + V_GAP + fan;
    let (side, detour) = match gap > H_GAP {
        true => (NODE_H, detour),
        false => (0.0, -detour),
    };
    let [start, end] = [from, to].map(|corner| Point {
        x: corner.x + NODE_W / 2.0,
        y: corner.y + side,
    });
    let beside = |point: Point| Point {
        y: point.y + detour,
        ..point
    };
    Curve([start, beside(start), beside(end), end])
}

/// The box around all that is drawn.
struct Extent {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

fn text_width(text: &str, font_size: f64) -> f64 {
    let char_width = ICON_LABEL_CHAR_WIDTH.scaled(font_size / LABEL_FONT_SIZE);
    estimate_text_width(text, char_width).ceil()
}

fn text_at(x: f64, y: f64) -> Element {
    Element::new("text").at("x", x).at("y", y)
}

/// The last attributes of a text: how it is aligned is written before them.
fn in_font(text: Element, color: &str, font_size: f64) -> Element {
    text.attr("fill", color)
        .attr("font-family", FONT)
        .attr("font-size", font_size)
}

impl Extent {
    fn width(&self) -> f64 {
        self.right - self.left
    }

    fn height(&self) -> f64 {
        self.bottom - self.top
    }

    /// The start of a drawing of this size.
    fn svg(&self) -> Element {
        let size = [self.left, self.top, self.width(), self.height()];
        Element::new("svg")
            .attr("xmlns", "http://www.w3.org/2000/svg")
            .attr("viewBox", size.map(coordinate).join(" "))
            .at("width", self.width())
            .at("height", self.height())
            .attr("data-view", "team-dependencies")
    }

    /// Ends the start of a background.
    fn fill(&self, background: Element, palette: &Palette) -> String {
        background
            .at("width", self.width())
            .at("height", self.height())
            .attr("fill", palette.canvas_bg)
            .empty()
    }
}

fn render_defs(palette: &Palette) -> String {
    let markers = [
        (ARROW, palette.text_primary),
        (ARROW_MUTED, palette.text_subtle),
    ];
    let markers = markers.map(|(id, color)| {
        let head = Element::new("path")
            .attr("d", "M 0 0 L 10 5 L 0 10 z")
            .attr("fill", color);
        Element::new("marker")
            .attr("id", id)
            .attr("viewBox", "0 0 10 10")
            .attr("refX", 9.0)
            .attr("refY", 5.0)
            .attr("markerWidth", 7.0)
            .attr("markerHeight", 7.0)
            .attr("orient", "auto-start-reverse")
            .holding(&head.empty())
    });
    Element::new("defs").around(&markers)
}

fn render_edge(dependency: &Dependency, curve: &Curve, palette: &Palette) -> String {
    let is_muted = dependency.relation == "nested";
    let (color, width, arrow) = match is_muted {
        true => (palette.text_subtle, 1.0, ARROW_MUTED),
        false => (palette.text_primary, 1.5, ARROW),
    };
    let line = Element::new("path")
        .attr("d", curve.path())
        .attr("fill", "none")
        .attr("stroke", color)
        .attr("stroke-width", width)
        .attr(
            "stroke-dasharray",
            (dependency.kind == "async").then_some("6 4"),
        )
        .attr("marker-end", format!("url(#{arrow})"));
    // Without a count there is an empty child, as in TypeScript.
    let mut count = String::new();
    if dependency.via.len() > 1 {
        let middle = curve.middle();
        let label = text_at(middle.x, middle.y - 6.0).attr("text-anchor", "middle");
        count = in_font(label, palette.text_subtle, 10.0).text(&dependency.via.len().to_string());
    }
    Element::new("g")
        .attr("data-team-from", &dependency.from_team)
        .attr("data-team-to", &dependency.to_team)
        .attr("data-team-from-path", &dependency.from_team_path)
        .attr("data-team-to-path", &dependency.to_team_path)
        .attr("data-edge-kind", &dependency.kind)
        .attr("data-relation", &dependency.relation)
        .around(&[line.empty(), count])
}

fn fit(text: &str) -> String {
    truncate_to_width(text, TEXT_W, ICON_LABEL_CHAR_WIDTH)
}

/// The lines of a card with their font sizes, and the whole name where the card has
/// it in parts: a path that would be cut is wrapped below the name, as the end of it
/// may be what tells two teams apart.
fn card_lines(name: &TeamDisplayName) -> (Vec<(String, f64)>, Option<&str>) {
    let fitted = fit(&name.full);
    let path = name.path.as_ref().filter(|_| fitted != name.full);
    let Some(path) = path else {
        return (vec![(fitted, LABEL_FONT_SIZE)], None);
    };
    let char_width = ICON_LABEL_CHAR_WIDTH.scaled(SUBLABEL_FONT_SIZE / LABEL_FONT_SIZE);
    let path = wrap_to_width(path, TEXT_W, char_width, PATH_MAX_LINES);
    let mut lines = vec![(fit(&name.name), LABEL_FONT_SIZE)];
    lines.extend(path.into_iter().map(|line| (line, SUBLABEL_FONT_SIZE)));
    (lines, Some(&name.full))
}

fn render_team(team: &Team, name: &TeamDisplayName, corner: Point, palette: &Palette) -> String {
    let card = Element::new("rect")
        .at("x", corner.x)
        .at("y", corner.y)
        .at("width", NODE_W)
        .at("height", NODE_H)
        .at("rx", 8.0)
        .attr("fill", palette.surface_bg)
        .attr("stroke", palette.muted_border)
        .attr("stroke-width", 1.0);
    let (lines, title) = card_lines(name);
    let title = title.map(|title| Element::new("title").text(title));
    // Without a title there is an empty child, as in TypeScript.
    let mut parts = vec![title.unwrap_or_default(), card.empty()];
    let (x, y) = (corner.x + NODE_W / 2.0, corner.y + NODE_H / 2.0);
    let above = (lines.len() - 1) as f64 / 2.0;
    parts.extend(lines.iter().enumerate().map(|(at, (line, font_size))| {
        let label = text_at(x, y + (at as f64 - above) * LINE_H)
            .attr("dy", DY_CENTER)
            .attr("text-anchor", "middle");
        in_font(label, palette.text_primary, *font_size).text(line)
    }));
    Element::new("g")
        .attr("data-team-node", &team.id)
        .attr("data-team-path", &team.path)
        .around(&parts)
}

impl TeamGraphCall {
    pub fn run(self) -> String {
        let palette = self.theme.palette();
        if self.teams.is_empty() {
            return self.render_empty(palette);
        }
        let graph = Graph::new(&self.teams, &self.dependencies);
        let names = team_display_names(&self.teams);
        let placement = place_teams(&self.teams, &names, &graph);
        let curves = self.route(&graph, &placement.corners);

        // A curve may leave the cards, so the canvas is made to hold the curves too.
        let mut extent = Extent {
            left: 0.0,
            top: 0.0,
            right: placement.width,
            bottom: placement.height,
        };
        for point in curves.iter().flat_map(|(_, curve)| curve.0) {
            extent.left = extent.left.min(point.x - PADDING);
            extent.top = extent.top.min(point.y - PADDING);
            extent.right = extent.right.max(point.x + PADDING);
            extent.bottom = extent.bottom.max(point.y + PADDING);
        }
        let footer = self.footer();
        let footer_top = extent.bottom + PADDING / 4.0;
        for line in &footer {
            let width = PADDING * 2.0 + text_width(line, FOOTER_FONT_SIZE);
            extent.right = extent.right.max(extent.left + width);
        }
        if !footer.is_empty() {
            extent.bottom += footer.len() as f64 * FOOTER_LINE_H + PADDING / 2.0;
        }

        let background = Element::new("rect")
            .at("x", extent.left)
            .at("y", extent.top);
        let mut parts = vec![extent.fill(background, palette), render_defs(palette)];
        let edges = curves.iter();
        parts.extend(edges.map(|(dependency, curve)| render_edge(dependency, curve, palette)));
        let cards = placement.cards.iter();
        parts.extend(cards.map(|&(team, name, corner)| render_team(team, name, corner, palette)));
        parts.extend(footer.iter().enumerate().map(|(at, line)| {
            let y = footer_top + at as f64 * FOOTER_LINE_H;
            let x = extent.left + PADDING;
            let text = text_at(x, y).attr("dy", DY_CENTER);
            in_font(text, palette.text_subtle, FOOTER_FONT_SIZE).text(line)
        }));
        extent.svg().around(&parts)
    }

    fn render_empty(&self, palette: &Palette) -> String {
        let message = self.empty_labels.org_no_teams();
        let width = PADDING * 2.0 + text_width(message, LABEL_FONT_SIZE);
        let extent = Extent {
            left: 0.0,
            top: 0.0,
            right: width.max(320.0),
            bottom: 100.0,
        };
        // Unlike that of a graph, this background is written without its corner.
        let background = extent.fill(Element::new("rect"), palette);
        let label = text_at(extent.right / 2.0, 50.0).attr("text-anchor", "middle");
        let label = in_font(label, palette.empty_state_text, LABEL_FONT_SIZE).text(message);
        extent.svg().around(&[background, label])
    }

    /// The curve of each dependency between two teams there are.
    fn route(&self, graph: &Graph, corners: &[Point]) -> Vec<(&Dependency, Curve)> {
        let mut ranks: HashMap<(usize, usize), usize> = HashMap::new();
        let ends = graph.ends.iter();
        let routed = self
            .dependencies
            .iter()
            .zip(ends)
            .filter_map(|(dep, &ends)| {
                let (from, to) = (*corners.get(ends.0)?, *corners.get(ends.1)?);
                let rank = ranks.entry(ends).or_default();
                let curve = edge_curve(from, to, *rank);
                *rank += 1;
                Some((dep, curve))
            });
        routed.collect()
    }

    /// What the graph cannot show.
    fn footer(&self) -> Vec<String> {
        let labels = &self.empty_labels;
        let none = self.dependencies.is_empty();
        let none = none.then(|| labels.team_dependency_none().to_string());
        let unowned = (self.unowned > 0).then(|| labels.team_dependency_unowned(self.unowned));
        let overlaps = (self.overlaps > 0).then(|| labels.team_dependency_overlap(self.overlaps));
        [none, unowned, overlaps].into_iter().flatten().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn graph(teams: &[&str], dependencies: &[(&str, &str)]) -> Graph {
        let teams: Vec<Team> = teams
            .iter()
            .map(|&id| Team {
                id: id.into(),
                label: None,
                path: id.into(),
            })
            .collect();
        let dependencies: Vec<Dependency> = dependencies
            .iter()
            .map(|&(from, to)| Dependency {
                from_team: from.into(),
                to_team: to.into(),
                from_team_path: from.into(),
                to_team_path: to.into(),
                kind: "sync".into(),
                relation: "cross-team".into(),
                via: Vec::new(),
            })
            .collect();
        Graph::new(&teams, &dependencies)
    }

    #[test]
    fn the_first_declared_team_is_the_start_of_a_cycle() {
        let edges = [("b", "a"), ("a", "b"), ("b", "b")];
        assert_eq!(
            graph(&["a", "b"], &edges).find_back_edges(),
            [true, false, true]
        );
        assert_eq!(graph(&["a", "b"], &edges).assign_layers(), [0, 1]);
        assert_eq!(graph(&["b", "a"], &edges).assign_layers(), [0, 1]);
    }

    /// A path no team has is on the way of the search and has no column.
    #[test]
    fn a_cycle_may_go_through_an_unknown_team() {
        let graph = graph(&["a", "b"], &[("a", "x"), ("x", "b"), ("b", "a")]);
        assert_eq!(graph.find_back_edges(), [false, false, true]);
        assert_eq!(graph.assign_layers(), [0, 0]);
    }

    #[test]
    fn a_team_is_right_of_the_longest_way_to_it() {
        let edges = [("a", "c"), ("b", "c"), ("a", "b")];
        assert_eq!(graph(&["c", "b", "a"], &edges).assign_layers(), [2, 1, 0]);
    }

    #[test]
    fn a_name_that_does_not_fit_has_its_path_below_it() {
        let name = |full: &str, path: Option<&str>| TeamDisplayName {
            full: full.into(),
            name: "Web".into(),
            path: path.map(String::from),
        };
        let long = "a team with a name that is long";
        let lines = |name: &TeamDisplayName| card_lines(name).0.len();
        assert_eq!(lines(&name("A.T", Some("A.T"))), 1);
        assert_eq!(lines(&name(long, None)), 1);
        let name = name(long, Some("Acme.Platform"));
        let (lines, title) = card_lines(&name);
        assert_eq!(lines[0], ("Web".into(), LABEL_FONT_SIZE));
        assert_eq!(lines[1], ("Acme.Platform".into(), SUBLABEL_FONT_SIZE));
        assert_eq!(title, Some(long));
    }

    #[test]
    fn an_edge_past_a_column_goes_below_and_one_back_above() {
        let at = |x: f64| Point { x, y: 100.0 };
        let next = edge_curve(at(0.0), at(NODE_W + H_GAP), 0);
        assert_eq!(next.path(), "M 168 126 C 212 126, 212 126, 256 126");
        let far = edge_curve(at(0.0), at(2.0 * (NODE_W + H_GAP)), 1);
        assert_eq!(far.path(), "M 84 152 C 84 242, 596 242, 596 152");
        let back = edge_curve(at(NODE_W + H_GAP), at(0.0), 0);
        assert_eq!(back.path(), "M 340 100 C 340 24, 84 24, 84 100");
    }
}
