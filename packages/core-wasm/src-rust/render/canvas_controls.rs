//! What a viewer folds and opens the parts of a canvas with
//! (`canvas-controls.ts`).

use super::category_collapse::{Category, category_of};
use super::facet_overlay::{FACET_DIM_OPACITY, Facets};
use super::geometry::{Rect, by_value};
use super::layout_types::LayoutNode;
use super::palette::Palette;
use super::svg_builder::{Element, escape_xml};
use super::svg_number::coordinate;
use super::svg_renderer::Drawing;
use crate::ordered_map::OrderedMap;

const GLYPH_RADIUS: f64 = 9.0;
const STUB_GLYPH_RADIUS: f64 = 8.0;
/// Half the length of the strokes in a glyph.
const GLYPH_REACH: f64 = 4.0;
/// Cards further apart than this are framed on their own.
const CLUSTER_GAP: f64 = 80.0;
const CLUSTER_PAD: f64 = 8.0;

/// A minus in a circle, or a plus where the control opens something.
fn collapse_glyph(
    (cx, cy): (f64, f64),
    opens: bool,
    radius: f64,
    fill: &str,
    palette: &Palette,
) -> Vec<String> {
    let line = |dx: f64, dy: f64| {
        Element::new("line")
            .at("x1", cx - dx)
            .at("y1", cy - dy)
            .at("x2", cx + dx)
            .at("y2", cy + dy)
            .attr("stroke", palette.accent)
            .attr("stroke-width", 1.5)
            .empty()
    };
    let circle = Element::new("circle")
        .at("cx", cx)
        .at("cy", cy)
        .at("r", radius)
        .attr("fill", fill)
        .attr("stroke", palette.accent)
        .attr("stroke-width", 1.5);
    let mut parts = vec![circle.empty(), line(GLYPH_REACH, 0.0)];
    if opens {
        parts.push(line(0.0, GLYPH_REACH));
    }
    parts
}

/// The card a folded category is.
pub fn render_category_stub(node: &LayoutNode, facets: &Facets, palette: &Palette) -> String {
    let Rect { x, y, .. } = node.rect;
    let glyph = (x + 18.0, node.rect.centre().y);
    let mut parts = facets.render_rings(&node.rect);
    let card = Element::new("rect")
        .at("x", x)
        .at("y", y)
        .at("width", node.rect.width)
        .at("height", node.rect.height)
        .at("rx", 8.0)
        .attr("fill", palette.surface_bg)
        .attr("stroke", palette.muted_border)
        .attr("stroke-width", 1.0)
        .attr("stroke-dasharray", "4 3");
    parts.push(card.empty());
    parts.extend(collapse_glyph(
        glyph,
        true,
        STUB_GLYPH_RADIUS,
        "none",
        palette,
    ));
    let label = Element::new("text")
        .at("x", glyph.0 + 16.0)
        .at("y", glyph.1 + 4.0)
        .attr("fill", palette.text_muted)
        .attr("font-family", "sans-serif")
        .attr("font-size", 12.0);
    parts.push(label.text(&node.card.label));
    Element::new("g")
        .attr("class", "krs-category-stub")
        // Escaped twice, as in TypeScript.
        .attr("data-node-id", escape_xml(&node.id))
        .attr(
            "data-collapse-category",
            category_of_card(node).map_or("", Category::name),
        )
        .attr("data-facet-member", facets.members())
        .attr("role", "button")
        .attr("tabindex", "0")
        .attr("opacity", facets.is_dimmed().then_some(FACET_DIM_OPACITY))
        .around(&parts)
}

fn category_of_card(node: &LayoutNode) -> Option<Category> {
    category_of(&node.card.kind, node.card.has_tag("external"))
}

/// The cards in groups that stand apart from left to right: those of one category
/// may be in columns on both sides of the canvas.
fn cluster_by_x_gap(mut cards: Vec<Rect>) -> Vec<Rect> {
    cards.sort_by(|a, b| by_value(a.x, b.x));
    let mut clusters: Vec<Rect> = Vec::new();
    for card in cards {
        match clusters.last_mut() {
            Some(last) if card.x - last.right() <= CLUSTER_GAP => {
                let bottom = last.bottom().max(card.bottom());
                last.width = last.right().max(card.right()) - last.x;
                last.y = last.y.min(card.y);
                last.height = bottom - last.y;
            }
            _ => clusters.push(card),
        }
    }
    clusters
}

/// A control in the corner of what it folds or opens.
struct Control<'a> {
    class: &'a str,
    /// The attribute the host reads what was clicked from.
    target: (&'a str, &'a str),
    name: &'a str,
    opens: bool,
    /// The box the control is in the top right corner of.
    area: &'a Rect,
}

impl Control<'_> {
    fn render(&self, drawing: &Drawing) -> String {
        let labels = &drawing.options.render.empty_labels;
        let palette = drawing.palette;
        let (x, y) = (self.area.right() - 2.0, self.area.y + 2.0);
        let origin = (0.0, 0.0);
        Element::new("g")
            .attr("class", self.class)
            .attr(self.target.0, self.target.1)
            .attr("role", "button")
            .attr("aria-label", labels.control(self.opens, self.name))
            .attr("tabindex", "0")
            .attr(
                "transform",
                format!("translate({},{})", coordinate(x), coordinate(y)),
            )
            .around(&collapse_glyph(
                origin,
                self.opens,
                GLYPH_RADIUS,
                palette.surface_bg,
                palette,
            ))
    }
}

/// The controls of one kind with their style; `None` where there are none.
fn control_layer(class: &str, css: &str, controls: Vec<String>) -> Option<String> {
    if controls.is_empty() {
        return None;
    }
    let mut parts = vec![Element::new("style").holding(css)];
    parts.extend(controls);
    Some(Element::new("g").attr("class", class).around(&parts))
}

/// What folds the external cards and the infrastructure, with a frame around them
/// that shows while the pointer is on it.
pub fn render_category_controls(drawing: &Drawing) -> Option<String> {
    let mut by_category: OrderedMap<Category, Vec<Rect>> = OrderedMap::default();
    let cards = drawing.canvas.nodes.values();
    for node in cards.filter(|node| !node.is_category_stub()) {
        if let Some(category) = category_of_card(node) {
            by_category.or_default(category).push(node.rect);
        }
    }
    let labels = &drawing.options.render.empty_labels;
    let mut groups = Vec::new();
    for (category, cards) in by_category.into_entries() {
        let name = match category {
            Category::Infra => labels.infra(),
            Category::External => labels.external(),
        };
        for cluster in cluster_by_x_gap(cards) {
            let area = Rect {
                x: cluster.x - CLUSTER_PAD,
                y: cluster.y - CLUSTER_PAD,
                width: cluster.width + CLUSTER_PAD * 2.0,
                height: cluster.height + CLUSTER_PAD * 2.0,
            };
            let frame = Element::new("rect")
                .attr("class", "krs-cat-frame")
                .at("x", area.x)
                .at("y", area.y)
                .at("width", area.width)
                .at("height", area.height)
                .at("rx", 10.0)
                .attr("fill", "transparent")
                .attr("stroke", drawing.palette.accent)
                .attr("stroke-width", 1.5)
                .attr("stroke-dasharray", "6 4")
                .attr("pointer-events", "none");
            let control = Control {
                class: "krs-cat-collapse",
                target: ("data-collapse-category", category.name()),
                name,
                opens: false,
                area: &area,
            };
            let group = Element::new("g")
                .attr("class", "krs-cat-group")
                .attr("data-category-group", category.name());
            groups.push(group.around(&[frame.empty(), control.render(drawing)]));
        }
    }
    const CSS: &str = concat!(
        ".krs-cat-frame{opacity:0;transition:opacity .1s}",
        ".krs-cat-group:hover .krs-cat-frame{opacity:1}",
        ".krs-cat-collapse,.krs-category-stub{cursor:pointer}",
    );
    control_layer("krs-category-controls", CSS, groups)
}

/// What folds a team or a boundary into its stub, and opens it again.
pub fn render_group_controls(drawing: &Drawing) -> Option<String> {
    let collapsed = drawing.options.render.collapsed_groups();
    let frames = drawing.canvas.containers.iter();
    let controls = frames
        .filter(|frame| frame.group && !frame.is_expanded())
        .filter_map(|frame| {
            let group = frame.detail.group_id.as_ref()?;
            let control = Control {
                class: "krs-group-collapse",
                target: ("data-collapse-group", group),
                name: &frame.detail.label,
                opens: collapsed.contains(group),
                area: &frame.rect,
            };
            Some(control.render(drawing))
        });
    control_layer(
        "krs-group-controls",
        ".krs-group-collapse{cursor:pointer}",
        controls.collect(),
    )
}

/// What opens a service in place, and folds it again.
pub fn render_expand_controls(drawing: &Drawing) -> Option<String> {
    let control = |node: &str, name: &str, opens: bool, area: &Rect| {
        let control = Control {
            class: "krs-expand-control",
            target: ("data-expand-node", node),
            name,
            opens,
            area,
        };
        control.render(drawing)
    };
    let frames = drawing.canvas.containers.iter().filter_map(|frame| {
        let node = frame.detail.expanded_node.as_ref()?;
        Some(control(node, &frame.detail.label, false, &frame.rect))
    });
    let cards = drawing.canvas.nodes.values();
    let cards = cards.filter(|node| node.card.kind == "service" && node.card.has_children);
    let cards = cards.map(|node| control(&node.id, &node.card.label, true, &node.rect));
    control_layer(
        "krs-expand-controls",
        ".krs-expand-control{cursor:pointer}",
        frames.chain(cards).collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::rect;
    use super::*;

    #[test]
    fn cards_far_apart_are_framed_on_their_own() {
        let cards = vec![
            rect(400.0, 0.0, 100.0, 50.0),
            rect(0.0, 20.0, 100.0, 50.0),
            rect(150.0, 0.0, 100.0, 50.0),
        ];
        let clusters = [rect(0.0, 0.0, 250.0, 70.0), rect(400.0, 0.0, 100.0, 50.0)];
        assert_eq!(cluster_by_x_gap(cards), clusters);
    }
}
