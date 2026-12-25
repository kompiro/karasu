//! The cards of an organization, or of the team that was opened (`org-renderer.ts`,
//! with `renderIconCard` of `svg-builder.ts`).

use serde::Deserialize;

use super::badge::render_badge;
use super::empty_state_labels::EmptyStateLabels;
use super::geometry::{Point, Rect};
use super::icons::Icons;
use super::layout_constants::DisplayMode;
use super::layout_options::RenderOptions;
use super::legend_footer::{LegendOptions, build_legend_footer};
use super::node_text::{ICON_DESC_CHAR_WIDTH, ICON_DESC_MAX_WIDTH, ICON_LABEL_CHAR_WIDTH};
use super::org_card::{
    DiffStates, EMPTY_HEIGHT, OrgNodeStyles, OrgStyles, contact_text, count_text, empty_text,
    is_set, render_canvas,
};
use super::palette::{Palette, Theme};
use super::resolved_styles::NodeStyle;
use super::svg_builder::{Element, escape_xml};
use super::svg_number::coordinate;
use super::text_measure::truncate_to_width;
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::view::org_model::{OrgModel, OrgNode, OrgNodeAt, OrgNodeKind};
use crate::view::org_view_extract::OrgViewSlice;

const CARD_WIDTH: f64 = 220.0;
const CARD_HEIGHT: f64 = 120.0;
const CARD_GAP: f64 = 20.0;
const CARDS_PER_ROW: usize = 3;
const PADDING: f64 = 40.0;
const HEADER_HEIGHT: f64 = 36.0;
const LINE_HEIGHT: f64 = 16.0;
/// How much of a member's description is shown, in UTF-16 units.
const DESCRIPTION_UNITS: usize = 40;

const ICON_CARD_WIDTH: f64 = 160.0;
const ICON_CARD_HEIGHT_SHORT: f64 = 56.0;
const ICON_CARD_HEIGHT_LONG: f64 = 100.0;
/// Less than an icon card of the system view has.
const ICON_LABEL_MAX_WIDTH: f64 = 116.0;

/// The arguments of `renderOrgView()`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrgCall {
    /// With the teams and members of the slice, and what is right in them.
    org: OrgModel,
    slice: OrgViewSlice,
    styles: OrgNodeStyles,
    #[serde(default)]
    display_mode: DisplayMode,
    /// The anchors of the levels below, by the path of the team.
    child_level_links: Option<OrderedMap<String, String>>,
    #[serde(default)]
    diff: DiffStates,
    /// The states of single teams, read in place of those of the whole view.
    #[serde(default)]
    team_diffs: OrderedMap<OrgNodeAt, DiffStates>,
    #[serde(default)]
    empty_labels: EmptyStateLabels,
    #[serde(default)]
    legend: LegendOptions,
    /// Those a host registered, beside the built-in ones.
    #[serde(default)]
    icons: Icons,
    #[serde(default)]
    theme: Theme,
}

/// A page of the organization view, with what it is drawn from.
pub struct OrgPage<'a> {
    pub org: &'a OrgModel,
    pub slice: &'a OrgViewSlice,
    pub styles: OrgStyles<'a>,
    pub icons: &'a Icons,
    pub display_mode: DisplayMode,
    /// Read for its links, labels, legend and theme.
    pub options: &'a RenderOptions,
    pub diff: &'a DiffStates,
    pub team_diffs: &'a OrderedMap<OrgNodeAt, DiffStates>,
}

/// A team or a member as this page shows it.
struct Card<'a> {
    node: &'a OrgNode,
    path_id: Option<String>,
    diff: &'a DiffStates,
    /// How many are in the team, or an empty text where nobody is.
    count_text: String,
}

impl<'a> Card<'a> {
    fn new(page: &OrgPage<'a>, at: OrgNodeAt) -> Self {
        let count = |kind| page.org.children_of_kind(at, kind).count();
        let members = count_text(count(OrgNodeKind::Member), "member");
        let teams = count_text(count(OrgNodeKind::Team), "sub-team");
        let parts: Vec<String> = members.into_iter().chain(teams).collect();
        let path = page.slice.path_of(page.org, at);
        Self {
            node: &page.org[at],
            path_id: path.map(|path| node_path_ref_id(&path)),
            diff: page.team_diffs.get(&at).unwrap_or(page.diff),
            count_text: parts.join(" · "),
        }
    }

    /// The second text of an icon card.
    fn icon_description(&self) -> String {
        if self.node.kind == OrgNodeKind::Team {
            return self.count_text.clone();
        }
        let contact = contact_text(&self.node.slack, &self.node.github);
        match is_set(&self.node.description) {
            Some(description) if contact.is_empty() => description.to_string(),
            _ => contact,
        }
    }
}

/// Where the cards go: in rows, each as high as its highest card.
struct Grid {
    places: Vec<Point>,
    width: f64,
    height: f64,
}

fn grid_layout(card_width: f64, heights: &[f64]) -> Grid {
    let step = card_width + CARD_GAP;
    let mut places = Vec::with_capacity(heights.len());
    let mut y = PADDING;
    for row in heights.chunks(CARDS_PER_ROW) {
        places.extend((0..row.len()).map(|column| Point {
            x: PADDING + column as f64 * step,
            y,
        }));
        y += row.iter().copied().fold(0.0, f64::max) + CARD_GAP;
    }
    Grid {
        places,
        width: heights.len().min(CARDS_PER_ROW) as f64 * step - CARD_GAP + PADDING * 2.0,
        height: y - CARD_GAP + PADDING,
    }
}

fn card_background(style: &NodeStyle, width: f64, height: f64) -> String {
    Element::new("rect")
        .at("width", width)
        .at("height", height)
        .attr("fill", &style.background_color)
        .attr("stroke", &style.border_color)
        .attr("stroke-width", style.border_width)
        .at("rx", 8.0)
        .empty()
}

fn name_text(card: &Card, style: &NodeStyle) -> String {
    Element::new("text")
        .at("x", CARD_WIDTH / 2.0)
        .at("y", HEADER_HEIGHT)
        .attr("fill", &style.color)
        .attr("font-family", &style.font_family)
        .attr("font-size", style.font_size)
        .attr("font-weight", &style.font_weight)
        .attr("text-anchor", "middle")
        .text(card.node.name())
}

/// The start of a text below the name.
fn detail_text(style: &NodeStyle, y: f64) -> Element {
    Element::new("text")
        .at("x", CARD_WIDTH / 2.0)
        .at("y", y)
        .attr("fill", &style.color)
        .attr("font-family", &style.font_family)
        .attr("font-size", (style.font_size - 2.0).max(10.0))
        .attr("opacity", 0.75)
        .attr("text-anchor", "middle")
}

/// The first units of a text, as `slice` of JavaScript. A character that is cut in
/// half becomes U+FFFD, which is what is left of it in a file.
fn first_units(text: &str, count: usize) -> String {
    let units: Vec<u16> = text.encode_utf16().take(count).collect();
    String::from_utf16_lossy(&units)
}

impl OrgCall {
    pub fn run(self) -> String {
        let options = RenderOptions {
            child_level_links: self.child_level_links,
            empty_labels: self.empty_labels,
            legend: self.legend,
            theme: self.theme,
            ..RenderOptions::default()
        };
        let page = OrgPage {
            org: &self.org,
            slice: &self.slice,
            styles: self.styles.view(),
            icons: &self.icons,
            display_mode: self.display_mode,
            options: &options,
            diff: &self.diff,
            team_diffs: &self.team_diffs,
        };
        page.render()
    }
}

impl OrgPage<'_> {
    pub fn render(&self) -> String {
        let palette = self.options.theme.palette();
        let is_icon = self.display_mode == DisplayMode::Icon;
        let card_width = if is_icon { ICON_CARD_WIDTH } else { CARD_WIDTH };
        let cards = self.slice.cards(self.org).iter();
        let cards: Vec<Card> = cards.map(|&at| Card::new(self, at)).collect();
        if cards.is_empty() {
            return self.render_empty(card_width, palette);
        }
        let heights = cards.iter().map(|card| match is_icon {
            true if card.icon_description().is_empty() => ICON_CARD_HEIGHT_SHORT,
            true => ICON_CARD_HEIGHT_LONG,
            false => CARD_HEIGHT,
        });
        let heights: Vec<f64> = heights.collect();
        let mut grid = grid_layout(card_width, &heights);
        let places = grid.places.iter().zip(&heights);
        let mut parts: Vec<String> = cards
            .iter()
            .zip(places)
            .map(|(card, (&at, &height))| {
                let style = self.styles.of(&card.node.id, card.path_id.as_deref());
                let content = match card.node.kind {
                    _ if is_icon => self.icon_content(card, style, height, palette),
                    OrgNodeKind::Team => team_content(card, style, palette),
                    OrgNodeKind::Member => member_content(card, style),
                };
                self.render_card(card, at, &content)
            })
            .collect();

        // TypeScript has a legend here only: not below the top, and not with icons.
        if self.slice.focused_team.is_none() && !is_icon {
            let footer = build_legend_footer(&self.options.legend, None, grid.width, palette);
            if let Some(footer) = footer {
                let place = format!("translate(0,{})", coordinate(grid.height));
                let group = Element::new("g").attr("transform", place);
                parts.push(group.holding(&footer.svg));
                grid.height += footer.height;
            }
        }
        render_canvas(grid.width, grid.height, palette, parts)
    }

    fn render_empty(&self, card_width: f64, palette: &Palette) -> String {
        let (width, text) = match self.slice.focused_team {
            Some(_) => (card_width + PADDING * 2.0, "No members"),
            None => (200.0, self.options.empty_labels.org_no_teams()),
        };
        let text = empty_text(width, "sans-serif", palette).text(text);
        render_canvas(width, EMPTY_HEIGHT, palette, vec![text])
    }

    /// Puts a card in its place, and in a link where there is a level below it.
    fn render_card(&self, card: &Card, at: Point, content: &[String]) -> String {
        let place = format!("translate({},{})", coordinate(at.x), coordinate(at.y));
        let Card { node, path_id, .. } = card;
        // This id is escaped twice, as in TypeScript.
        let group = Element::new("g")
            .attr("transform", place)
            .attr("data-node-id", escape_xml(&node.id))
            .attr("data-node-path", path_id.as_deref());
        if node.kind == OrgNodeKind::Member {
            let state = self.diff.of_node(&node.id);
            return group.attr("data-diff-state", state).around(content);
        }
        let has_children = (!node.children.is_empty()).then_some("true");
        let group = group
            .attr("data-has-children", has_children)
            .attr("data-diff-state", card.diff.of_node(&node.id))
            .attr("style", "cursor: pointer")
            .around(content);
        let links = self.options.child_level_links.as_ref();
        let link = links.and_then(|links| links.get(path_id.as_ref().unwrap_or(&node.id)));
        match link.filter(|link| !link.is_empty()) {
            Some(link) => {
                let anchor = Element::new("a").attr("href", format!("#{link}"));
                anchor.holding(&group)
            }
            None => group,
        }
    }

    fn icon_content(
        &self,
        card: &Card,
        style: &NodeStyle,
        height: f64,
        palette: &Palette,
    ) -> Vec<String> {
        let id = &card.node.id;
        let (icon, badge) = match card.node.kind {
            OrgNodeKind::Team => ("team", render_badge(style, id, ICON_CARD_WIDTH, palette)),
            OrgNodeKind::Member => ("member", None),
        };
        let corner = Rect::default();
        let mut parts = vec![card_background(style, ICON_CARD_WIDTH, height)];
        let icon = self.icons.get(icon);
        parts.extend(icon.and_then(|icon| icon.draw_pictogram(&corner, &style.color)));

        let text = |x: f64, y: f64, font_size: f64| {
            Element::new("text")
                .at("x", x)
                .at("y", y)
                .attr("fill", &style.color)
                .attr("font-family", &style.font_family)
                .attr("font-size", font_size)
        };
        let name = truncate_to_width(
            card.node.name(),
            ICON_LABEL_MAX_WIDTH,
            ICON_LABEL_CHAR_WIDTH,
        );
        let title = text(30.0, 19.0, 13.0)
            .attr("font-weight", &style.font_weight)
            .attr("text-anchor", "start");
        parts.push(title.text(&name));

        let description = card.icon_description();
        if !description.is_empty() {
            let shown = truncate_to_width(&description, ICON_DESC_MAX_WIDTH, ICON_DESC_CHAR_WIDTH);
            let text = text(8.0, 50.0, 11.0)
                .attr("opacity", 0.7)
                .attr("text-anchor", "start");
            parts.push(text.text(&shown));
        }
        parts.extend(badge);
        parts
    }
}

fn team_content(card: &Card, style: &NodeStyle, palette: &Palette) -> Vec<String> {
    let team = card.node;
    let mut parts = vec![
        card_background(style, CARD_WIDTH, CARD_HEIGHT),
        name_text(card, style),
    ];
    parts.extend(render_badge(style, &team.id, CARD_WIDTH, palette));

    let count = &card.count_text;
    // The line of what is left out would be drawn over the count.
    let max_shown = if team.owns.len() > 3 && !count.is_empty() {
        2
    } else {
        3
    };
    let shown = team.owns.len().min(max_shown);
    let line = |at: usize| HEADER_HEIGHT + 22.0 + at as f64 * LINE_HEIGHT;
    for (at, path) in team.owns[..shown].iter().enumerate() {
        let reference = node_path_ref_id(path);
        let state = card.diff.of_owned(&team.id, &reference);
        let text = detail_text(style, line(at)).text(&format!("→ {reference}"));
        let button = Element::new("g")
            .attr("data-owned-service-button", &reference)
            .attr("style", "cursor: pointer")
            .attr("pointer-events", "all")
            .attr("data-diff-state", state);
        parts.push(button.holding(&text));
    }
    if team.owns.len() > shown {
        // Takes the clicks, so that a miss between two buttons opens nothing.
        let area = Element::new("rect")
            .at("x", 0.0)
            .at("y", line(shown) - 12.0)
            .at("width", CARD_WIDTH)
            .at("height", LINE_HEIGHT)
            .attr("fill", "transparent")
            .attr("pointer-events", "all");
        let text = detail_text(style, line(shown))
            .attr("pointer-events", "none")
            .text(&format!("+{} more", team.owns.len() - shown));
        let group = Element::new("g").attr("data-noop", "true");
        parts.push(group.around(&[area.empty(), text]));
    }
    if !count.is_empty() {
        parts.push(detail_text(style, CARD_HEIGHT - 14.0).text(count));
    }
    parts
}

fn member_content(card: &Card, style: &NodeStyle) -> Vec<String> {
    let member = card.node;
    let mut parts = vec![
        card_background(style, CARD_WIDTH, CARD_HEIGHT),
        name_text(card, style),
    ];
    let contact = contact_text(&member.slack, &member.github);
    if !contact.is_empty() {
        parts.push(detail_text(style, HEADER_HEIGHT + 22.0).text(&contact));
    }
    if let Some(description) = is_set(&member.description) {
        let shown = first_units(description, DESCRIPTION_UNITS);
        parts.push(detail_text(style, CARD_HEIGHT - 14.0).text(&shown));
    }
    parts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_row_is_as_high_as_its_highest_card() {
        let grid = grid_layout(ICON_CARD_WIDTH, &[56.0, 100.0, 56.0, 56.0]);
        assert_eq!((grid.width, grid.height), (600.0, 256.0));
        let last = grid.places[3];
        assert_eq!((last.x, last.y), (40.0, 160.0));
        let single = grid_layout(CARD_WIDTH, &[CARD_HEIGHT]);
        assert_eq!((single.width, single.height), (300.0, 200.0));
    }

    #[test]
    fn a_text_is_cut_by_utf16_unit() {
        assert_eq!(first_units("a🐦b", 3), "a🐦");
        assert_eq!(first_units("a🐦b", 2), "a\u{fffd}");
    }

    /// Two teams have one id, and what each has stays with its card.
    #[test]
    fn teams_of_one_id_keep_their_own_path_state_and_link() {
        let style = |fill: &str| {
            format!(
                r#"{{"backgroundColor":"{fill}","color":"","borderColor":"","borderWidth":1,
            "borderStyle":"","borderRadius":0,"fontSize":13,"fontWeight":"","fontFamily":"",
            "opacity":1,"shape":"box"}}"#
            )
        };
        let team = r#"{"kind":"team","id":"web","owns":[["a.b"]]}"#;
        let call = format!(
            r#"{{"org":{{"organizations":[],"nodes":[{team},{team}]}},
            "slice":{{"teams":[0,1],"teamPaths":[[0,["A","web"]],[1,["B","web"]]]}},
            "teamDiffs":[[0,{{"nodeDiffState":[["web","added"]]}}],
                [1,{{"nodeDiffState":[["web","removed"]]}}]],
            "styles":{{"nodes":[["web",{}]],"orgNodesByPath":[["A.web",{}]],
                "defaultNodeStyle":{}}},
            "diff":{{"edgeDiffState":[["web#owns#\"a.b\"","unchanged"]]}},
            "childLevelLinks":[["B.web","b"],["web","none"]]}}"#,
            style("by-id"),
            style("by-path"),
            style("default"),
        );
        let svg = serde_json::from_str::<OrgCall>(&call).unwrap().run();
        assert!(svg.contains(r#"data-node-path="A.web" data-diff-state="added""#));
        assert!(svg.contains(r#"data-node-path="B.web" data-diff-state="removed""#));
        assert_eq!(svg.matches(r#"fill="by-path""#).count(), 1);
        assert_eq!(svg.matches(r#"fill="by-id""#).count(), 1);
        assert_eq!(svg.matches("<a ").count(), 1);
        assert!(svg.contains(r##"<a href="#b">"##));
        // A team with states of its own does not fall back to those of the view.
        assert!(!svg.contains("unchanged"));
    }
}
