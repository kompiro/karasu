//! How the line of an edge is drawn (`edge-line-key.ts`).

use super::layout_options::DiffStates;
use super::layout_types::LayoutEdge;
use super::resolved_styles::{EdgeStyle, ResolvedStyles};
use crate::view::edge_key::edge_style_key;

/// The style of the edge with its arrow, or that of any edge between its ends.
pub fn resolved_edge_style<'a>(styles: &'a ResolvedStyles, edge: &LayoutEdge) -> &'a EdgeStyle {
    let style = |kind| {
        let key = edge_style_key(&edge.from, edge.written_to(), kind);
        styles.edges.get(&key)
    };
    let own = edge.kind.as_deref().and_then(|kind| style(Some(kind)));
    own.or_else(|| style(None))
        .unwrap_or(&styles.default_edge_style)
}

/// What two lines that look alike have in common.
pub fn edge_line_key(
    styles: &ResolvedStyles,
    diff_states: Option<&DiffStates>,
    edge: &LayoutEdge,
) -> String {
    let style = resolved_edge_style(styles, edge);
    let own = edge.detail.diff_state.as_deref();
    let diff_state = own.or_else(|| edge.diff_identity().state_in(diff_states?));
    format!(
        "{}|{}|{}|{}",
        style.color,
        style.stroke_width,
        style.stroke_style,
        diff_state.unwrap_or_default()
    )
}
