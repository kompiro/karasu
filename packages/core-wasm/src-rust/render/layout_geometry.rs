//! The frames around a canvas, and the passes over finished places
//! (`layout-geometry.ts`).

use std::collections::HashMap;

use super::geometry::{Bounds, Rect, by_value, value_key};
use super::layout_constants::{CONTAINER_LABEL_HEIGHT, CONTAINER_PADDING, GHOST_MARGIN};
use super::layout_reservations::FrameSides;
use super::layout_types::{ContainerRect, FrameDetail, LayoutEdge, Nodes};
use crate::view::model::{KrsNode, Model};
use crate::view::view_slice::ViewSlice;

/// Moves everything right and down as far as it lacks room at the left and top.
pub fn normalize_coordinates(
    containers: &mut [ContainerRect],
    nodes: &mut Nodes,
    edges: &mut [LayoutEdge],
) {
    let boxes = containers.iter().map(|frame| frame.rect);
    let boxes = boxes.chain(nodes.values().map(|node| node.rect));
    // A gutter can run left of every card.
    let routes = Bounds::around(edges.iter().flat_map(LayoutEdge::path));
    let all = Bounds::around_rects(boxes);
    let shift = |min: f64| (CONTAINER_PADDING - min).max(0.0);
    let dx = shift(all.min_x.min(routes.min_x));
    let dy = shift(all.min_y.min(routes.min_y));
    for frame in containers {
        frame.translate(dx, dy);
    }
    for node in nodes.values_mut() {
        node.rect.translate(dx, dy);
    }
    for edge in edges {
        edge.translate(dx, dy);
    }
}

/// Puts each row in the middle of `width`. Its cards are packed anew at `gap`,
/// unless `keeps_gaps`: then the row moves as it is.
pub fn center_rows_horizontally(nodes: &mut Nodes, width: f64, gap: f64, keeps_gaps: bool) {
    let mut rows: HashMap<u64, Vec<(String, Rect)>> = HashMap::new();
    for (id, node) in nodes.entries() {
        let row = rows.entry(value_key(node.rect.y)).or_default();
        row.push((id.clone(), node.rect));
    }
    for mut row in rows.into_values() {
        row.sort_by(|(_, a), (_, b)| by_value(a.x, b.x));
        let around = Bounds::around_rects(row.iter().map(|(_, rect)| *rect));
        // Added up in the order TypeScript does: the last digit of a place decides which of
        // two edges to cards in one column comes first.
        let packed = row
            .iter()
            .fold(-gap, |sum, (_, rect)| sum + rect.width + gap);
        let row_width = if keeps_gaps { around.width() } else { packed };
        let offset = ((width - row_width) / 2.0).max(0.0);
        let mut next = offset;
        for (id, rect) in row {
            let x = match keeps_gaps {
                true => rect.x - around.min_x + offset,
                false => next,
            };
            next += rect.width + gap;
            if let Some(node) = nodes.get_mut(&id) {
                node.rect.x = x;
            }
        }
    }
}

/// The width and the height of the page. An edge counts too: a gutter can run
/// right of every card.
pub fn compute_total_dimensions(
    containers: &[ContainerRect],
    nodes: &Nodes,
    edges: &[LayoutEdge],
    node_gap: f64,
) -> (f64, f64) {
    let frames = Bounds::around_rects(containers.iter().map(|frame| frame.rect));
    let cards = Bounds::around_rects(nodes.values().map(|node| node.rect));
    let routes = Bounds::around(edges.iter().flat_map(LayoutEdge::path));
    let total = |frames: f64, cards: f64, routes: f64| {
        let frames = frames + CONTAINER_PADDING;
        frames.max(cards.max(routes) + node_gap).max(0.0)
    };
    (
        total(frames.max_x, cards.max_x, routes.max_x),
        total(frames.max_y, cards.max_y, routes.max_y),
    )
}

/// The frame of the node at `path`.
pub fn nest_frame(node: &KrsNode, path: Vec<String>, rect: Rect, ghost: bool) -> ContainerRect {
    ContainerRect {
        id: node.id.clone(),
        rect,
        detail: FrameDetail {
            label: node.name().into(),
            ghost,
            path: Some(path),
            ..FrameDetail::default()
        },
        ..ContainerRect::default()
    }
}

/// `focus` and the frames of its ancestors, from the outermost. `outside` is the
/// box of the innermost ancestor where there is no focus.
fn nest(view: &ViewSlice, model: &Model, focus: Option<Rect>, outside: Rect) -> Vec<ContainerRect> {
    let ancestors: Vec<&KrsNode> = view.ancestor_chain.iter().map(|&at| &model[at]).collect();
    let path: Vec<String> = ancestors.iter().map(|node| node.id.clone()).collect();
    let mut frames = Vec::new();
    if let (Some(rect), Some(at)) = (focus, view.container_node) {
        let node = &model[at];
        let path = path.iter().chain([&node.id]).cloned().collect();
        frames.push(nest_frame(node, path, rect, false));
    }
    for (depth, ancestor) in ancestors.iter().enumerate().rev() {
        let rect = frames.last().map_or(outside, |inner: &ContainerRect| Rect {
            x: inner.rect.x - GHOST_MARGIN,
            y: inner.rect.y - GHOST_MARGIN,
            width: inner.rect.width + GHOST_MARGIN * 2.0,
            height: inner.rect.height + GHOST_MARGIN * 2.0,
        });
        frames.push(nest_frame(ancestor, path[..=depth].to_vec(), rect, true));
    }
    frames.reverse();
    frames
}

pub fn build_containers_for_empty(view: &ViewSlice, model: &Model) -> Vec<ContainerRect> {
    const WIDTH: f64 = 200.0;
    const HEIGHT: f64 = 80.0;
    let is_framed = view
        .container_node
        .is_some_and(|at| model[at].kind != "system");
    let start = (view.ancestor_chain.len() + 1) as f64 * GHOST_MARGIN;
    let focus = Rect {
        x: start,
        y: start,
        width: WIDTH,
        height: HEIGHT,
    };
    let outside = Rect {
        x: GHOST_MARGIN,
        y: GHOST_MARGIN,
        width: WIDTH + GHOST_MARGIN * 2.0,
        height: HEIGHT + GHOST_MARGIN * 2.0,
    };
    nest(view, model, is_framed.then_some(focus), outside)
}

/// Makes room for the frame of the focus and those of its ancestors, and draws
/// them: from the outermost to the focus. With them the place of the focus frame,
/// which a system on its own has none of.
pub fn nest_containers(
    view: &ViewSlice,
    model: &Model,
    nodes: &mut Nodes,
    mut width: f64,
    mut height: f64,
    extra_sides: Option<FrameSides>,
) -> (Vec<ContainerRect>, Option<usize>) {
    let ancestors = view.ancestor_chain.len();
    let is_system = view
        .container_node
        .is_some_and(|at| model[at].kind == "system");
    let has_container = ancestors > 0 || !is_system;
    let is_framed = has_container && view.container_node.is_some();
    let offset = match has_container {
        true => (ancestors + 1) as f64 * GHOST_MARGIN + CONTAINER_LABEL_HEIGHT,
        false => 0.0,
    };
    let sides = extra_sides.filter(|_| is_framed).unwrap_or_default();
    for node in nodes.values_mut() {
        node.rect.translate(offset, offset);
        node.rect.x += sides.left;
    }
    width += offset;
    width += sides.left + sides.right;
    height += offset;

    let focus = Rect {
        x: offset - CONTAINER_PADDING,
        y: offset - CONTAINER_LABEL_HEIGHT - CONTAINER_PADDING / 2.0,
        width: (width - offset + CONTAINER_PADDING * 2.0).max(200.0),
        height: (height - offset + CONTAINER_LABEL_HEIGHT + CONTAINER_PADDING).max(100.0),
    };
    let outside = Rect {
        x: GHOST_MARGIN,
        y: GHOST_MARGIN,
        width: width + CONTAINER_PADDING,
        height: height + CONTAINER_PADDING,
    };
    let frames = nest(view, model, is_framed.then_some(focus), outside);
    (frames, is_framed.then_some(ancestors))
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, nodes, p, rect};
    use super::*;

    fn xs(nodes: &Nodes) -> Vec<f64> {
        nodes.values().map(|node| node.rect.x).collect()
    }

    #[test]
    fn a_row_is_packed_anew_unless_its_gaps_are_kept() {
        let cards = [
            ("a", rect(10.0, 0.0, 20.0, 10.0)),
            ("b", rect(80.0, 0.0, 20.0, 10.0)),
            ("c", rect(0.0, 50.0, 20.0, 10.0)),
        ];
        let mut packed = nodes(&cards);
        center_rows_horizontally(&mut packed, 100.0, 10.0, false);
        assert_eq!(xs(&packed), [25.0, 55.0, 40.0]);
        let mut kept = nodes(&cards);
        center_rows_horizontally(&mut kept, 100.0, 10.0, true);
        assert_eq!(xs(&kept), [5.0, 75.0, 40.0]);
    }

    #[test]
    fn the_width_of_a_row_is_added_up_as_in_typescript() {
        // Another order of the same sum gives 92.10460648557762.
        let card = rect(60.0, 0.0, 978.5365751990847, 66.0);
        let mut cards = nodes(&[("a", card)]);
        center_rows_horizontally(&mut cards, 1162.74578817024, 60.0, false);
        assert_eq!(xs(&cards), [92.10460648557768]);
    }

    #[test]
    fn a_route_left_of_the_cards_moves_the_canvas() {
        let mut cards = nodes(&[("a", rect(50.0, 90.0, 20.0, 10.0))]);
        let mut edges = [edge("a", "a", &[p(50.0, 95.0), p(-10.0, 95.0)])];
        normalize_coordinates(&mut [], &mut cards, &mut edges);
        assert_eq!(xs(&cards), [100.0]);
        assert_eq!(edges[0].to_point, p(40.0, 95.0));
        let size = compute_total_dimensions(&[], &cards, &edges, 60.0);
        assert_eq!(size, (180.0, 160.0));
    }
}
