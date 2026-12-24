//! The SVG of a view (`renderFromLayout` of `svg-renderer.ts`).

use std::collections::HashSet;

use super::canvas_controls::{
    render_category_controls, render_category_stub, render_expand_controls, render_group_controls,
};
use super::container_frame::{render_band_frame, render_container};
use super::edge_drawing::render_arrow_marker;
use super::edge_layer::render_edge_layer;
use super::facet_overlay::Facets;
use super::layout_options::{FacetOverlay, LayoutOptions, NodeDiffMeta};
use super::layout_result::LayoutResult;
use super::layout_types::LayoutNode;
use super::legend_footer::{LegendRows, build_legend_footer};
use super::node_card::{Card, render_node};
use super::node_style::resolve_card_style;
use super::palette::Palette;
use super::svg_builder::{Element, px};
use super::svg_number::coordinate;
use crate::parser::node_path::node_path_ref_id;

/// The opacity of what is around the view and not in it.
pub const GHOST_OPACITY: f64 = 0.3;
const PADDING: f64 = 40.0;

/// A canvas and what it is drawn with.
pub struct Drawing<'a> {
    pub canvas: &'a LayoutResult,
    pub options: &'a LayoutOptions<'a>,
    pub palette: &'static Palette,
    /// The name of what the canvas shows, where no frame names it.
    pub title: Option<&'a str>,
    /// Whether a service can be opened in place.
    pub is_expandable: bool,
    /// Whether the cards were measured with room for what their shape cuts off.
    pub applies_shape_insets: bool,
}

/// Whether a ghost is among the dimmed ones. One that differs between two revisions
/// is not, or the colours that say so would be too pale.
pub fn is_dimmed_ghost(is_ghost: bool, diff_state: Option<&str>) -> bool {
    is_ghost && diff_state.is_none_or(|state| state == "unchanged")
}

impl<'a> Drawing<'a> {
    pub fn overlay(&self) -> Option<&'a FacetOverlay> {
        self.options.render.facet_overlay.as_ref()
    }

    /// The selected facets of a card: those of the node at `path`, else of the first
    /// of the ids with an entry. A stub has those of the cards folded into it.
    pub fn facets_of(&self, ids: [&str; 2], path: Option<&[String]>) -> Facets<'a> {
        let overlay = self.overlay();
        let ids = overlay.and_then(|overlay| match path {
            Some(path) => {
                let by_path = overlay.membership_by_path.as_ref()?;
                by_path.get(&node_path_ref_id(path))
            }
            None => {
                let folded = self.canvas.folded_facet_membership.as_ref();
                let own = |id: &str| {
                    let folded = folded.and_then(|folded| folded.get(id));
                    folded.or_else(|| overlay.membership.get(id))
                };
                ids.into_iter().find_map(own)
            }
        });
        Facets {
            ids: ids.map_or(&[], Vec::as_slice),
            overlay,
        }
    }

    pub fn render(&self) -> String {
        let canvas = self.canvas;
        if canvas.nodes.is_empty() && canvas.containers.is_empty() {
            return self.render_empty();
        }
        let width = canvas.width + PADDING;
        let height = canvas.height + PADDING;
        let mut parts = vec![self.render_defs()];
        let background = Element::new("rect")
            .at("width", width)
            .at("height", height)
            .attr("fill", self.palette.canvas_bg)
            .at("rx", 0.0);
        parts.push(background.empty());
        parts.extend(self.render_title());
        parts.extend(self.render_frames());
        parts.extend(render_edge_layer(self));
        parts.extend(self.render_nodes());
        parts.extend(self.render_controls());

        let mut total_height = height;
        let legend = &self.options.render.legend;
        if let Some(footer) = build_legend_footer(legend, self.facet_legend(), width, self.palette)
        {
            let place = format!("translate(0,{})", coordinate(height));
            let group = Element::new("g").attr("transform", place);
            parts.push(group.holding(&footer.svg));
            total_height += footer.height;
        }
        let size = [width, total_height].map(coordinate);
        Element::new("svg")
            .attr("xmlns", "http://www.w3.org/2000/svg")
            .attr("viewBox", format!("0 0 {}", size.join(" ")))
            .at("width", width)
            .at("height", total_height)
            .around(&parts)
    }

    fn render_empty(&self) -> String {
        let text = Element::new("text")
            .at("x", 100.0)
            .at("y", 50.0)
            .attr("text-anchor", "middle")
            .attr("fill", self.palette.empty_state_text)
            .attr("font-family", "sans-serif")
            .text(self.options.render.empty_labels.system_no_nodes());
        Element::new("svg")
            .attr("xmlns", "http://www.w3.org/2000/svg")
            .attr("width", "100%")
            .attr("height", "100%")
            .attr("viewBox", "0 0 200 100")
            .holding(&text)
    }

    /// One arrowhead for each that some edge of the model has.
    fn render_defs(&self) -> String {
        let styles = self.options.styles;
        let mut markers: Vec<String> = Vec::new();
        let mut seen = HashSet::new();
        for style in std::iter::once(&styles.default_edge_style).chain(styles.edges.values()) {
            let marker = render_arrow_marker(style);
            if seen.insert(marker.clone()) {
                markers.push(marker);
            }
        }
        Element::new("defs").around(&markers)
    }

    fn render_title(&self) -> Option<String> {
        let title = self.title.filter(|title| !title.is_empty())?;
        let text = Element::new("text")
            .at("x", PADDING / 2.0)
            .at("y", PADDING / 2.0 + 4.0)
            .attr("fill", self.palette.text_muted)
            .attr("font-size", px(14.0))
            .attr("font-family", "sans-serif")
            .attr("font-weight", "bold");
        Some(text.text(title))
    }

    /// The frames around the view from the outside, those of the ghost band, and
    /// then those of the view.
    fn render_frames(&self) -> Vec<String> {
        let frames = || self.canvas.containers.iter();
        let ghosts = frames().filter(|frame| frame.detail.ghost);
        let bands = frames().filter(|frame| frame.detail.ghost_band.is_some());
        let main = frames().filter(|frame| frame.is_main());
        let states = self.options.render.container_diff_state.as_ref();
        let ghosts = ghosts.map(|frame| render_container(frame, None, self));
        let bands = bands.map(|frame| render_band_frame(frame, self));
        let main = main.map(|frame| {
            let state = states.and_then(|states| states.get(&frame.id));
            render_container(frame, state.map(String::as_str), self)
        });
        ghosts.chain(bands).chain(main).collect()
    }

    fn render_nodes(&self) -> Vec<String> {
        let mut ghosts = Vec::new();
        let mut nodes = Vec::new();
        for node in self.canvas.nodes.values() {
            let (diff_state, diff_meta) = self.diff_of(node);
            let facets = self.facets_of([&node.id, node.model_id()], node.style_path());
            let rendered = if node.is_category_stub() {
                render_category_stub(node, &facets, self.palette)
            } else {
                let card = Card {
                    node,
                    style: resolve_card_style(self.options.styles, node),
                    facets,
                    diff_state,
                    diff_meta,
                };
                render_node(&card, self)
            };
            match is_dimmed_ghost(node.ghost, diff_state) {
                true => ghosts.push(rendered),
                false => nodes.push(rendered),
            }
        }
        let mut parts = Vec::new();
        if !ghosts.is_empty() {
            let group = Element::new("g").attr("class", "ghost-nodes");
            parts.push(group.attr("opacity", GHOST_OPACITY).around(&ghosts));
        }
        parts.push(Element::new("g").attr("class", "nodes").around(&nodes));
        parts
    }

    /// How a card differs between two revisions: by the path of its node where the
    /// states are given by path, else by its id.
    fn diff_of(&self, node: &LayoutNode) -> (Option<&'a str>, Option<&'a NodeDiffMeta>) {
        let options = self.options.render;
        let state_of = |meta: &'a NodeDiffMeta| meta.state.as_deref();
        if let (Some(by_path), Some(path)) = (&options.node_diff_meta_by_path, &node.card.path) {
            let meta = by_path.get(&node_path_ref_id(path));
            return (meta.and_then(state_of), meta);
        }
        let metas = options.node_diff_meta.as_ref();
        let ids = [node.model_id(), &node.id];
        let meta = metas.and_then(|metas| ids.into_iter().find_map(|id| metas.get(id)));
        let states = options.node_diff_state.as_ref();
        let own = || {
            ids.into_iter()
                .find_map(|id| Some(states?.get(id)?.as_str()))
        };
        (meta.and_then(state_of).or_else(own), meta)
    }

    fn render_controls(&self) -> Vec<String> {
        let options = self.options.render;
        if !options.interactive {
            return Vec::new();
        }
        // A service is opened in place on an ungrouped canvas only.
        let expands = options.group_by.is_none() && self.is_expandable;
        let expand_controls = expands.then(|| render_expand_controls(self)).flatten();
        [render_category_controls(self), render_group_controls(self)]
            .into_iter()
            .chain([expand_controls])
            .flatten()
            .collect()
    }

    /// What the colours of the selected facets mean.
    fn facet_legend(&self) -> Option<LegendRows<'a>> {
        let title = self.options.render.facet_legend_title.as_deref();
        let entries = self.overlay()?.entries.iter();
        let rows = entries.map(|entry| (entry.color.as_str(), entry.label.as_str()));
        Some(LegendRows {
            title: Some(title.unwrap_or("Facets")),
            rows: rows.collect(),
        })
    }
}
