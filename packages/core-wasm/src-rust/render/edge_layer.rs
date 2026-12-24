//! The edges of a canvas with their labels and marks (`renderEdgeLayer` of
//! `edge-layer.ts`).

use super::crossing_marks_svg::{
    MarkedEdge, edges_with_marks, render_crossing_marks, render_trunk_bands,
};
use super::edge_drawing::{EdgeLook, render_edge};
use super::edge_labels::place_labels;
use super::edge_line_key::resolved_edge_style;
use super::facet_overlay::{FACET_DIM_OPACITY, Facets};
use super::layout_types::{End, LayoutEdge};
use super::svg_builder::Element;
use super::svg_renderer::{Drawing, GHOST_OPACITY, is_dimmed_ghost};

pub fn render_edge_layer(drawing: &Drawing) -> Vec<String> {
    let canvas = drawing.canvas;
    let (_, placements) = place_labels(canvas.labelled(), drawing.options.styles);

    let marks = canvas.crossing_marks.as_ref();
    let mut hops = vec![Vec::new(); canvas.edges.len()];
    for hop in marks.into_iter().flat_map(|marks| &marks.hops) {
        hops[hop.edge].push(hop);
    }
    let marked = edges_with_marks(marks);

    let mut mark_edges = Vec::with_capacity(canvas.edges.len());
    let mut ghosts = Vec::new();
    let mut edges = Vec::new();
    for ((index, edge), hops) in canvas.edges.iter().enumerate().zip(hops) {
        let style = resolved_edge_style(drawing.options.styles, edge);
        let diff_state = diff_state_of(edge, drawing);
        let facet_ids = own_facets(edge, drawing);
        let facets = Facets {
            ids: &facet_ids,
            overlay: drawing.overlay(),
        };
        // An edge at a card of the selection is where that meets the rest.
        let is_dimmed = facets.is_dimmed()
            && [End::From, End::To]
                .iter()
                .all(|&end| end_facets(edge, end, drawing).is_dimmed());
        let label = index as i64;
        let look = EdgeLook {
            edge,
            style,
            diff_state,
            facets,
            hops,
            label_seat: placements.moved.get(&label).copied(),
            is_label_deferred: placements.deferred.contains(&label),
            mark_index: Some(index).filter(|index| marked.contains(index)),
        };
        let mut rendered = render_edge(&look);
        if is_dimmed {
            rendered = Element::new("g")
                .attr("opacity", FACET_DIM_OPACITY)
                .holding(&rendered);
        }
        match is_dimmed_ghost(edge.ghost, diff_state) {
            true => ghosts.push(rendered),
            false => edges.push(rendered),
        }
        mark_edges.push(MarkedEdge {
            style,
            is_dimmed,
            is_unchanged: diff_state == Some("unchanged"),
        });
    }

    let mut parts = Vec::new();
    if !ghosts.is_empty() {
        let group = Element::new("g").attr("class", "ghost-edges");
        parts.push(group.attr("opacity", GHOST_OPACITY).around(&ghosts));
    }
    if let Some(marks) = marks.filter(|marks| !marks.bands.is_empty()) {
        parts.push(render_trunk_bands(&marks.bands, &mark_edges));
    }
    parts.push(Element::new("g").attr("class", "edges").around(&edges));
    if let Some(marks) = marks.filter(|marks| !marks.hops.is_empty() || !marks.junctions.is_empty())
    {
        parts.push(render_crossing_marks(marks, &mark_edges, drawing.palette));
    }
    parts
}

/// The edge's own state where it has one: on the root of several systems two edges
/// may have one key. The state of an edge folded onto a stub is with the layout.
fn diff_state_of<'a>(edge: &'a LayoutEdge, drawing: &Drawing<'a>) -> Option<&'a str> {
    let folded = &drawing.canvas.folded_edge_diff_state;
    let given = drawing.options.render.edge_diff_state.as_ref();
    let state_of = |key: &String| folded.get(key).or_else(|| given?.get(key));
    let keyed = || edge.diff_identity().keys().iter().find_map(state_of);
    let own = edge.detail.diff_state.as_ref();
    own.or_else(keyed).map(String::as_str)
}

/// The selected facets the edge itself is in, in the order of the overlay.
fn own_facets(edge: &LayoutEdge, drawing: &Drawing) -> Vec<String> {
    let own = edge.detail.facets.as_deref().unwrap_or_default();
    let entries = drawing.overlay().into_iter().flat_map(|own| &own.entries);
    let ids = entries.map(|entry| &entry.id);
    ids.filter(|id| own.contains(id)).cloned().collect()
}

fn end_facets<'a>(edge: &LayoutEdge, end: End, drawing: &Drawing<'a>) -> Facets<'a> {
    let card = drawing.canvas.nodes.get(edge.key(end));
    let path = card.and_then(|card| card.style_path());
    let id = edge.id(end);
    drawing.facets_of([id, id], path)
}
