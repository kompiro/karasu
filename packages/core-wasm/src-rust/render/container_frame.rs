//! The borders of the frames, as wide as they are drawn (`container-frame.ts`).

use super::group_labels::display_group_id;
use super::label_placement::FrameBorder;
use super::layout_types::{ContainerRect, GroupAxis};
use super::resolved_styles::ResolvedStyles;
use crate::parser::node_path::node_path_ref_id;

/// The width of a frame around ghosts, of an expanded container's, and of a
/// boundary's the sheets say nothing about.
const FRAME_STROKE_WIDTH: f64 = 2.0;

pub fn frame_borders_of(containers: &[ContainerRect], styles: &ResolvedStyles) -> Vec<FrameBorder> {
    let border = |frame| FrameBorder::of(frame, stroke_width(frame, styles));
    containers.iter().map(border).collect()
}

fn stroke_width(frame: &ContainerRect, styles: &ResolvedStyles) -> f64 {
    if frame.detail.ghost_band.is_some() || frame.is_expanded() {
        return FRAME_STROKE_WIDTH;
    }
    let path = frame.detail.path.as_ref();
    let style = path
        .and_then(|path| styles.nodes_by_path.get(&node_path_ref_id(path)))
        .or_else(|| styles.nodes.get(&frame.id))
        .unwrap_or(&styles.default_node_style);
    let default = style.border_width;
    if frame.detail.ghost {
        return default;
    }
    let group_id = frame.detail.group_id.as_deref();
    match (frame.detail.group_axis, frame.detail.hue_index) {
        (Some(GroupAxis::Team), _) => {
            let sheet = styles.team_frames.as_ref();
            let sheet = sheet.map(|frames| frames.of(group_id.unwrap_or_default()));
            sheet
                .and_then(|sheet| sheet.border_width)
                .unwrap_or(default)
        }
        (_, Some(_)) => {
            let id = display_group_id(group_id.unwrap_or_default());
            let sheet = styles.boundary_frames.as_ref().map(|frames| frames.of(&id));
            let width = sheet.and_then(|sheet| sheet.border_width);
            width.unwrap_or(FRAME_STROKE_WIDTH)
        }
        _ => default,
    }
}
