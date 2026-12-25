//! What `render()` lays a view out by: the options of `layout()`
//! (`layout-types.ts`) with the styles its functions read.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::corner_lane::chip_zone_of;
use super::degraded_tabs::degraded_tabs_zone;
use super::edge_line_key::edge_line_key;
use super::empty_state_labels::EmptyStateLabels;
use super::geometry::Rect;
use super::icons::Icons;
use super::layer_assignment::EdgeDirections;
use super::layout_constants::DisplayMode;
use super::layout_types::{GroupAxis, LayoutEdge, LayoutNode, Nodes};
use super::legend_footer::LegendOptions;
use super::node_style::resolve_node_style;
use super::palette::Theme;
use super::port_frame::{NodePorts, Ports};
use super::resolved_styles::ResolvedStyles;
use crate::ordered_map::OrderedMap;
pub use crate::view::krs_file::Membership;
use crate::view::model::Model;

pub struct LayoutOptions<'a> {
    pub model: &'a Model,
    pub styles: &'a ResolvedStyles,
    pub icons: &'a Icons,
    /// The directions the edge styles hint at.
    pub directions: EdgeDirections<'a>,
    pub display_mode: DisplayMode,
    /// The owning team, by its key or its bare id, by the path of the node.
    pub owner_index: Option<&'a OrderedMap<String, String>>,
    /// The ids whose card links to the deploy view.
    pub deployed: HashSet<&'a str>,
    pub render: &'a RenderOptions,
}

/// The state of each edge between two revisions, by the keys of `edge_key.rs`.
pub type DiffStates = OrderedMap<String, String>;

/// `RenderOptions` (`render-options.ts`), and what `render()` is given beside them
/// that only the drawing reads.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RenderOptions {
    /// By the key of the team.
    pub team_labels: Option<OrderedMap<String, String>>,
    /// By the path of the node.
    pub boundary_membership: Option<Membership>,
    /// Of the boundaries declared inside a node, by the scope they are declared in.
    pub scoped_boundary_membership: Option<OrderedMap<String, Membership>>,
    pub declared_group_order: Option<Vec<String>>,
    pub group_labels: Option<GroupLabels>,
    pub group_by: Option<GroupAxis>,
    /// In the order they were collapsed, which their stubs keep.
    pub collapsed_categories: Option<Vec<String>>,
    pub collapsed_groups: Option<Vec<String>>,
    pub edge_diff_state: Option<DiffStates>,
    pub node_diff_state: Option<OrderedMap<String, String>>,
    pub node_diff_meta_by_path: Option<OrderedMap<String, NodeDiffMeta>>,
    pub facet_overlay: Option<FacetOverlay>,

    /// Where a card that opens a level links to, by the path of its node.
    pub child_level_links: Option<OrderedMap<String, String>>,
    pub node_diff_meta: Option<OrderedMap<String, NodeDiffMeta>>,
    pub container_diff_state: Option<OrderedMap<String, String>>,
    pub empty_labels: EmptyStateLabels,
    pub theme: Theme,
    /// Whether the canvas has the controls that fold and open its parts.
    pub interactive: bool,
    /// Whether the cards have buttons.
    pub node_controls: bool,
    pub facet_legend_title: Option<String>,
    pub legend: LegendOptions,
}

#[derive(Default, Deserialize)]
pub struct GroupLabels {
    pub model: OrderedMap<String, String>,
    /// Of the boundaries declared inside a node, by the scope they are declared in.
    pub scoped: OrderedMap<String, OrderedMap<String, String>>,
}

/// How a node differs between two revisions.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct NodeDiffMeta {
    pub state: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changes: Option<NodeChanges>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct NodeChanges {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<TextChange>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub annotations: Option<ListChange>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<TextChange>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TextChange {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub after: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct ListChange {
    pub added: Vec<String>,
    pub removed: Vec<String>,
}

impl NodeDiffMeta {
    pub fn annotations(&self) -> Option<&ListChange> {
        self.changes.as_ref()?.annotations.as_ref()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FacetOverlay {
    pub entries: Vec<FacetEntry>,
    pub membership: Membership,
    pub membership_by_path: Option<Membership>,
    pub color_of: OrderedMap<String, String>,
}

#[derive(Deserialize)]
pub struct FacetEntry {
    pub id: String,
    pub label: String,
    pub color: String,
}

impl RenderOptions {
    pub fn collapsed_categories(&self) -> &[String] {
        self.collapsed_categories.as_deref().unwrap_or_default()
    }

    pub fn collapsed_groups(&self) -> &[String] {
        self.collapsed_groups.as_deref().unwrap_or_default()
    }
}

impl<'a> LayoutOptions<'a> {
    /// The options `render()` passes on.
    pub fn new(
        model: &'a Model,
        styles: &'a ResolvedStyles,
        icons: &'a Icons,
        display_mode: DisplayMode,
        owner_index: Option<&'a OrderedMap<String, String>>,
        deployed: &'a [String],
        render: &'a RenderOptions,
    ) -> Self {
        Self {
            model,
            styles,
            icons,
            directions: EdgeDirections::of(&styles.edges),
            display_mode,
            owner_index,
            deployed: deployed.iter().map(String::as_str).collect(),
            render,
        }
    }

    /// Whether the cards leave room for what their shape cuts off.
    pub fn applies_shape_insets(&self) -> bool {
        self.display_mode != DisplayMode::Icon
    }

    pub fn shape_for_node(
        &self,
        id: &str,
        annotations: &[String],
        path: Option<&[String]>,
    ) -> &'a str {
        resolve_node_style(self.styles, id, annotations, path)
            .shape
            .name()
    }

    pub fn edge_line_key(&self, edge: &LayoutEdge) -> String {
        edge_line_key(self.styles, self.render.edge_diff_state.as_ref(), edge)
    }

    /// The ports of the cards; `None` for icons, which are all plain boxes.
    pub fn ports_of(&self, nodes: &Nodes) -> Option<Ports> {
        let entries = nodes.entries().iter();
        let ports = entries.filter_map(|(key, node)| Some((key.clone(), self.node_ports(node)?)));
        self.applies_shape_insets().then(|| ports.collect())
    }

    fn node_ports(&self, node: &LayoutNode) -> Option<NodePorts> {
        let shape = self.shape_for_node(&node.id, &node.card.annotations, node.style_path());
        let frame = self
            .icons
            .port_frame(shape, node.rect.width, node.rect.height);
        let chips = chip_zone_of(node, self.styles, self.icons, true, &self.deployed);
        // The lane of a card without a chip or a button has no width.
        let has_area = |zone: &Rect| zone.width > 0.0 && zone.height > 0.0;
        let zones = chips.into_iter().chain(degraded_tabs_zone(node));
        let keep_outs: Vec<Rect> = zones.filter(has_area).collect();
        let is_plain = frame.is_none() && keep_outs.is_empty();
        (!is_plain).then_some(NodePorts { frame, keep_outs })
    }
}
