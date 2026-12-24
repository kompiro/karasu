//! Draws the marks of a canvas (`crossing-marks-svg.ts`).

use std::collections::HashSet;

use super::crossing_marks::{
    CrossingMarks, HOP_RADIUS, HopMark, JUNCTION_CHIP_RADIUS, JunctionMark, TrunkBand,
    band_half_width,
};
use super::facet_overlay::FACET_DIM_OPACITY;
use super::geometry::Point;
use super::palette::Palette;
use super::resolved_styles::EdgeStyle;
use super::svg_builder::{Element, px};
use super::svg_number::coordinate;

const COUNT_FONT_SIZE: f64 = 10.0;
/// From the middle of a count to its baseline.
const COUNT_BASELINE: f64 = 3.5;
/// How far before the target a band ends, to leave the arrowheads free.
const BAND_ARROW_CLEARANCE: f64 = 12.0;
/// A stroke opacity: hover dims a band by its `opacity`.
const BAND_OPACITY: f64 = 0.4;

/// What a mark takes from its edge.
pub struct MarkedEdge<'a> {
    pub style: &'a EdgeStyle,
    /// Whether the facet overlay dims the edge.
    pub is_dimmed: bool,
    /// Whether the edge is the same in both compared revisions.
    pub is_unchanged: bool,
}

/// The edges some mark belongs to.
pub fn edges_with_marks(marks: Option<&CrossingMarks>) -> HashSet<usize> {
    let hops = marks.into_iter().flat_map(|marks| &marks.hops);
    let junctions = marks.into_iter().flat_map(|marks| &marks.junctions);
    let bands = marks.into_iter().flat_map(|marks| &marks.bands);
    hops.map(|hop| hop.edge)
        .chain(junctions.flat_map(|mark| mark.edges.iter().copied()))
        .chain(bands.flat_map(|band| band.edges.iter().copied()))
        .collect()
}

/// The end of a mark's element: it says which edges it belongs to, and is dimmed
/// where every one of them is.
struct Owners<'a> {
    edges: &'a [MarkedEdge<'a>],
    own: &'a [usize],
}

impl Owners<'_> {
    fn have(&self, test: fn(&MarkedEdge) -> bool) -> bool {
        !self.own.is_empty() && self.own.iter().all(|&edge| test(&self.edges[edge]))
    }

    fn label(&self, mark: Element) -> Element {
        let edges: Vec<String> = self.own.iter().map(usize::to_string).collect();
        let is_unchanged = self.have(|edge| edge.is_unchanged);
        mark.attr("data-edges", edges.join(" "))
            .attr("data-diff-state", is_unchanged.then_some("unchanged"))
    }

    fn dim(&self, mark: String) -> String {
        match self.have(|edge| edge.is_dimmed) {
            true => Element::new("g")
                .attr("opacity", FACET_DIM_OPACITY)
                .holding(&mark),
            false => mark,
        }
    }
}

/// The hops and the counts, which are above the edges.
pub fn render_crossing_marks(
    marks: &CrossingMarks,
    edges: &[MarkedEdge],
    palette: &Palette,
) -> String {
    // The hops of one edge that follow each other are one element. Others stay
    // apart: which of two hops is on top depends on their order.
    let runs = marks.hops.chunk_by(|a, b| a.edge == b.edge);
    let hops = runs.map(|run| render_hops(run, edges));
    let counts = marks.junctions.iter();
    let counts = counts.flat_map(|mark| render_junction(mark, edges, palette));
    let parts: Vec<String> = hops.chain(counts).collect();
    Element::new("g")
        .attr("class", "crossing-marks")
        .around(&parts)
}

fn render_hops(run: &[HopMark], edges: &[MarkedEdge]) -> String {
    let edge = run[0].edge;
    let owners = Owners {
        edges,
        own: &[edge],
    };
    let arcs: Vec<String> = run.iter().map(hop_arc).collect();
    let style = edges[edge].style;
    let path = Element::new("path")
        .attr("d", arcs.join(" "))
        .attr("fill", "none")
        .attr("stroke", &style.color)
        .attr("stroke-width", style.stroke_width);
    owners.dim(owners.label(path).empty())
}

fn hop_arc(hop: &HopMark) -> String {
    let [start, end] = hop
        .ends()
        .map(|p| format!("{} {}", coordinate(p.x), coordinate(p.y)));
    let radii = [hop.half_width, hop.ry.unwrap_or(HOP_RADIUS), hop.angle].map(coordinate);
    format!("M {start} A {} 0 1 {end}", radii.join(" "))
}

fn render_junction(mark: &JunctionMark, edges: &[MarkedEdge], palette: &Palette) -> [String; 2] {
    let owners = Owners {
        edges,
        own: &mark.edges,
    };
    let style = edges[mark.edge].style;
    let chip = Element::new("circle")
        .at("cx", mark.x)
        .at("cy", mark.y)
        .at("r", JUNCTION_CHIP_RADIUS)
        .attr("fill", palette.canvas_bg)
        .attr("stroke", &style.color)
        .attr("stroke-width", style.stroke_width);
    let count = Element::new("text")
        .at("x", mark.x)
        .at("y", mark.y + COUNT_BASELINE)
        .attr("text-anchor", "middle")
        .attr("fill", &style.color)
        .attr("font-size", px(COUNT_FONT_SIZE))
        .attr("font-family", "sans-serif");
    [
        owners.dim(owners.label(chip).empty()),
        owners.dim(owners.label(count).text(&mark.count.to_string())),
    ]
}

/// The bands, which are below the edges.
pub fn render_trunk_bands(bands: &[TrunkBand], edges: &[MarkedEdge]) -> String {
    let bands = bands.iter().map(|band| {
        let owners = Owners {
            edges,
            own: &band.edges,
        };
        let polyline = Element::new("polyline")
            .attr("points", points_text(&short_of_the_arrows(&band.points)))
            .attr("fill", "none")
            .attr("stroke", &edges[band.edge].style.color)
            .at("stroke-width", band_half_width(band.count) * 2.0)
            .attr("stroke-linejoin", "miter")
            .attr("stroke-opacity", BAND_OPACITY);
        owners.dim(owners.label(polyline).empty())
    });
    Element::new("g")
        .attr("class", "trunk-bands")
        .around(&bands.collect::<Vec<_>>())
}

pub fn points_text(points: &[Point]) -> String {
    let points = points.iter();
    let texts = points.map(|p| format!("{},{}", coordinate(p.x), coordinate(p.y)));
    texts.collect::<Vec<_>>().join(" ")
}

fn short_of_the_arrows(points: &[Point]) -> Vec<Point> {
    let mut points = points.to_vec();
    if let [.., from, to] = points.as_mut_slice() {
        let length = (to.x - from.x).hypot(to.y - from.y);
        if length > BAND_ARROW_CLEARANCE {
            *to = from.towards(*to, (length - BAND_ARROW_CLEARANCE) / length);
        }
    }
    points
}
