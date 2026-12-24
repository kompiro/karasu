//! The small line drawings beside the counts and the team on a card
//! (`meta-glyphs.ts`).

use super::svg_builder::Element;
use super::svg_number::{coordinate, scale};

#[derive(Clone, Copy, Debug)]
pub enum MetaGlyph {
    Link,
    Team,
    Package,
    Capability,
}

/// The side of the box the glyphs are drawn in.
const GLYPH_BOX: f64 = 24.0;

impl MetaGlyph {
    fn name(self) -> &'static str {
        match self {
            Self::Link => "link",
            Self::Team => "team",
            Self::Package => "package",
            Self::Capability => "capability",
        }
    }

    fn body(self) -> &'static str {
        match self {
            Self::Link => concat!(
                r#"<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>"#,
                r#"<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>"#,
            ),
            Self::Team => concat!(
                r#"<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>"#,
                r#"<circle cx="9" cy="7" r="4"/>"#,
                r#"<path d="M23 21v-2a4 4 0 0 0-3-3.87"/>"#,
                r#"<path d="M16 3.13a4 4 0 0 1 0 7.75"/>"#,
            ),
            Self::Package => concat!(
                r#"<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8"#,
                r#"a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>"#,
                r#"<polyline points="3.27 6.96 12 12.01 20.73 6.96"/>"#,
                r#"<line x1="12" y1="22.08" x2="12" y2="12"/>"#,
            ),
            Self::Capability => concat!(
                r#"<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>"#,
                r#"<path d="M7 11V7a5 5 0 0 1 10 0v4"/>"#,
            ),
        }
    }

    /// The glyph with its top left corner at `x`, `y`, `size` px large.
    pub fn draw(self, x: f64, y: f64, size: f64, color: &str) -> String {
        let place = format!("translate({} {})", coordinate(x), coordinate(y));
        Element::new("g")
            .attr(
                "transform",
                format!("{place} scale({})", scale(size / GLYPH_BOX)),
            )
            .attr("fill", "none")
            .attr("stroke", color)
            .attr("stroke-width", 2.4)
            .attr("stroke-linecap", "round")
            .attr("stroke-linejoin", "round")
            .attr("data-meta-glyph", self.name())
            .holding(self.body())
    }
}
