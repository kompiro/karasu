//! The cards of a canvas: their size, and what is on them (`layout-measure.ts`).

use std::rc::Rc;

use super::description_summary::summarize_description;
use super::geometry::Rect;
use super::inherited_annotations::InheritedAnnotations;
use super::layer_layout_logics::Size;
use super::layout_constants::DisplayMode;
use super::layout_options::LayoutOptions;
use super::layout_types::{BandSide, CardDetail, CardProperties, LayoutNode};
use super::shapes::ShapeInsets;
use super::text_measure::{
    CHAR_WIDTH, DESC_MAX_CONTENT_WIDTH, DESC_MAX_LINES, DESCRIPTION_FONT_RATIO, LINE_HEIGHT,
    NODE_PADDING_X, NODE_PADDING_Y, estimate_text_width, meta_chip_width, team_chip_text,
    wrap_to_width,
};
use crate::group_key::team_path_of;
use crate::ordered_map::OrderedMap;
use crate::view::model::{KrsNode, Model};

const ICON_CARD_WIDTH: f64 = 160.0;
const ICON_CARD_HEIGHT_WITH_DESC: f64 = 100.0;
const ICON_CARD_HEIGHT_NO_DESC: f64 = 56.0;
const INFO_BUTTON_WIDTH: f64 = 24.0;
const MIN_CONTENT_WIDTH: f64 = 80.0;
/// How near the size of a card comes to what its shape asks for, and in how many
/// steps at most: the insets grow with the card.
const INSET_TOLERANCE: f64 = 0.25;
const INSET_STEPS: usize = 25;

/// The team a card names as its owner.
#[derive(Debug)]
pub struct CardOwner {
    pub id: String,
    /// Organization first; `None` where the owners are given by bare ids.
    pub path: Option<Vec<String>>,
    pub label: String,
}

/// Measures and makes the cards of one view.
pub struct CardMaker<'a> {
    pub options: &'a LayoutOptions<'a>,
    pub inherited: InheritedAnnotations<'a>,
    /// The labels of the cards that show a table, a queue or a bucket.
    pub resource_labels: &'a OrderedMap<String, String>,
}

/// What a card takes besides its node.
#[derive(Default)]
pub struct CardInput<'s> {
    pub label: &'s str,
    pub annotations: &'s [String],
    pub owner: Option<CardOwner>,
    pub rect: Rect,
    pub sub_label: Option<&'s str>,
    pub ghost: bool,
    pub ghost_band: Option<BandSide>,
    pub path: Option<Vec<String>>,
    pub source_path: Option<&'s [String]>,
}

impl<'a> CardMaker<'a> {
    /// The node's own annotations, or those of the service around it.
    pub fn effective_annotations<'s>(&'s self, node: &'s KrsNode) -> &'s [String] {
        match &node.annotations[..] {
            [] => self
                .inherited
                .get(node.id.as_str())
                .copied()
                .unwrap_or_default(),
            own => own,
        }
    }

    pub fn drawn_label<'s>(&'s self, node: &'s KrsNode) -> &'s str {
        let resource = self.resource_labels.get(&node.id);
        resource.map_or(node.name(), String::as_str)
    }

    /// The owner of the node with this path (`node_path_ref_id`).
    pub fn owner_of(&self, kind: &str, path_id: &str) -> Option<CardOwner> {
        if !matches!(kind, "service" | "domain" | "client") {
            return None;
        }
        let key = self.options.owner_index?.get(path_id)?;
        let path = team_path_of(key);
        let id = path.as_ref().and_then(|path| path.last()).unwrap_or(key);
        let labels = self.options.render.team_labels.as_ref();
        let label = labels.and_then(|labels| labels.get(key)).unwrap_or(id);
        Some(CardOwner {
            id: id.clone(),
            label: label.clone(),
            path,
        })
    }

    pub fn measure(
        &self,
        node: &KrsNode,
        owner: Option<&CardOwner>,
        path: Option<&[String]>,
    ) -> Size {
        if self.options.display_mode == DisplayMode::Icon {
            let height = match node.description() {
                Some(_) => ICON_CARD_HEIGHT_WITH_DESC,
                None => ICON_CARD_HEIGHT_NO_DESC,
            };
            return Size {
                width: ICON_CARD_WIDTH,
                height,
            };
        }
        let content = padded_content_size(node, self.drawn_label(node), owner);
        let annotations = self.effective_annotations(node);
        let shape = self.options.shape_for_node(&node.id, annotations, path);
        let icons = self.options.icons;
        grown_for_shape(content, |size| {
            icons.content_inset(shape, size.width, size.height)
        })
    }
}

/// The size of what is on the card, with the padding of a plain box. Beside the
/// description there is the room of the info button.
fn padded_content_size(node: &KrsNode, label: &str, owner: Option<&CardOwner>) -> Size {
    const DESCRIPTION_CHAR_WIDTH: f64 = CHAR_WIDTH * DESCRIPTION_FONT_RATIO;
    let properties = &node.properties;
    let description = node.description().map(summarize_description);
    let description = description.filter(|text| !text.is_empty());
    let role = properties.role.as_deref();
    let role = role.filter(|role| node.kind == "user" && !role.is_empty());
    let link_count = properties.links.len();
    let (resources, capabilities) = match node.kind.as_str() {
        "client" => (properties.resources.len(), properties.capabilities.len()),
        _ => (0, 0),
    };

    let description_width = description.as_ref().map_or(0.0, |text| {
        estimate_text_width(text, DESCRIPTION_CHAR_WIDTH).min(DESC_MAX_CONTENT_WIDTH)
    });
    let role_width = role.map_or(0.0, |role| {
        estimate_text_width(role, DESCRIPTION_CHAR_WIDTH)
    });
    let mut meta_width = 0.0;
    if link_count > 0 {
        meta_width += meta_chip_width(&link_count.to_string());
    }
    if let Some(owner) = owner {
        if meta_width > 0.0 {
            meta_width += CHAR_WIDTH;
        }
        meta_width += meta_chip_width(&team_chip_text(&owner.label));
    }
    let badge_width = |count: usize| match count {
        0 => 0.0,
        _ => meta_chip_width(&format!("×{count}")),
    };
    let has_info_button = node.has_children && description.is_some();
    let info_button = if has_info_button {
        INFO_BUTTON_WIDTH
    } else {
        0.0
    };
    let width = estimate_text_width(label, CHAR_WIDTH)
        .max(description_width)
        .max(role_width)
        .max(meta_width)
        .max(badge_width(resources))
        .max(badge_width(capabilities))
        .max(MIN_CONTENT_WIDTH)
        + NODE_PADDING_X * 2.0
        + info_button;

    let description_lines = description.map_or(0, |text| {
        let room = width - NODE_PADDING_X * 2.0;
        wrap_to_width(&text, room, DESCRIPTION_CHAR_WIDTH, DESC_MAX_LINES).len()
    });
    let other_lines = [
        role.is_some(),
        resources > 0,
        capabilities > 0,
        link_count > 0 || owner.is_some(),
    ];
    let other_lines = other_lines.into_iter().filter(|&has_line| has_line).count();
    Size {
        width,
        height: LINE_HEIGHT * (1 + description_lines + other_lines) as f64 + NODE_PADDING_Y * 2.0,
    }
}

/// The size of the card where its shape asks for more than the padding.
fn grown_for_shape(padded: Size, inset: impl Fn(Size) -> Option<ShapeInsets>) -> Size {
    let content = Size {
        width: padded.width - NODE_PADDING_X * 2.0,
        height: padded.height - NODE_PADDING_Y * 2.0,
    };
    let mut size = padded;
    for _ in 0..INSET_STEPS {
        let Some(insets) = inset(size) else {
            break;
        };
        // One side after the other, as in TypeScript: the last digit can order two edges.
        let width =
            content.width + insets.left.max(NODE_PADDING_X) + insets.right.max(NODE_PADDING_X);
        let height =
            content.height + insets.top.max(NODE_PADDING_Y) + insets.bottom.max(NODE_PADDING_Y);
        if width <= size.width + INSET_TOLERANCE && height <= size.height + INSET_TOLERANCE {
            break;
        }
        size.width = size.width.max(width);
        size.height = size.height.max(height);
    }
    size
}

/// The card of a node, which edges name by `id`.
pub fn make_layout_node(model: &Model, node: &KrsNode, id: &str, input: CardInput) -> LayoutNode {
    let (team, team_path, team_label) = match input.owner {
        Some(CardOwner { id, path, label }) => (Some(id), path, Some(label)),
        None => (None, None, None),
    };
    let properties = &node.properties;
    let is_client = node.kind == "client";
    let resources = properties.resources.iter().filter(|_| is_client);
    let capabilities = properties.capabilities.iter().filter(|_| is_client);
    let card = CardDetail {
        kind: node.kind.clone(),
        path: input.path,
        model_id: None,
        label: input.label.into(),
        tags: node.tags.clone(),
        annotations: input.annotations.to_vec(),
        properties: CardProperties {
            description: properties.description.clone(),
            links: properties.links.clone(),
            role: properties.role.clone().filter(|_| node.kind == "user"),
            team,
            team_path,
            team_label,
            resources: resources.map(|&at| model[at].clone()).collect(),
            capabilities: capabilities.cloned().collect(),
        },
        description_summary: node.description().map(summarize_description),
        link_count: properties.links.len(),
        has_children: node.has_children,
        has_description: node.description().is_some(),
        sub_label: input.sub_label.map(String::from),
    };
    LayoutNode {
        id: id.into(),
        rect: input.rect,
        ghost: input.ghost,
        ghost_band: input.ghost_band,
        source_path: input.source_path.map(<[String]>::to_vec),
        card: Rc::new(card),
        degraded_boundaries: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::super::shapes::shape_content_inset;
    use super::*;
    use crate::view::model::samples::node;

    #[test]
    fn a_card_holds_its_longest_line_and_each_line_once() {
        let mut node = node("client", "web").into_owned();
        let plain = padded_content_size(&node, "web", None);
        assert_eq!((plain.width, plain.height), (160.0, 66.0));
        node.properties.capabilities = vec!["camera".into()];
        node.properties.links = vec!["https://example.com".into()];
        let owner = CardOwner {
            id: "web-team".into(),
            path: None,
            label: "Web".into(),
        };
        let full = padded_content_size(&node, "web", Some(&owner));
        assert_eq!(full.height - plain.height, LINE_HEIGHT * 2.0);
    }

    #[test]
    fn a_shape_grows_until_its_insets_leave_the_content_room() {
        let padded = Size {
            width: 280.0,
            height: 66.0,
        };
        let of = |shape| move |size: Size| shape_content_inset(shape, size.width, size.height);
        let card = grown_for_shape(padded, of("hexagon"));
        // The insets take a fifth of the width on either side.
        assert!((card.width * 0.6 - 200.0).abs() < 0.5, "{card:?}");
        assert_eq!(grown_for_shape(padded, of("box")).width, 280.0);
    }

    #[test]
    fn the_sides_of_a_shape_are_added_one_after_the_other() {
        let padded = Size {
            width: 255.9,
            height: 66.0,
        };
        let insets = |_| {
            Some(ShapeInsets {
                top: 0.0,
                right: 40.2,
                bottom: 0.0,
                left: 40.1,
            })
        };
        // Both sides at once give 256.20000000000005.
        assert_eq!(grown_for_shape(padded, insets).width, 256.2);
    }
}
