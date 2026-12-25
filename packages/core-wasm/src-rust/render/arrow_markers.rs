//! The arrowheads of the lines (`arrow-markers.ts`).

use std::collections::HashSet;

use super::resolved_styles::EdgeStyle;
use super::svg_builder::Element;
use super::svg_number::number;

/// The id of the arrowhead of a line. It says what the arrowhead looks like: where
/// several canvases are in one document, equal ids then have equal arrowheads.
pub fn arrow_marker_id(style: &EdgeStyle) -> String {
    let word = |text: &str| -> String {
        let units = text.encode_utf16();
        let words = units.map(|unit| match u8::try_from(unit) {
            Ok(byte) if byte.is_ascii_alphanumeric() => char::from(byte).to_string(),
            _ => format!("_{unit:x}"),
        });
        words.collect()
    };
    let width = number(style.stroke_width);
    format!("arrow-{}-{}", word(&style.color), word(&width))
}

/// The arrowhead of a line, as large at any zoom of the line's width.
fn render_arrow_marker(style: &EdgeStyle) -> String {
    let size = 8.0 * style.stroke_width;
    let arrow = Element::new("path")
        .attr("d", "M 0 0 L 10 5 L 0 10 z")
        .attr("fill", &style.color);
    Element::new("marker")
        .attr("id", arrow_marker_id(style))
        .attr("viewBox", "0 0 10 10")
        .attr("refX", 10.0)
        .attr("refY", 5.0)
        .attr("markerUnits", "userSpaceOnUse")
        .attr("markerWidth", size)
        .attr("markerHeight", size)
        .attr("orient", "auto-start-reverse")
        .holding(&arrow.empty())
}

/// One arrowhead for each look the lines have. The lines are those of the whole
/// model, so the repeats are dropped before an arrowhead is made.
pub fn render_arrow_markers<'a>(lines: impl Iterator<Item = &'a EdgeStyle>) -> Vec<String> {
    let mut seen = HashSet::new();
    // Adding zero makes one of the two zeros a width can be.
    let look = |line: &'a EdgeStyle| ((line.stroke_width + 0.0).to_bits(), line.color.as_str());
    // Most lines look like the one before, and each page goes over all of them.
    let mut last = None;
    lines
        .filter(|line| last.replace(look(line)) != Some(look(line)) && seen.insert(look(line)))
        .map(render_arrow_marker)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(color: &str, stroke_width: f64) -> EdgeStyle {
        EdgeStyle {
            color: color.into(),
            stroke_width,
            ..EdgeStyle::default()
        }
    }

    #[test]
    fn the_id_of_an_arrowhead_is_a_word() {
        assert_eq!(arrow_marker_id(&line("#7a3", 1.5)), "arrow-_237a3-1_2e5");
    }

    #[test]
    fn each_look_has_one_arrowhead_in_the_order_seen() {
        let lines = [("b", 1.0), ("a", 1.0), ("b", 1.0), ("b", 2.0)];
        let lines = lines.map(|(color, width)| line(color, width));
        let ids = ["arrow-b-1", "arrow-a-1", "arrow-b-2"];
        let markers = render_arrow_markers(lines.iter());
        assert_eq!(markers.len(), ids.len());
        for (marker, id) in markers.iter().zip(ids) {
            assert!(marker.contains(&format!(r#"id="{id}""#)), "{marker}");
        }
    }
}
