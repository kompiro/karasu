//! The style a card is drawn with (`node-style.ts`).

use super::layout_types::{LayoutNode, by_id};
use super::resolved_styles::{NodeStyle, ResolvedStyles};
use crate::parser::node_path::node_path_ref_id;

/// The key of a node's style: a node with annotations may have one of its own.
pub fn node_style_key(id: &str, annotations: &[String]) -> String {
    let mut sorted: Vec<&str> = annotations.iter().map(String::as_str).collect();
    sorted.sort_by(|a, b| by_id(a, b));
    format!("{id}@{}", sorted.join(","))
}

/// The style of the node at `path`, which one of the same id elsewhere does not
/// share; else that of the id.
pub fn resolve_node_style<'a>(
    styles: &'a ResolvedStyles,
    id: &str,
    annotations: &[String],
    path: Option<&[String]>,
) -> &'a NodeStyle {
    let own = named_style(styles, id, annotations, path);
    own.unwrap_or(&styles.default_node_style)
}

/// The style of a card, which the sheets name by the id it has in the model.
pub fn resolve_card_style<'a>(styles: &'a ResolvedStyles, node: &LayoutNode) -> &'a NodeStyle {
    let own = named_style(styles, &node.id, &node.card.annotations, node.style_path());
    own.or_else(|| styles.nodes.get(node.model_id()))
        .unwrap_or(&styles.default_node_style)
}

fn named_style<'a>(
    styles: &'a ResolvedStyles,
    id: &str,
    annotations: &[String],
    path: Option<&[String]>,
) -> Option<&'a NodeStyle> {
    let own = path.and_then(|path| styles.nodes_by_path.get(&node_path_ref_id(path)));
    let annotated = || match annotations {
        [] => None,
        _ => styles.nodes.get(&node_style_key(id, annotations)),
    };
    own.or_else(annotated).or_else(|| styles.nodes.get(id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_annotations_of_a_key_are_sorted() {
        let annotations = ["new", "critical"].map(String::from);
        assert_eq!(node_style_key("api", &annotations), "api@critical,new");
    }
}
