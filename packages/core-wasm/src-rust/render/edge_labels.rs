//! Places the edge labels of a canvas (`buildLabelInputs` of `label-placement.ts`,
//! and the label part of `edge-layer.ts`).

use super::container_frame::frame_borders_of;
use super::edge_label_anchor::label_anchor_with_segment;
use super::edge_label_disclosure::canvas_label;
use super::edge_line_key::resolved_edge_style;
use super::geometry::{Point, Rect};
use super::label_placement::{
    EdgeLine, LabelInput, LabelPlacementInput, LabelPlacementOptions, LabelPlacements,
    resolve_label_placements,
};
use super::layout_types::{ContainerRect, LayoutEdge, Nodes};
use super::resolved_styles::{LabelDisplay, ResolvedStyles};
use super::text_measure::estimate_text_width;

/// The width of a character of an edge label by its font size.
const EDGE_LABEL_CHAR_WIDTH_RATIO: f64 = 0.6;

/// What the labels of a canvas are placed on.
#[derive(Clone, Copy)]
pub struct LabelledCanvas<'a> {
    pub nodes: &'a Nodes,
    pub edges: &'a [LayoutEdge],
    pub containers: &'a [ContainerRect],
}

/// A label the canvas leaves off because no seat is clear.
#[derive(Clone, Copy, Debug)]
pub struct WithheldLabel {
    pub anchor: Point,
    pub width: f64,
    pub height: f64,
}

/// The labels left off, but those of the edges the routing does not lay out.
pub fn withheld_labels_of(canvas: LabelledCanvas, styles: &ResolvedStyles) -> Vec<WithheldLabel> {
    let (labels, placements) = place_labels(canvas, styles);
    let withheld = labels.iter().filter(|label| {
        let edge = &canvas.edges[label.index as usize];
        placements.deferred.contains(&label.index) && !edge.ghost && !edge.cyclic
    });
    // Not from the corners of the box: their difference may be off in the last bit,
    // and the room for a label is rounded up.
    let as_drawn = |label: &LabelInput| WithheldLabel {
        anchor: label.anchor,
        width: label.width + 4.0,
        height: label.font_size + 4.0,
    };
    withheld.map(as_drawn).collect()
}

/// The boxes of the labels the canvas draws.
pub fn drawn_label_boxes_of(canvas: LabelledCanvas, styles: &ResolvedStyles) -> Vec<Rect> {
    let (labels, placements) = place_labels(canvas, styles);
    let drawn = labels
        .iter()
        .filter(|label| !placements.deferred.contains(&label.index));
    let box_of = |label: &LabelInput| {
        let seat = placements.moved.get(&label.index);
        Rect::from(label.box_at(*seat.unwrap_or(&label.anchor)))
    };
    drawn.map(box_of).collect()
}

pub fn place_labels(
    canvas: LabelledCanvas,
    styles: &ResolvedStyles,
) -> (Vec<LabelInput>, LabelPlacements) {
    let input = build_label_inputs(canvas, styles);
    let placements = resolve_label_placements(&input);
    (input.labels, placements)
}

fn build_label_inputs(canvas: LabelledCanvas, styles: &ResolvedStyles) -> LabelPlacementInput {
    let mut labels = Vec::new();
    let mut edge_lines = Vec::new();
    let mut cyclic_lines = Vec::new();
    let mut ghost_lines = Vec::new();
    for (index, edge) in canvas.edges.iter().enumerate() {
        let style = resolved_edge_style(styles, edge);
        let points = edge.path();
        let place = label_anchor_with_segment(edge, &points, style);
        let line = EdgeLine::new(index, points, style.stroke_width);
        let (own_index, lines) = match (edge.ghost, edge.cyclic) {
            (true, _) => (line.index, &mut ghost_lines),
            (false, true) => (line.index, &mut cyclic_lines),
            (false, false) => (line.index, &mut edge_lines),
        };
        lines.push(line);

        let Some(drawn) = canvas_label(edge, style, place.dir) else {
            continue;
        };
        // The labels of these edges are drawn where they are, but for one that may
        // be left off: that takes a look at what it lands on.
        let is_peripheral = edge.ghost || edge.cyclic;
        let is_deferrable = drawn.display == LabelDisplay::Auto;
        if drawn.display == LabelDisplay::Hover || (is_peripheral && !is_deferrable) {
            continue;
        }
        let char_width = style.font_size * EDGE_LABEL_CHAR_WIDTH_RATIO;
        let cue = drawn.cue.as_deref().unwrap_or_default();
        labels.push(LabelInput {
            index: own_index,
            anchor: place.anchor,
            dir: place.dir,
            width: estimate_text_width(cue, char_width)
                + estimate_text_width(&drawn.text, char_width),
            font_size: style.font_size,
            eligible: style.has_default_label_place(),
            deferrable: is_deferrable,
            late: edge.ghost,
        });
    }
    // The line of a cycle is in the way of a label that may be left off, whichever
    // edge's it is.
    if labels.iter().any(|label| label.deferrable) {
        edge_lines.append(&mut cyclic_lines);
        edge_lines.sort_by_key(|line| line.index);
    }
    LabelPlacementInput {
        labels,
        node_rects: canvas
            .nodes
            .values()
            .map(|node| node.rect.bounds())
            .collect(),
        edge_lines,
        frames: frame_borders_of(canvas.containers, styles),
        options: LabelPlacementOptions {
            ghost_lines,
            ..LabelPlacementOptions::default()
        },
    }
}
