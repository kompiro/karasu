//! Draws the frames of a canvas (`container-frame.ts`).

use super::degraded_tabs::layout_degraded_tabs;
use super::frame_geometry::rect_union_outline;
use super::label_placement::FrameBorder;
use super::layout_types::{BandSide, ContainerRect, GroupAxis, LayoutNode};
use super::palette::Palette;
use super::resolved_styles::{FrameStyle, FrameStyles, NodeStyle, PaintedColors, ResolvedStyles};
use super::svg_builder::{DY_CENTER, Element, px};
use super::svg_number::coordinate;
use super::svg_renderer::{Drawing, GHOST_OPACITY};
use crate::group_key::display_group_id;
use crate::parser::node_path::node_path_ref_id;

/// The width of a frame around ghosts, of an expanded container's, and of a
/// boundary's the sheets say nothing about.
const FRAME_STROKE_WIDTH: f64 = 2.0;
const GROUP_FILL_OPACITY: f64 = 0.1;
const EXPANDED_FILL_OPACITY: f64 = 0.06;
const BAND_FILL_OPACITY: f64 = 0.05;
/// Of a title that no rule gives a colour: it is only to be found, not to be read
/// first.
const MUTED_TITLE_OPACITY: f64 = 0.7;
const DASHED: &str = "8 4";

pub fn frame_borders_of(containers: &[ContainerRect], styles: &ResolvedStyles) -> Vec<FrameBorder> {
    let border = |frame| FrameBorder::of(frame, stroke_width(frame, styles));
    containers.iter().map(border).collect()
}

/// The style of the node a frame is of, or the default one, and which of its
/// colours a rule names.
fn node_style_of<'a>(
    frame: &ContainerRect,
    styles: &'a ResolvedStyles,
) -> (&'a NodeStyle, PaintedColors) {
    let key = frame.detail.path.as_deref().map(node_path_ref_id);
    let own = key.and_then(|key| Some((styles.nodes_by_path.get(&key)?, key)));
    let (style, painted) = match own {
        Some((style, key)) => (style, styles.painted_colors_by_path.get(&key)),
        None => {
            let style = styles.nodes.get(&frame.id);
            let painted = styles.painted_colors.get(&frame.id);
            (style.unwrap_or(&styles.default_node_style), painted)
        }
    };
    (style, painted.copied().unwrap_or_default())
}

fn boundary_sheet<'a>(
    styles: &'a ResolvedStyles,
    group_id: Option<&str>,
) -> Option<&'a FrameStyle> {
    let frames = styles.boundary_frames.as_ref()?;
    // A sheet names a boundary without the node it is declared in.
    let id = group_id.map(display_group_id);
    Some(id.map_or(&frames.base, |id| frames.of(&id)))
}

/// What the author's sheets say about a team; `None` where they say nothing. They name
/// a team without its organization.
fn team_sheet<'a>(frames: Option<&'a FrameStyles>, team: Option<&str>) -> Option<&'a FrameStyle> {
    let frames = frames?;
    let sheet = team.map_or(&frames.base, |team| frames.of(&display_group_id(team)));
    (*sheet != FrameStyle::default()).then_some(sheet)
}

fn stroke_width(frame: &ContainerRect, styles: &ResolvedStyles) -> f64 {
    if frame.detail.ghost_band.is_some() || frame.is_expanded() {
        return FRAME_STROKE_WIDTH;
    }
    let default = node_style_of(frame, styles).0.border_width;
    if frame.detail.ghost {
        return default;
    }
    let group_id = frame.detail.group_id.as_deref();
    let width = |sheet: Option<&FrameStyle>| sheet.and_then(|sheet| sheet.border_width);
    match (frame.detail.group_axis, frame.detail.hue_index) {
        (Some(GroupAxis::Team), _) => {
            width(team_sheet(styles.team_frames.as_ref(), group_id)).unwrap_or(default)
        }
        (_, Some(_)) => width(boundary_sheet(styles, group_id)).unwrap_or(FRAME_STROKE_WIDTH),
        _ => default,
    }
}

/// The colour of a boundary, on its frame and on the tabs of the cards the frame
/// does not reach: the author's, or the next of the palette.
fn boundary_color<'a>(
    styles: &'a ResolvedStyles,
    group_id: Option<&str>,
    hue_index: usize,
    palette: &'static Palette,
) -> &'a str {
    let sheet = boundary_sheet(styles, group_id);
    let own = sheet.and_then(|sheet| sheet.border_color.as_deref());
    own.unwrap_or(palette.boundary_hue(hue_index))
}

/// How a frame and its title are drawn.
struct FramePaint<'a> {
    fill: Option<(&'a str, f64)>,
    stroke: &'a str,
    dashes: Option<&'static str>,
    title: &'a str,
    title_opacity: Option<f64>,
}

fn dashes_of(sheet: Option<&FrameStyle>) -> Option<&'static str> {
    match sheet.and_then(|sheet| sheet.border_style.as_deref()) {
        Some("solid") => None,
        Some("dotted") => Some("2 4"),
        _ => Some(DASHED),
    }
}

fn paint_of<'a>(frame: &ContainerRect, drawing: &Drawing<'a>) -> FramePaint<'a> {
    let (styles, palette) = (drawing.options.styles, drawing.palette);
    let detail = &frame.detail;
    if frame.is_expanded() {
        return FramePaint {
            fill: Some((palette.accent, EXPANDED_FILL_OPACITY)),
            stroke: palette.accent,
            dashes: None,
            title: palette.accent,
            title_opacity: None,
        };
    }
    // The default colours are those of a card, whose text is on its own fill. A
    // frame has none, so it takes the canvas's where no rule names a colour.
    let (style, painted) = node_style_of(frame, styles);
    let color = match painted.color {
        true => &style.color,
        false => palette.text_primary,
    };
    let border_color = match painted.border_color {
        true => &style.border_color,
        false => palette.muted_border,
    };
    let group_id = detail.group_id.as_deref();
    match (detail.group_axis, detail.hue_index) {
        _ if detail.ghost => {}
        (Some(GroupAxis::Team), _) => {
            if let Some(sheet) = team_sheet(styles.team_frames.as_ref(), group_id) {
                let fill = sheet.background_color.as_deref();
                return FramePaint {
                    fill: fill.map(|fill| (fill, GROUP_FILL_OPACITY)),
                    stroke: sheet.border_color.as_deref().unwrap_or(border_color),
                    dashes: dashes_of(Some(sheet)),
                    title: sheet.color.as_deref().unwrap_or(color),
                    title_opacity: sheet.color.is_none().then_some(MUTED_TITLE_OPACITY),
                };
            }
        }
        (_, Some(hue_index)) => {
            // One colour for all of a boundary: frames may cross, and are told apart
            // by it.
            let stroke = boundary_color(styles, group_id, hue_index, palette);
            let sheet = boundary_sheet(styles, group_id);
            let own = |color: fn(&FrameStyle) -> &Option<String>| {
                sheet.and_then(|sheet| color(sheet).as_deref())
            };
            let fill = own(|sheet| &sheet.background_color).unwrap_or(stroke);
            return FramePaint {
                fill: Some((fill, GROUP_FILL_OPACITY)),
                stroke,
                dashes: dashes_of(sheet),
                title: own(|sheet| &sheet.color).unwrap_or(stroke),
                title_opacity: None,
            };
        }
        _ => {}
    }
    FramePaint {
        fill: None,
        stroke: border_color,
        dashes: (detail.ghost || frame.group).then_some(DASHED),
        title: color,
        title_opacity: Some(MUTED_TITLE_OPACITY),
    }
}

/// The outline of a frame around several boxes, where that is no box itself.
fn outline_path(frame: &ContainerRect) -> Option<String> {
    let corners = rect_union_outline(frame.coverage.as_ref()?)?;
    let corners = corners.iter();
    let corners = corners.map(|p| format!("{} {}", coordinate(p.x), coordinate(p.y)));
    Some(format!("M {} Z", corners.collect::<Vec<_>>().join(" L ")))
}

fn frame_rect(frame: &ContainerRect) -> Element {
    Element::new("rect")
        .at("x", frame.rect.x)
        .at("y", frame.rect.y)
        .at("width", frame.rect.width)
        .at("height", frame.rect.height)
}

fn frame_title(frame: &ContainerRect, color: &str, font_family: &str) -> Element {
    Element::new("text")
        .at("x", frame.rect.x + 12.0)
        .at("y", frame.rect.y + 18.0)
        .attr("fill", color)
        .attr("font-size", px(12.0))
        .attr("font-family", font_family)
        .attr("font-weight", "bold")
}

pub fn render_container(
    frame: &ContainerRect,
    diff_state: Option<&str>,
    drawing: &Drawing,
) -> String {
    let styles = drawing.options.styles;
    let paint = paint_of(frame, drawing);
    let style = node_style_of(frame, styles).0;
    let painted = |shape: Element| {
        shape
            .attr("fill", paint.fill.map_or("transparent", |(fill, _)| fill))
            .attr("fill-opacity", paint.fill.map(|(_, opacity)| opacity))
            .attr("stroke", paint.stroke)
            .attr("stroke-width", stroke_width(frame, styles))
            .attr("stroke-dasharray", paint.dashes)
    };
    let shape = match outline_path(frame) {
        Some(path) => {
            painted(Element::new("path").attr("d", path)).attr("stroke-linejoin", "round")
        }
        None => painted(frame_rect(frame)).at("rx", style.border_radius),
    };
    let title = frame_title(frame, paint.title, &style.font_family);
    let title = title.attr("opacity", paint.title_opacity);
    Element::new("g")
        .attr("data-container-id", &frame.id)
        .attr(
            "data-realized-node-id",
            frame.detail.realized_node_id.as_ref(),
        )
        .attr("data-kind-band", frame.detail.kind_band.as_ref())
        .attr("data-group", frame.group.then_some("true"))
        .attr("data-expanded", frame.is_expanded().then_some("true"))
        .attr("data-diff-state", diff_state)
        .attr("opacity", frame.detail.ghost.then_some(GHOST_OPACITY))
        .around(&[shape.empty(), title.text(&frame.detail.label)])
}

/// A frame around the ghosts of one owner. It stands for no node on the canvas and
/// takes no node's style.
pub fn render_band_frame(frame: &ContainerRect, drawing: &Drawing) -> String {
    let palette = drawing.palette;
    let style = &drawing.options.styles.default_node_style;
    let rect = frame_rect(frame)
        .attr("fill", palette.text_muted)
        .attr("fill-opacity", BAND_FILL_OPACITY)
        .attr("stroke", palette.muted_border)
        .attr("stroke-width", FRAME_STROKE_WIDTH)
        .attr("stroke-dasharray", DASHED)
        .at("rx", style.border_radius);
    let side = frame.detail.ghost_band.map(|side| match side {
        BandSide::Above => "above",
        BandSide::Below => "below",
    });
    let title = frame_title(frame, palette.text_muted, &style.font_family);
    Element::new("g")
        .attr("data-container-id", &frame.id)
        .attr("data-ghost-band", side)
        .around(&[rect.empty(), title.text(&frame.detail.label)])
}

pub fn render_degraded_tabs(
    node: &LayoutNode,
    style: &NodeStyle,
    drawing: &Drawing,
) -> Vec<String> {
    let palette = drawing.palette;
    let tabs = layout_degraded_tabs(node).into_iter().flat_map(|tab| {
        let boundary = tab.boundary;
        let styles = drawing.options.styles;
        let color = boundary_color(styles, Some(&boundary.id), boundary.hue_index, palette);
        let pill = Element::new("rect")
            .at("x", tab.area.x)
            .at("y", tab.area.y)
            .at("width", tab.area.width)
            .at("height", tab.area.height)
            .at("rx", tab.area.height / 2.0)
            .attr("fill", palette.canvas_bg)
            .attr("stroke", color)
            .attr("stroke-width", 1.0)
            .attr("stroke-dasharray", "5 3");
        let middle = tab.area.centre();
        let text = Element::new("text")
            .at("x", middle.x)
            .at("y", middle.y)
            .attr("text-anchor", "middle")
            .attr("dy", DY_CENTER)
            .attr("fill", color)
            .attr("font-size", px(10.0))
            .attr("font-family", &style.font_family);
        [pill.empty(), text.text(&tab.text)]
    });
    tabs.collect()
}
