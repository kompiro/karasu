//! The colours of the diagram's own parts, which no style sheet names
//! (`palette.ts`).

use serde::Deserialize;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    Dark,
    Light,
}

/// Each colour by what it is for: two that are equal in one theme may differ in
/// the other.
pub struct Palette {
    pub canvas_bg: &'static str,
    pub surface_bg: &'static str,
    pub border: &'static str,
    pub legend_bg: &'static str,
    pub legend_border: &'static str,
    pub legend_text: &'static str,
    /// Also the swatch of an entry no rule paints.
    pub legend_muted: &'static str,
    /// Also the outline of a frame no rule paints.
    pub muted_border: &'static str,
    /// Also the title of a frame no rule paints.
    pub text_primary: &'static str,
    pub text_muted: &'static str,
    pub text_subtle: &'static str,
    pub empty_state_text: &'static str,
    pub accent: &'static str,
    /// A badge whose style names no colour.
    pub badge_fallback: &'static str,
    /// The boundaries take these in turn, in the order they are declared.
    pub boundary_hues: [&'static str; 6],
}

static DARK: Palette = Palette {
    canvas_bg: "#0F172A",
    surface_bg: "#1E293B",
    border: "#334155",
    legend_bg: "#1F2937",
    legend_border: "#334155",
    legend_text: "#E5E7EB",
    legend_muted: "#9CA3AF",
    muted_border: "#475569",
    text_primary: "#E2E8F0",
    text_muted: "#64748B",
    text_subtle: "#94A3B8",
    empty_state_text: "#9CA3AF",
    accent: "#3B82F6",
    badge_fallback: "#EF4444",
    boundary_hues: [
        "#e0765b", "#4aa3df", "#7bbf6a", "#c07bd6", "#d9a441", "#4fc3b8",
    ],
};

static LIGHT: Palette = Palette {
    canvas_bg: "#FFFFFF",
    surface_bg: "#F1F5F9",
    border: "#CBD5E1",
    legend_bg: "#F8FAFC",
    legend_border: "#CBD5E1",
    legend_text: "#1E293B",
    legend_muted: "#64748B",
    muted_border: "#94A3B8",
    text_primary: "#1E293B",
    text_muted: "#64748B",
    text_subtle: "#475569",
    empty_state_text: "#64748B",
    accent: "#2563EB",
    badge_fallback: "#DC2626",
    boundary_hues: [
        "#c0492f", "#1d6fa5", "#4a8b3a", "#8b4aa3", "#a1720d", "#1d857a",
    ],
};

impl Theme {
    pub fn palette(self) -> &'static Palette {
        match self {
            Self::Dark => &DARK,
            Self::Light => &LIGHT,
        }
    }
}

impl Palette {
    pub fn boundary_hue(&self, index: usize) -> &'static str {
        self.boundary_hues[index % self.boundary_hues.len()]
    }
}
