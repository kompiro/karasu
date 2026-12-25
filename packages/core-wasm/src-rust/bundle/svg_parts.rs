//! A drawn page as a part of another SVG, and what stands in place of one
//! (`extractSvgParts()` and the placeholders of `all-layers-svg.ts`).

use crate::render::palette::Palette;
use crate::render::svg_builder::escape_xml;

pub struct SvgParts<'s> {
    pub view_box: &'s str,
    /// What is in the outer element.
    pub inner: &'s str,
    pub width: f64,
    pub height: f64,
}

const DEFAULT_VIEW_BOX: &str = "0 0 200 100";

impl<'s> SvgParts<'s> {
    /// Of an SVG as the drawing writes it.
    pub fn of(svg: &'s str) -> Self {
        let (tag, rest) = svg.split_once('>').unwrap_or(("", svg));
        let view_box = tag.split_once(r#"viewBox=""#).and_then(|(_, rest)| {
            let (view_box, _) = rest.split_once('"')?;
            (!view_box.is_empty()).then_some(view_box)
        });
        let view_box = view_box.unwrap_or(DEFAULT_VIEW_BOX);
        let size: Vec<f64> = view_box
            .split(' ')
            .map(|part| part.parse().unwrap_or(f64::NAN))
            .collect();
        let size_at = |at: usize, default| {
            let size = size.get(at).copied();
            size.filter(|size| size.is_finite()).unwrap_or(default)
        };
        Self {
            view_box,
            inner: rest.rsplit_once("</svg>").map_or(rest, |(inner, _)| inner),
            width: size_at(2, 200.0),
            height: size_at(3, 100.0),
        }
    }
}

/// How large the text in place of a diagram is.
#[derive(Clone, Copy)]
pub enum PlaceholderSize {
    /// As what it is embedded in.
    Fluid,
    Fixed,
}

pub fn placeholder_svg(text: &str, size: PlaceholderSize, palette: &Palette) -> String {
    placeholder_with(&escape_xml(text), size, palette)
}

/// [`placeholder_svg`] around markup.
pub fn placeholder_with(markup: &str, size: PlaceholderSize, palette: &Palette) -> String {
    let size = match size {
        PlaceholderSize::Fluid => r#"width="100%" height="100%""#,
        PlaceholderSize::Fixed => r#"width="200" height="100""#,
    };
    let fill = palette.empty_state_text;
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" {size} viewBox="{DEFAULT_VIEW_BOX}"><text x="100" y="50" text-anchor="middle" fill="{fill}" font-family="sans-serif">{markup}</text></svg>"#
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::render::palette::Theme;

    #[test]
    fn a_page_is_taken_out_of_its_element() {
        let own = SvgParts::of(r#"<svg viewBox="0 0 30.5 40"><svg>a</svg>b</svg>"#);
        assert_eq!((own.view_box, own.inner), ("0 0 30.5 40", "<svg>a</svg>b"));
        assert_eq!((own.width, own.height), (30.5, 40.0));
    }

    #[test]
    fn what_has_no_size_has_that_of_a_placeholder() {
        for svg in ["<svg>a</svg>", r#"<svg viewBox="">a</svg>"#, "a"] {
            let own = SvgParts::of(svg);
            assert_eq!((own.view_box, own.inner), (DEFAULT_VIEW_BOX, "a"));
            assert_eq!((own.width, own.height), (200.0, 100.0));
        }
    }

    #[test]
    fn the_text_of_a_placeholder_is_escaped() {
        let own = placeholder_svg("<&", PlaceholderSize::Fixed, Theme::default().palette());
        assert!(own.contains(r#"width="200" height="100""#) && own.contains(">&lt;&amp;</text>"));
    }
}
