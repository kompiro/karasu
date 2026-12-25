//! The resources on the page of a domain, and what the views know of a resource from what
//! it names (`view/resource-promotion.ts`).

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::edge_key::edge_key;
use super::model::{EdgeAt, KrsEdge, KrsNode, Model, NodeAt, ResourceOperation};
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_key;
use crate::resolver::resource_entity::EntityResolver;
use crate::spec::physical_targets::PhysicalTargets;

/// The tags of resources by their id.
pub type InferredTags = OrderedMap<String, &'static str>;

fn is_write_operation(operations: &[ResourceOperation]) -> bool {
    let writes = |verb: &String| matches!(verb.as_str(), "create" | "update" | "delete");
    operations.iter().any(|operation| {
        if operation.decorated_as.is_empty() {
            writes(&operation.verb)
        } else {
            operation.decorated_as.iter().any(writes)
        }
    })
}

pub fn build_resource_inferred_tags(model: &Model, targets: &PhysicalTargets) -> InferredTags {
    let mut tags = InferredTags::default();
    for (block, leaves) in targets.infra.entries() {
        for (id, leaf) in leaves.entries() {
            let tag = match &*model[*leaf].kind {
                "table" => "table",
                "queue-item" => "queue",
                "bucket" => "storage",
                _ => continue,
            };
            tags.set(node_path_key(&[block, id]), tag);
        }
    }
    tags
}

/// The labels of resources by their id: that of the leaf, or what a client calls its
/// storage.
pub fn build_resource_labels(
    model: &Model,
    targets: &PhysicalTargets,
) -> OrderedMap<String, String> {
    let mut labels = OrderedMap::default();
    for (block, leaves) in targets.infra.entries() {
        for (id, leaf) in leaves.entries() {
            labels.set(node_path_key(&[block, id]), model[*leaf].name().into());
        }
    }
    let text = |value: &Value| value.as_str().unwrap_or_default().to_string();
    for (client, storages) in targets.clients.entries() {
        for (id, storages) in storages.entries() {
            if let [only] = storages[..] {
                let storage = &model[only];
                let (name, kind) = (text(&storage["name"]), text(&storage["storageKind"]));
                labels.set(node_path_key(&[client, id]), format!("{name} ({kind})"));
            }
        }
    }
    labels
}

/// The nodes of the model as the pages show them: a resource without tags has the one of
/// what it names, and what is around it is a copy with the copy in it. Each copy is made
/// once.
pub struct TaggedNodes {
    pub tags: InferredTags,
    shown_as: HashMap<NodeAt, NodeAt>,
}

impl TaggedNodes {
    pub fn new(tags: InferredTags) -> Self {
        Self {
            tags,
            shown_as: HashMap::new(),
        }
    }

    /// Each node there is a copy of, and the copy.
    pub fn copies(&self) -> impl Iterator<Item = (NodeAt, NodeAt)> {
        let shown = self.shown_as.iter().map(|(&of, &at)| (of, at));
        shown.filter(|(of, at)| of != at)
    }

    pub fn show_all(&mut self, model: &mut Model, nodes: &[NodeAt]) -> Vec<NodeAt> {
        nodes.iter().map(|&at| self.show(model, at)).collect()
    }

    fn show(&mut self, model: &mut Model, root: NodeAt) -> NodeAt {
        // A node is made after all that is in it.
        let mut open = vec![(root, false)];
        while let Some((at, is_ready)) = open.pop() {
            if self.shown_as.contains_key(&at) {
                continue;
            }
            if is_ready {
                let shown = self.with_shown_children(model, at);
                self.shown_as.insert(at, shown);
            } else {
                open.push((at, true));
                open.extend(model[at].children.iter().map(|&child| (child, false)));
            }
        }
        self.shown_as[&root]
    }

    fn with_shown_children(&self, model: &mut Model, at: NodeAt) -> NodeAt {
        let node = &model[at];
        let children = node.children.iter().map(|child| self.shown_as[child]);
        let children: Vec<_> = children.collect();
        let is_untagged = node.tags.as_ref().is_none_or(Vec::is_empty);
        let infers = node.kind == "resource" && is_untagged && node.reference.is_some();
        let tag = self.tags.get(&node.id).filter(|_| infers);
        if tag.is_none() && children == node.children {
            return at;
        }
        let tags = match tag {
            Some(&tag) => Some(vec![tag.into()]),
            None => node.tags.clone(),
        };
        let copy = KrsNode {
            tags,
            children,
            ..node.clone()
        };
        model.add_node(copy)
    }
}

/// The cards on the page of `container`. On that of a domain the resources of its
/// usecases are cards too, with an edge from each usecase, which is added to `edges`. Of
/// two edges between the same two the later one counts, at the place of the first.
pub fn collect_promoted_children(
    model: &mut Model,
    container: NodeAt,
    edges: &mut Vec<EdgeAt>,
    shown: &mut TaggedNodes,
    resolver: &EntityResolver,
) -> Vec<NodeAt> {
    let children = model.drawn_children(container);
    let mut resources = Vec::new();
    let mut resource_edges: OrderedMap<String, KrsEdge> = OrderedMap::default();
    let is_domain = model[container].kind == "domain";
    let usecases = children.iter().map(|&at| (at, &model[at]));
    let mut ids = HashSet::new();
    for (at, usecase) in usecases.filter(|(_, node)| is_domain && node.kind == "usecase") {
        for at in model.children_of_kind(at, "resource") {
            let resource = &model[at];
            if resource.reference.is_none() && resolver.entity_of(model, resource).is_none() {
                continue;
            }
            if ids.insert(&*resource.id) {
                resources.push(at);
            }
            let is_write = is_write_operation(&resource.properties.operations);
            let (tag, label) = if is_write {
                ("write", "W")
            } else {
                ("read", "R")
            };
            let edge = KrsEdge {
                from: usecase.id.clone(),
                to: resource.id.clone(),
                kind: Some("sync".into()),
                tags: Some(vec![tag.into()]),
                label: Some(label.into()),
                synthetic_label: true,
                loc: resource.loc,
                author_id: resource.author_id.clone(),
                ..KrsEdge::default()
            };
            resource_edges.set(edge_key(&edge.from, &edge.to), edge);
        }
    }
    let mut cards = shown.show_all(model, &children);
    cards.extend(shown.show_all(model, &resources));
    let resource_edges = resource_edges.into_entries().into_iter();
    edges.extend(resource_edges.map(|(_, edge)| model.add_edge(edge)));
    cards
}
