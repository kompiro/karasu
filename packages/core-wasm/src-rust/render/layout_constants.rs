//! The distances of a layout (`layout-constants.ts`).

use serde::Deserialize;

pub const CONTAINER_PADDING: f64 = 40.0;
pub const CONTAINER_LABEL_HEIGHT: f64 = 30.0;
pub const GHOST_MARGIN: f64 = 30.0;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DisplayMode {
    #[default]
    Shape,
    /// Every card is a small one of a fixed size.
    Icon,
}

#[derive(Clone, Copy, Debug)]
pub struct Gaps {
    pub layer: f64,
    pub node: f64,
    /// The width a row may take before a wider one is tried.
    pub max_layer_width: f64,
}

impl DisplayMode {
    pub fn gaps(self) -> Gaps {
        match self {
            Self::Shape => Gaps {
                layer: 120.0,
                node: 60.0,
                max_layer_width: 1200.0,
            },
            Self::Icon => Gaps {
                layer: 80.0,
                node: 36.0,
                max_layer_width: 1040.0,
            },
        }
    }
}
