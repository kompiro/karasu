//! Draws an edge with its label (the drawing part of `edge-routing.ts`).

use serde::Serialize;
use serde_json::Value;

use super::crossing_marks::HopMark;
use super::crossing_marks_svg::points_text;
use super::edge_label_anchor::label_anchor_with_segment;
use super::edge_label_disclosure::canvas_label;
use super::facet_overlay::Facets;
use super::geometry::{EPS, Point, point_pairs};
use super::layout_types::LayoutEdge;
use super::resolved_styles::{EdgeStyle, LabelDisplay};
use super::svg_builder::{Element, escape_xml, px};
use super::svg_number::{coordinate, number};

/// The invisible line around an edge that the pointer meets.
const HIT_WIDTH: f64 = 14.0;
/// How far each selected facet of an edge is seen beside its line.
const CASING_WIDTH: f64 = 3.0;
/// From the anchor of a label to its baseline.
const LABEL_RISE: f64 = 6.0;
const DASHED: &str = "8 4";

/// An edge and what the canvas says about it.
pub struct EdgeLook<'a> {
    pub edge: &'a LayoutEdge,
    pub style: &'a EdgeStyle,
    pub diff_state: Option<&'a str>,
    pub facets: Facets<'a>,
    /// The hops the edge makes over others.
    pub hops: Vec<&'a HopMark>,
    /// Where the label was moved to, if it was.
    pub label_seat: Option<Point>,
    /// Whether there was no clear seat for the label.
    pub is_label_deferred: bool,
    /// The number the edge's marks know it by.
    pub mark_index: Option<usize>,
}

pub fn render_edge(look: &EdgeLook) -> String {
    let &EdgeLook { edge, style, .. } = look;
    let points = edge.path();
    let hit_line = plain_line(&points)
        .attr("stroke", "transparent")
        .attr("stroke-width", HIT_WIDTH)
        .attr("stroke-linecap", "butt")
        .attr("class", "krs-edge__hitline");
    let mut parts = vec![hit_line.empty()];

    let gapped = (!look.hops.is_empty()).then(|| gapped_stroke_path(&points, &look.hops));
    let line = || match &gapped {
        Some(path) => Element::new("path").attr("d", path).attr("fill", "none"),
        None => plain_line(&points),
    };
    parts.extend(render_facet_casings(&look.facets, style.stroke_width, line));
    let dashes = match style.stroke_style.as_str() {
        "dashed" => Some(DASHED),
        "dotted" => Some("2 2"),
        // Against the direction of the groups, unless the author said how to draw it.
        _ => (edge.group_backward == Some(true)).then_some(DASHED),
    };
    let stroke = line()
        .attr("stroke", &style.color)
        .attr("stroke-width", style.stroke_width)
        .attr("stroke-dasharray", dashes)
        .attr("marker-end", format!("url(#{})", arrow_marker_id(style)))
        .attr("class", edge.cyclic.then_some("krs-edge--cyclic"));
    parts.push(stroke.empty());

    let withheld = render_label(look, &points, &mut parts);
    let detail = &edge.detail;
    let label = detail.label.as_ref().filter(|label| !label.is_empty());
    let is_authored = !detail.synthetic_label;
    // Only an edge with an id of its own can be named in a style sheet.
    let class = match detail.canonical_id {
        Some(_) => "krs-edge krs-edge--interactive",
        None => "krs-edge",
    };
    Element::new("g")
        .attr("data-edge-from", &edge.from)
        .attr("data-edge-to", &edge.to)
        .attr("data-edge-kind", edge.kind.as_ref())
        .attr("data-edge-canonical-id", detail.canonical_id.as_ref())
        .attr("data-edge-index", look.mark_index)
        .attr("data-edge-label", label.filter(|_| is_authored))
        .attr("data-edge-label-withheld", withheld)
        .attr("data-edge-description", detail.description.as_ref())
        .attr(
            "data-edge-links",
            detail.links.as_deref().and_then(links_json),
        )
        .attr("data-facet-member", look.facets.members())
        .attr("data-diff-state", look.diff_state)
        .attr("class", class)
        .around(&parts)
}

/// Adds the label to the parts of its edge. The answer is why the canvas shows less
/// than the author wrote; the whole text is then the title of the edge.
fn render_label(
    look: &EdgeLook,
    points: &[Point],
    parts: &mut Vec<String>,
) -> Option<&'static str> {
    let &EdgeLook { edge, style, .. } = look;
    let place = label_anchor_with_segment(edge, points, style);
    let label = canvas_label(edge, style, place.dir)?;
    let is_hidden = label.display == LabelDisplay::Hover || look.is_label_deferred;
    let withheld = match (is_hidden, label.is_truncated) {
        (true, _) => Some("deferred"),
        (false, true) => Some("truncated"),
        (false, false) => None,
    };
    if let (Some(_), Some(written)) = (withheld, &edge.detail.label) {
        parts.insert(0, Element::new("title").text(written));
    }
    if is_hidden {
        return withheld;
    }
    let anchor = look.label_seat.unwrap_or(place.anchor);
    let text = Element::new("text")
        .at("x", anchor.x)
        .at("y", anchor.y - LABEL_RISE)
        .attr("text-anchor", "middle")
        .attr("fill", &style.color)
        .attr("font-size", px(style.font_size))
        .attr("font-family", "sans-serif");
    let text = match &label.cue {
        // On its own, so that a reader of the text can leave it out.
        Some(cue) => {
            let cue = Element::new("tspan")
                .attr("class", "krs-edge__cue")
                .text(cue);
            text.holding(&(cue + &escape_xml(&label.text)))
        }
        None => text.text(&label.text),
    };
    let domain_edges = edge.detail.domain_edges.as_ref();
    parts.push(match domain_edges.filter(|edges| !edges.is_empty()) {
        Some(edges) => {
            let hit_box = Element::new("rect")
                .attr("class", "krs-edge__label-hit")
                .at("x", anchor.x - 60.0)
                .at("y", anchor.y - 20.0)
                .at("width", 120.0)
                .at("height", 18.0)
                .attr("fill", "transparent")
                .attr("pointer-events", "all");
            Element::new("g")
                .attr("data-domain-edges", json(edges))
                .attr("style", "cursor:pointer")
                .around(&[hit_box.empty(), text])
        }
        None => text,
    });
    withheld
}

fn plain_line(points: &[Point]) -> Element {
    match points {
        [from, to] => Element::new("line")
            .at("x1", from.x)
            .at("y1", from.y)
            .at("x2", to.x)
            .at("y2", to.y),
        _ => Element::new("polyline")
            .attr("points", points_text(points))
            .attr("fill", "none"),
    }
}

/// A wider line below the edge for each selected facet it has, the widest first.
/// Their colours are in `style`, which the style sheet of a comparison does not
/// override as it does an attribute.
fn render_facet_casings(
    facets: &Facets,
    stroke_width: f64,
    line: impl Fn() -> Element,
) -> Vec<String> {
    let casing = |(at, id, color): (usize, &str, &str)| {
        let width = number(stroke_width + 2.0 * (at + 1) as f64 * CASING_WIDTH);
        line()
            .attr(
                "style",
                format!("stroke:{color};stroke-width:{width};stroke-dasharray:none"),
            )
            .attr("stroke-linecap", "butt")
            .attr("data-facet-casing", id)
            .empty()
    };
    let mut casings: Vec<String> = facets.colored().map(casing).collect();
    casings.reverse();
    casings
}

/// A part of a segment from 0 at its start to 1 at its end.
type Cut = (f64, f64);

/// The path of the line with a gap below each hop, which its arc bridges.
fn gapped_stroke_path(points: &[Point], hops: &[&HopMark]) -> String {
    let mut cuts: Vec<Vec<Cut>> = vec![Vec::new(); points.len()];
    for hop in hops {
        if let Some((segment, cut)) = cut_of(points, hop) {
            cuts[segment].push(cut);
        }
    }
    let text = |p: Point| format!("{} {}", coordinate(p.x), coordinate(p.y));
    let mut path = format!("M {}", text(points[0]));
    for ((from, to), cuts) in point_pairs(points).zip(&mut cuts) {
        cuts.sort_by(|a, b| a.0.total_cmp(&b.0));
        for &mut (start, end) in cuts {
            let (start, end) = (from.towards(to, start), from.towards(to, end));
            path += &format!(" L {} M {}", text(start), text(end));
        }
        path += &format!(" L {}", text(to));
    }
    path
}

/// The segment a hop is on, and what it covers of it.
fn cut_of(points: &[Point], hop: &HopMark) -> Option<(usize, Cut)> {
    let centre = Point { x: hop.x, y: hop.y };
    let is_on = |(from, to): (Point, Point)| {
        let Some(at) = place_along(from, to, centre) else {
            return false;
        };
        let nearest = from.towards(to, at);
        let (dx, dy) = (centre.x - nearest.x, centre.y - nearest.y);
        (-EPS..=1.0 + EPS).contains(&at) && dx * dx + dy * dy < 0.01
    };
    let segment = point_pairs(points).position(is_on)?;
    let (from, to) = (points[segment], points[segment + 1]);
    let [a, b] = hop.ends().map(|end| place_along(from, to, end));
    let (a, b) = (a?, b?);
    let (start, end) = (a.min(b).max(0.0), a.max(b).min(1.0));
    (end > start).then_some((segment, (start, end)))
}

/// The place of the point of a segment that is nearest to `point`; `None` for a
/// segment without length.
fn place_along(from: Point, to: Point, point: Point) -> Option<f64> {
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    let square = dx * dx + dy * dy;
    let along = (point.x - from.x) * dx + (point.y - from.y) * dy;
    (square >= 1e-9).then(|| along / square)
}

/// The id of the arrowhead of a line. It says what the arrowhead looks like: where
/// several canvases are in one document, equal ids then have equal arrowheads.
fn arrow_marker_id(style: &EdgeStyle) -> String {
    let word = |text: &str| -> String {
        let units = text.encode_utf16();
        let words = units.map(|unit| match u8::try_from(unit) {
            Ok(byte) if byte.is_ascii_alphanumeric() => char::from(byte).to_string(),
            _ => format!("_{unit:x}"),
        });
        words.collect()
    };
    let width = number(style.stroke_width);
    format!("arrow-{}-{}", word(&style.color), word(&width))
}

/// The arrowhead of a line, as large at any zoom of the line's width.
pub fn render_arrow_marker(style: &EdgeStyle) -> String {
    let size = 8.0 * style.stroke_width;
    let arrow = Element::new("path")
        .attr("d", "M 0 0 L 10 5 L 0 10 z")
        .attr("fill", &style.color);
    Element::new("marker")
        .attr("id", arrow_marker_id(style))
        .attr("viewBox", "0 0 10 10")
        .attr("refX", 10.0)
        .attr("refY", 5.0)
        .attr("markerUnits", "userSpaceOnUse")
        .attr("markerWidth", size)
        .attr("markerHeight", size)
        .attr("orient", "auto-start-reverse")
        .holding(&arrow.empty())
}

fn json(value: &impl Serialize) -> String {
    // Writing values that were read from JSON cannot fail.
    serde_json::to_string(value).unwrap_or_default()
}

/// The value of `data-edge-links`.
fn links_json(links: &[Value]) -> Option<String> {
    #[derive(Serialize)]
    struct Link<'a> {
        url: &'a Value,
        #[serde(skip_serializing_if = "Value::is_null")]
        label: &'a Value,
    }
    let links = links.iter().map(|link| Link {
        url: &link["url"],
        label: &link["label"],
    });
    let links: Vec<Link> = links.collect();
    (!links.is_empty()).then(|| json(&links))
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::p;
    use super::*;

    fn hop(x: f64, y: f64, angle: f64) -> HopMark {
        HopMark {
            x,
            y,
            half_width: 6.0,
            angle,
            edge: 0,
            ry: None,
        }
    }

    #[test]
    fn a_line_has_a_gap_below_each_hop() {
        let points = [p(0.0, 0.0), p(100.0, 0.0), p(100.0, 50.0)];
        let (far, near) = (hop(60.0, 0.0, 0.0), hop(3.0, 0.0, 0.0));
        let elsewhere = hop(60.0, 20.0, 0.0);
        assert_eq!(
            gapped_stroke_path(&points, &[&far, &near, &elsewhere]),
            "M 0 0 L 0 0 M 9 0 L 54 0 M 66 0 L 100 0 L 100 50"
        );
    }

    #[test]
    fn the_id_of_an_arrowhead_is_a_word() {
        let style = EdgeStyle {
            color: "#7a3".into(),
            stroke_width: 1.5,
            ..EdgeStyle::default()
        };
        assert_eq!(arrow_marker_id(&style), "arrow-_237a3-1_2e5");
    }
}
