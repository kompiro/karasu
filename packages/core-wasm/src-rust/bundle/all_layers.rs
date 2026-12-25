//! All pages below each other, for a reader who cannot open any (`all-layers-svg.ts`).

use super::svg_parts::SvgParts;
use crate::render::palette::Palette;
use crate::render::svg_builder::escape_xml;
use crate::render::svg_number::coordinate;
use crate::view::drill_levels::Levels;

const PADDING: f64 = 16.0;
const HEADER_HEIGHT: f64 = 20.0;
const GAP: f64 = 24.0;
const LABEL_OFFSET: f64 = 14.0;

/// A page, and the names on the way to it.
pub struct Band {
    pub path: Vec<String>,
    pub title: String,
}

/// Each page before those below it. A card has its page even where another one of the same
/// path has it, too.
pub fn plan_bands(levels: &mut impl Levels, root_label: &str) -> Vec<Band> {
    let mut bands = Vec::new();
    let mut open = vec![Band {
        path: Vec::new(),
        title: root_label.into(),
    }];
    while let Some(band) = open.pop() {
        let level = levels.at(&band.path);
        if !level.has_content {
            continue;
        }
        let below = level.children.iter().rev().map(|child| {
            let around = child.scope.as_ref().unwrap_or(&band.title);
            Band {
                path: child.path.clone(),
                title: format!("{around} › {}", child.name),
            }
        });
        open.extend(below);
        bands.push(band);
    }
    bands
}

/// `assembleAllLayersSvg()` of the bands, each with its SVG.
pub fn all_layers_svg(bands: &[(Band, String)], palette: &Palette) -> String {
    let parts: Vec<_> = bands.iter().map(|(_, svg)| SvgParts::of(svg)).collect();
    let width = parts.iter().map(|own| own.width).fold(0.0, f64::max) + PADDING * 2.0;
    let width = coordinate(width);
    let mut y = PADDING;
    let mut content = String::new();
    for (at, ((band, _), own)) in bands.iter().zip(&parts).enumerate() {
        if at > 0 {
            let line = coordinate(y - GAP / 2.0);
            let color = palette.surface_bg;
            content += &format!(
                r#"<line x1="0" y1="{line}" x2="{width}" y2="{line}" stroke="{color}" stroke-width="1"/>"#
            );
        }
        let (color, title) = (palette.text_muted, escape_xml(&band.title));
        let baseline = coordinate(y + LABEL_OFFSET);
        content += &format!(
            r#"<text x="{PADDING}" y="{baseline}" fill="{color}" font-family="sans-serif" font-size="11px" font-weight="600" letter-spacing="0.05em">{title}</text>"#
        );
        y += HEADER_HEIGHT;
        let SvgParts {
            view_box, inner, ..
        } = own;
        let (top, own_width) = (coordinate(y), coordinate(own.width));
        let height = coordinate(own.height);
        content += &format!(
            r#"<svg x="{PADDING}" y="{top}" width="{own_width}" height="{height}" viewBox="{view_box}">{inner}</svg>"#
        );
        y += own.height + GAP;
    }
    let (height, canvas) = (coordinate(y + PADDING), palette.canvas_bg);
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" style="background:{canvas}">{content}</svg>"#
    )
}
