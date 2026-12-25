//! The resolved styles (`types/style.ts`), with the fields the renderer reads.

use serde::{Deserialize, Serialize};

use crate::ordered_map::OrderedMap;

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedStyles {
    pub nodes: OrderedMap<String, NodeStyle>,
    pub nodes_by_path: OrderedMap<String, NodeStyle>,
    /// The colours of a node some rule names, where one does.
    pub painted_colors: OrderedMap<String, PaintedColors>,
    pub painted_colors_by_path: OrderedMap<String, PaintedColors>,
    pub default_node_style: NodeStyle,
    pub edges: OrderedMap<String, EdgeStyle>,
    pub default_edge_style: EdgeStyle,
    pub layout_hints: Option<OrderedMap<String, LayoutHints>>,
    pub layout_hints_by_path: Option<OrderedMap<String, LayoutHints>>,
    pub boundary_frames: Option<FrameStyles>,
    pub team_frames: Option<FrameStyles>,
    /// Of the teams and members, whose paths start with the organization.
    #[serde(default)]
    pub org_nodes_by_path: OrderedMap<String, NodeStyle>,
    #[serde(default)]
    pub org_layout_hints_by_path: OrderedMap<String, LayoutHints>,
    #[serde(skip_deserializing)]
    pub warnings: Vec<StyleWarning>,
}

/// A `column` on a view that has none.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StyleWarning {
    pub kind: &'static str,
    pub node_id: String,
    pub view_type: &'static str,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeStyle {
    pub background_color: String,
    pub color: String,
    pub border_color: String,
    pub border_width: f64,
    pub border_style: String,
    pub border_radius: f64,
    pub font_size: f64,
    pub font_weight: String,
    pub font_family: String,
    pub opacity: f64,
    pub shape: Shape,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub badge_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub badge_icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub badge_label: Option<String>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaintedColors {
    pub color: bool,
    pub border_color: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Shape {
    BuiltIn(String),
    Icon { url: String },
}

impl Default for Shape {
    fn default() -> Self {
        Self::BuiltIn("box".into())
    }
}

impl Shape {
    pub fn name(&self) -> &str {
        match self {
            Self::BuiltIn(name) | Self::Icon { url: name } => name,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EdgeDirection {
    #[default]
    Auto,
    Up,
    Down,
    Left,
    Right,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LabelDisplay {
    #[default]
    Always,
    /// Only where the label finds a clear seat.
    Auto,
    Hover,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeStyle {
    pub color: String,
    pub stroke_width: f64,
    pub stroke_style: String,
    pub font_size: f64,
    pub direction: EdgeDirection,
    /// From 0 at the source to 1 at the target.
    pub label_position: f64,
    pub label_offset_x: f64,
    pub label_offset_y: f64,
    /// `None` is no limit: JSON has no infinity.
    pub label_max_chars: Option<f64>,
    #[serde(default)]
    pub label_display: LabelDisplay,
}

impl EdgeStyle {
    /// Whether the author left the place of the label to the renderer.
    pub fn has_default_label_place(&self) -> bool {
        self.label_position == 0.5 && self.label_offset_x == 0.0 && self.label_offset_y == 0.0
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Column {
    Left,
    Center,
    Right,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutHints {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<Column>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grid_columns: Option<f64>,
}

/// What the sheets say about the frames of one grouping axis.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameStyles {
    pub base: FrameStyle,
    /// Already merged over `base`.
    pub by_id: OrderedMap<String, FrameStyle>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameStyle {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub border_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub border_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub border_style: Option<String>,
}

impl FrameStyles {
    pub fn of(&self, id: &str) -> &FrameStyle {
        self.by_id.get(id).unwrap_or(&self.base)
    }
}
