//! The cards of an organization, or of the team that was opened (`org-renderer.ts`,
//! with `renderIconCard` of `svg-builder.ts`).

use serde::Deserialize;

use super::badge::render_badge;
use super::empty_state_labels::EmptyStateLabels;
use super::geometry::{Point, Rect};
use super::icons::Icons;
use super::layout_constants::DisplayMode;
use super::legend_footer::{LegendOptions, build_legend_footer};
use super::node_text::{ICON_DESC_CHAR_WIDTH, ICON_DESC_MAX_WIDTH, ICON_LABEL_CHAR_WIDTH};
use super::org_card::{
    DiffStates, EMPTY_HEIGHT, OrgNodeStyles, contact_text, count_text, empty_text, is_set,
    render_canvas,
};
use super::palette::{Palette, Theme};
use super::resolved_styles::NodeStyle;
use super::svg_builder::{Element, escape_xml};
use super::svg_number::coordinate;
use super::text_measure::truncate_to_width;
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;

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

/// The arguments of `renderOrgView()`. The host has looked up what belongs to one
/// team and not to its id, which another team may have too.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrgCall {
    cards: Vec<OrgCard>,
    /// Whether the cards are those of a team, and not the teams of the top.
    is_focused: bool,
    styles: OrgNodeStyles,
    #[serde(default)]
    display_mode: DisplayMode,
    /// The anchors of the levels below, by the path of the team.
    child_level_links: Option<OrderedMap<String, String>>,
    #[serde(default)]
    diff: DiffStates,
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

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum OrgCard {
    Team(Team),
    Member(Member),
}

#[derive(Deserialize)]
struct Team {
    id: String,
    label: Option<String>,
    owns: Vec<Vec<String>>,
    children: Vec<ChildKind>,
    /// Organization first. A slice that was built by hand may have none.
    path: Option<Vec<String>>,
    /// Read in place of the states of the whole view.
    diff: Option<DiffStates>,
}

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum ChildKind {
    Team,
    Member,
}

#[derive(Deserialize)]
struct Member {
    id: String,
    label: Option<String>,
    description: Option<String>,
    slack: Option<String>,
    github: Option<String>,
    path: Option<Vec<String>>,
}

impl Team {
    /// How many are in the team, or an empty text where nobody is.
    fn count_text(&self) -> String {
        let count = |kind| self.children.iter().filter(|&&own| own == kind).count();
        let members = count_text(count(ChildKind::Member), "member");
        let teams = count_text(count(ChildKind::Team), "sub-team");
        let parts: Vec<String> = members.into_iter().chain(teams).collect();
        parts.join(" · ")
    }
}

impl OrgCard {
    fn id(&self) -> &str {
        match self {
            Self::Team(Team { id, .. }) | Self::Member(Member { id, .. }) => id,
        }
    }

    fn path(&self) -> Option<&[String]> {
        let (Self::Team(Team { path, .. }) | Self::Member(Member { path, .. })) = self;
        path.as_deref()
    }

    fn name(&self) -> &str {
        let (Self::Team(Team { label, .. }) | Self::Member(Member { label, .. })) = self;
        label.as_deref().unwrap_or(self.id())
    }

    /// The second text of an icon card.
    fn icon_description(&self) -> String {
        match self {
            Self::Team(team) => team.count_text(),
            Self::Member(member) => {
                let contact = contact_text(&member.slack, &member.github);
                match is_set(&member.description) {
                    Some(description) if contact.is_empty() => description.to_string(),
                    _ => contact,
                }
            }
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

fn name_text(card: &OrgCard, style: &NodeStyle) -> String {
    Element::new("text")
        .at("x", CARD_WIDTH / 2.0)
        .at("y", HEADER_HEIGHT)
        .attr("fill", &style.color)
        .attr("font-family", &style.font_family)
        .attr("font-size", style.font_size)
        .attr("font-weight", &style.font_weight)
        .attr("text-anchor", "middle")
        .text(card.name())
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
        let palette = self.theme.palette();
        let is_icon = self.display_mode == DisplayMode::Icon;
        let card_width = if is_icon { ICON_CARD_WIDTH } else { CARD_WIDTH };
        if self.cards.is_empty() {
            return self.render_empty(card_width, palette);
        }
        let heights = self.cards.iter().map(|card| match is_icon {
            true if card.icon_description().is_empty() => ICON_CARD_HEIGHT_SHORT,
            true => ICON_CARD_HEIGHT_LONG,
            false => CARD_HEIGHT,
        });
        let heights: Vec<f64> = heights.collect();
        let mut grid = grid_layout(card_width, &heights);
        let places = grid.places.iter().zip(&heights);
        let cards = self.cards.iter().zip(places);
        let mut parts: Vec<String> = cards
            .map(|(card, (&at, &height))| {
                let path_id = card.path().map(node_path_ref_id);
                let style = self.styles.of(card.id(), path_id.as_deref());
                let content = match card {
                    _ if is_icon => self.icon_content(card, style, height, palette),
                    OrgCard::Team(team) => self.team_content(card, team, style, palette),
                    OrgCard::Member(member) => member_content(card, member, style),
                };
                self.render_card(card, path_id.as_deref(), at, &content)
            })
            .collect();

        // TypeScript has a legend here only: not below the top, and not with icons.
        if !self.is_focused && !is_icon {
            let footer = build_legend_footer(&self.legend, None, grid.width, palette);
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
        let (width, text) = match self.is_focused {
            true => (card_width + PADDING * 2.0, "No members"),
            false => (200.0, self.empty_labels.org_no_teams()),
        };
        let text = empty_text(width, "sans-serif", palette).text(text);
        render_canvas(width, EMPTY_HEIGHT, palette, vec![text])
    }

    /// Puts a card in its place, and in a link where there is a level below it.
    fn render_card(
        &self,
        card: &OrgCard,
        path_id: Option<&str>,
        at: Point,
        content: &[String],
    ) -> String {
        let place = format!("translate({},{})", coordinate(at.x), coordinate(at.y));
        // This id is escaped twice, as in TypeScript.
        let group = Element::new("g")
            .attr("transform", place)
            .attr("data-node-id", escape_xml(card.id()))
            .attr("data-node-path", path_id);
        let OrgCard::Team(team) = card else {
            let state = self.diff.of_node(card.id());
            return group.attr("data-diff-state", state).around(content);
        };
        let has_children = (!team.children.is_empty()).then_some("true");
        let state = self.diff_of(team).of_node(&team.id);
        let group = group
            .attr("data-has-children", has_children)
            .attr("data-diff-state", state)
            .attr("style", "cursor: pointer")
            .around(content);
        let links = self.child_level_links.as_ref();
        let link = links.and_then(|links| links.get(path_id.unwrap_or(&team.id)));
        match link.filter(|link| !link.is_empty()) {
            Some(link) => {
                let anchor = Element::new("a").attr("href", format!("#{link}"));
                anchor.holding(&group)
            }
            None => group,
        }
    }

    fn diff_of<'a>(&'a self, team: &'a Team) -> &'a DiffStates {
        team.diff.as_ref().unwrap_or(&self.diff)
    }

    fn team_content(
        &self,
        card: &OrgCard,
        team: &Team,
        style: &NodeStyle,
        palette: &Palette,
    ) -> Vec<String> {
        let mut parts = vec![
            card_background(style, CARD_WIDTH, CARD_HEIGHT),
            name_text(card, style),
        ];
        parts.extend(render_badge(style, &team.id, CARD_WIDTH, palette));

        let count = team.count_text();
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
            let state = self.diff_of(team).of_owned(&team.id, &reference);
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
            parts.push(detail_text(style, CARD_HEIGHT - 14.0).text(&count));
        }
        parts
    }

    fn icon_content(
        &self,
        card: &OrgCard,
        style: &NodeStyle,
        height: f64,
        palette: &Palette,
    ) -> Vec<String> {
        let (icon, badge) = match card {
            OrgCard::Team(team) => (
                "team",
                render_badge(style, &team.id, ICON_CARD_WIDTH, palette),
            ),
            OrgCard::Member(_) => ("member", None),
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
        let name = truncate_to_width(card.name(), ICON_LABEL_MAX_WIDTH, ICON_LABEL_CHAR_WIDTH);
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

fn member_content(card: &OrgCard, member: &Member, style: &NodeStyle) -> Vec<String> {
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

    /// Two teams have one id, and what the host found for each stays with its card.
    #[test]
    fn teams_of_one_id_keep_their_own_path_state_and_link() {
        let style = |fill: &str| {
            format!(
                r#"{{"backgroundColor":"{fill}","color":"","borderColor":"","borderWidth":1,
            "borderStyle":"","borderRadius":0,"fontSize":13,"fontWeight":"","fontFamily":"",
            "opacity":1,"shape":"box"}}"#
            )
        };
        let team = |org: &str, state: &str| {
            format!(
                r#"{{"kind":"team","id":"web","owns":[["a.b"]],"children":[],"path":["{org}","web"],
                "diff":{{"nodeDiffState":[["web","{state}"]]}}}}"#
            )
        };
        let call = format!(
            r#"{{"cards":[{},{}],"isFocused":false,
            "styles":{{"nodes":[["web",{}]],"orgNodesByPath":[["A.web",{}]],
                "defaultNodeStyle":{}}},
            "diff":{{"edgeDiffState":[["web#owns#\"a.b\"","unchanged"]]}},
            "childLevelLinks":[["B.web","b"],["web","none"]]}}"#,
            team("A", "added"),
            team("B", "removed"),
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
