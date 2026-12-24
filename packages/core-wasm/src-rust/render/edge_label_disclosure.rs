//! What a canvas shows of an edge's label (`edge-label-disclosure.ts`).

use super::geometry::Point;
use super::layout_types::LayoutEdge;
use super::resolved_styles::{EdgeStyle, LabelDisplay};
use crate::lexer::char_classes::{is_js_space, is_mark};

const ELLIPSIS: char = '…';
const ZWJ: char = '\u{200D}';

/// Whether the character is drawn as part of the one before it.
fn is_cluster_glue(ch: char) -> bool {
    matches!(ch, ZWJ | '\u{FE0E}' | '\u{FE0F}') || is_mark(ch)
}

/// The label in at most `max_chars` characters, the ellipsis included. It is cut
/// at a space where one is near.
fn display_edge_label(label: &str, max_chars: Option<f64>) -> String {
    let chars: Vec<char> = label.chars().collect();
    let Some(max_chars) = max_chars.filter(|&max| chars.len() as f64 > max) else {
        return label.to_string();
    };
    let mut budget = (max_chars.floor() as usize).saturating_sub(1);
    while budget > 0 && (is_cluster_glue(chars[budget]) || chars[budget - 1] == ZWJ) {
        budget -= 1;
    }
    if budget == 0 {
        return ELLIPSIS.into();
    }
    let mut cut: String = chars[..budget].iter().collect();
    if let Some(space) = cut.rfind(' ') {
        // TypeScript finds the space by its place in UTF-16.
        let place = cut[..space].encode_utf16().count();
        if place >= (budget as f64 * 0.6).floor() as usize {
            cut.truncate(space);
        }
    }
    let is_trailing =
        |ch: char| is_js_space(ch) || matches!(ch, ',' | ';' | ':' | '(' | '/' | '-' | '–');
    let kept = cut.trim_end_matches(is_trailing);
    format!("{kept}{ELLIPSIS}")
}

/// The text a canvas draws for a label, and when.
#[derive(Debug, PartialEq)]
pub struct CanvasLabel {
    /// The arrow and the space before the text, on a line two edges share.
    pub cue: Option<String>,
    pub text: String,
    /// Whether the author wrote more than this.
    pub is_truncated: bool,
    pub display: LabelDisplay,
}

/// The label of an edge, whose anchor is on a segment in the direction `dir`.
pub fn canvas_label(edge: &LayoutEdge, style: &EdgeStyle, dir: Point) -> Option<CanvasLabel> {
    let label = edge
        .detail
        .label
        .as_ref()
        .filter(|label| !label.is_empty())?;
    let is_synthetic = edge.detail.synthetic_label;
    let shown = match is_synthetic {
        true => label.clone(),
        false => display_edge_label(label, style.label_max_chars),
    };
    // The label opens the panel of the domain edges, so it is never left off.
    let opens_panel = edge.detail.domain_edges.as_ref();
    let is_control = opens_panel.is_some_and(|edges| !edges.is_empty());
    Some(CanvasLabel {
        cue: (edge.detail.pair_half).then(|| format!("{} ", direction_arrow(dir))),
        is_truncated: shown != *label,
        text: shown,
        display: match is_synthetic || is_control {
            true => LabelDisplay::Always,
            false => style.label_display,
        },
    })
}

/// The arrow nearest to a direction.
fn direction_arrow(dir: Point) -> char {
    const ARROWS: [char; 8] = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
    let eighths = (dir.y.atan2(dir.x).to_degrees() / 45.0).round();
    ARROWS[(eighths as i64).rem_euclid(8) as usize]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_label_is_cut_at_a_near_space() {
        let cut = |label, max| display_edge_label(label, Some(max));
        assert_eq!(cut("place order", 11.0), "place order");
        assert_eq!(cut("place order nowadays", 14.0), "place order…");
        assert_eq!(cut("a placeOrderRequest", 10.0), "a placeOr…");
        assert_eq!(cut("reads, writes", 7.0), "reads…");
        assert_eq!(cut("abc", 1.0), "…");
        assert_eq!(
            display_edge_label("place order now", None),
            "place order now"
        );
    }

    #[test]
    fn a_label_is_not_cut_inside_a_cluster() {
        assert_eq!(display_edge_label("abcde\u{301}fg", Some(6.0)), "abcd…");
        assert_eq!(display_edge_label("ab👩\u{200D}💻cd", Some(5.0)), "ab…");
    }

    #[test]
    fn the_arrow_points_along_the_segment() {
        let arrow = |x, y| direction_arrow(Point { x, y });
        assert_eq!(
            [arrow(1.0, 0.0), arrow(0.0, 1.0), arrow(0.0, -1.0)],
            ['→', '↓', '↑']
        );
        assert_eq!([arrow(-1.0, 0.0), arrow(-1.0, -1.0)], ['←', '↖']);
    }
}
