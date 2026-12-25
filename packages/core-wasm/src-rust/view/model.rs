//! The model as tables (`types/ast.ts`), with the fields its readers in Rust need.

use std::borrow::Cow;
use std::collections::{BTreeMap, HashSet};
use std::ops::{Index, IndexMut};

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A node's place in [`Model::nodes`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct NodeAt(usize);

/// An edge's place in [`Model::edges`]. Two places in the slice with the same
/// one hold one edge, and not two that look alike.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct EdgeAt(usize);

/// A place in [`Model::storages`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct StorageAt(usize);

/// A place in [`Model::boundaries`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct BoundaryAt(usize);

/// Names a source range the host holds. Copies of one declaration have the same.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct LocAt(usize);

/// The nodes and edges of a model, or of the part a drawing is handed. Tables, so
/// that a deep model is no deep JSON. The extraction adds those it makes at the end.
#[derive(Default, Deserialize)]
pub struct Model {
    pub nodes: Vec<KrsNode>,
    pub edges: Vec<KrsEdge>,
    /// What clients store: `ClientResource` as the host wrote it.
    #[serde(default)]
    pub storages: Vec<Value>,
    /// Those of the top level and of all nodes.
    #[serde(default)]
    pub boundaries: Vec<BoundaryBlock>,
}

/// The lists of a `KrsFile`.
#[derive(Default, Deserialize)]
pub struct FileLists {
    pub systems: Vec<NodeAt>,
    pub services: Vec<NodeAt>,
    pub clients: Vec<NodeAt>,
    pub domains: Vec<NodeAt>,
    pub databases: Vec<NodeAt>,
    pub queues: Vec<NodeAt>,
    pub storages: Vec<NodeAt>,
}

impl FileLists {
    pub fn all_mut(&mut self) -> [&mut Vec<NodeAt>; 7] {
        [
            &mut self.systems,
            &mut self.services,
            &mut self.clients,
            &mut self.domains,
            &mut self.databases,
            &mut self.queues,
            &mut self.storages,
        ]
    }

    /// All top-level nodes, as `physicalTargetRoots()` orders them.
    pub fn roots(&self) -> Vec<NodeAt> {
        [
            &self.systems[..],
            &self.services,
            &self.clients,
            &self.domains,
            &self.databases,
            &self.queues,
            &self.storages,
        ]
        .concat()
    }

    /// The same as `facetWalkRoots()` orders them: the clients come before the services.
    pub fn facet_roots(&self) -> Vec<NodeAt> {
        [
            &self.systems[..],
            &self.clients,
            &self.services,
            &self.domains,
            &self.databases,
            &self.queues,
            &self.storages,
        ]
        .concat()
    }
}

/// How far the places of a model moved when it was put behind another.
pub struct Moved {
    nodes: usize,
    edges: usize,
    storages: usize,
    boundaries: usize,
}

impl Moved {
    pub fn nodes(&self, places: &mut [NodeAt]) {
        places.iter_mut().for_each(|at| at.0 += self.nodes);
    }

    pub fn boundaries(&self, places: &mut [BoundaryAt]) {
        places.iter_mut().for_each(|at| at.0 += self.boundaries);
    }

    fn node(&self, node: &mut KrsNode) {
        self.nodes(&mut node.children);
        self.nodes(node.original.as_mut_slice());
        self.boundaries(&mut node.boundaries);
        node.edges.iter_mut().for_each(|at| at.0 += self.edges);
        let storages = node.properties.resources.iter_mut();
        storages.for_each(|at| at.0 += self.storages);
    }
}

impl Model {
    /// Puts the tables of `other` behind these. The source ranges stay as they are: they
    /// are places in a table of the host, which has one for each file.
    pub fn append(&mut self, other: Model) -> Moved {
        let moved = Moved {
            nodes: self.nodes.len(),
            edges: self.edges.len(),
            storages: self.storages.len(),
            boundaries: self.boundaries.len(),
        };
        self.nodes.extend(other.nodes.into_iter().map(|mut node| {
            moved.node(&mut node);
            node
        }));
        self.edges.extend(other.edges.into_iter().map(|mut edge| {
            edge.written.iter_mut().for_each(|at| at.0 += moved.edges);
            edge
        }));
        self.storages.extend(other.storages);
        self.boundaries.extend(other.boundaries);
        moved
    }

    pub fn add_node(&mut self, node: KrsNode) -> NodeAt {
        self.nodes.push(node);
        NodeAt(self.nodes.len() - 1)
    }

    pub fn add_edge(&mut self, edge: KrsEdge) -> EdgeAt {
        self.edges.push(edge);
        EdgeAt(self.edges.len() - 1)
    }

    /// `roots` and all in them, each node before what is in it. What is in a node
    /// that `enters` refuses is left out.
    pub fn walk(&self, roots: &[NodeAt], enters: impl Fn(&KrsNode) -> bool) -> Vec<NodeAt> {
        let mut found = Vec::new();
        let mut open: Vec<_> = roots.iter().rev().copied().collect();
        while let Some(at) = open.pop() {
            found.push(at);
            if enters(&self[at]) {
                open.extend(self[at].children.iter().rev());
            }
        }
        found
    }

    /// Visits `roots` and all in them as [`Self::walk`] does, each with its path from the
    /// root on, which it is the end of.
    pub fn walk_paths<'m>(&'m self, roots: &[NodeAt], mut visit: impl FnMut(NodeAt, &[&'m str])) {
        let mut path = Vec::new();
        // Each with the length of the path around it.
        let mut open: Vec<_> = roots.iter().rev().map(|&at| (at, 0)).collect();
        while let Some((at, depth)) = open.pop() {
            path.truncate(depth);
            path.push(&*self[at].id);
            visit(at, &path);
            let children = self[at].children.iter().rev();
            open.extend(children.map(|&child| (child, depth + 1)));
        }
    }

    /// The children of a node that are of this kind.
    pub fn children_of_kind(&self, at: NodeAt, kind: &str) -> Vec<NodeAt> {
        let children = self[at].children.iter().copied();
        children.filter(|&child| self[child].kind == kind).collect()
    }

    /// The children the node's own view draws: an entity is on the entity view.
    pub fn drawn_children(&self, at: NodeAt) -> Vec<NodeAt> {
        let children = self[at].children.iter().copied();
        children
            .filter(|&child| self[child].kind != "entity")
            .collect()
    }

    pub fn ids_of(&self, nodes: &[NodeAt]) -> HashSet<&str> {
        nodes.iter().map(|&at| &*self[at].id).collect()
    }
}

impl Index<NodeAt> for Model {
    type Output = KrsNode;

    fn index(&self, at: NodeAt) -> &KrsNode {
        &self.nodes[at.0]
    }
}

impl IndexMut<EdgeAt> for Model {
    fn index_mut(&mut self, at: EdgeAt) -> &mut KrsEdge {
        &mut self.edges[at.0]
    }
}

impl Index<StorageAt> for Model {
    type Output = Value;

    fn index(&self, at: StorageAt) -> &Value {
        &self.storages[at.0]
    }
}

impl Index<BoundaryAt> for Model {
    type Output = BoundaryBlock;

    fn index(&self, at: BoundaryAt) -> &BoundaryBlock {
        &self.boundaries[at.0]
    }
}

impl Index<EdgeAt> for Model {
    type Output = KrsEdge;

    fn index(&self, at: EdgeAt) -> &KrsEdge {
        &self.edges[at.0]
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct KrsNode {
    pub kind: String,
    pub id: String,
    pub label: Option<String>,
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub annotations: Vec<String>,
    /// By the annotation, then by the name of the parameter.
    #[serde(rename = "annotationParams")]
    pub annotation_params: Option<BTreeMap<String, BTreeMap<String, String>>>,
    /// The ids of the facets the author put it in.
    #[serde(default)]
    pub facets: Vec<String>,
    /// Those declared in it, for its own canvas.
    #[serde(default)]
    pub boundaries: Vec<BoundaryAt>,
    /// Of a card: whether there is something in it.
    #[serde(default, rename = "hasChildren", skip_serializing)]
    pub has_children: bool,
    /// Those a system is drawn with, or whose annotations a card may take.
    #[serde(default)]
    pub children: Vec<NodeAt>,
    #[serde(default)]
    pub edges: Vec<EdgeAt>,
    #[serde(default)]
    pub properties: NodeProperties,
    /// `<Parent>.<Child>`, of a resource that names a table or the like.
    #[serde(rename = "ref")]
    pub reference: Option<ChildRef>,
    /// Of an entity.
    #[serde(rename = "tableRef")]
    pub table_ref: Option<ChildRef>,
    /// Of a resource.
    #[serde(rename = "authorId")]
    pub author_id: Option<String>,
    pub loc: Option<LocAt>,
    /// Of a copy a view made: the node of the host it is one of.
    #[serde(skip_deserializing)]
    pub original: Option<NodeAt>,
}

/// Its members are in the maps of the file.
#[derive(Clone, Debug, Deserialize)]
pub struct BoundaryBlock {
    pub id: String,
    pub label: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ChildRef {
    pub parent: String,
    pub child: String,
}

/// What only a card shows is kept as the JSON it came in.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct NodeProperties {
    pub description: Option<String>,
    #[serde(default)]
    pub links: Vec<Value>,
    /// Of a user.
    pub role: Option<String>,
    /// Of a client.
    #[serde(default)]
    pub resources: Vec<StorageAt>,
    /// Of a client.
    #[serde(default)]
    pub capabilities: Vec<Value>,
    /// Of a service: the ids of clients.
    #[serde(default)]
    pub delivers: Vec<String>,
    /// Of a resource.
    #[serde(default)]
    pub operations: Vec<ResourceOperation>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceOperation {
    pub verb: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decorated_as: Option<Vec<String>>,
}

impl EdgeAt {
    /// Whether it is one of the first `count` in the table, which are the host's.
    pub fn is_among(self, count: usize) -> bool {
        self.0 < count
    }
}

impl KrsNode {
    pub fn has_tag(&self, tag: &str) -> bool {
        has_tag(self.tags.as_deref(), tag)
    }

    pub fn annotation_param(&self, annotation: &str, name: &str) -> Option<&str> {
        let params = self.annotation_params.as_ref()?.get(annotation)?;
        params.get(name).map(String::as_str)
    }

    /// The label, or the id where the author gave none.
    pub fn name(&self) -> &str {
        self.label.as_ref().unwrap_or(&self.id)
    }

    /// The description, unless it is empty.
    pub fn description(&self) -> Option<&str> {
        let text = self.properties.description.as_deref();
        text.filter(|text| !text.is_empty())
    }
}

/// An edge as a canvas draws it: `KrsEdge` and the `CardEdge` of `card-edge.ts`.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KrsEdge {
    pub from: String,
    pub to: String,
    /// The segments of `to`, where the author wrote a path.
    pub to_path: Option<Vec<String>>,
    /// The path of the node this edge ends on.
    pub target: Option<Vec<String>>,
    pub label: Option<String>,
    pub kind: Option<String>,
    pub tags: Option<Vec<String>>,
    pub cyclic: Option<bool>,
    pub description: Option<String>,
    pub links: Option<Vec<Value>>,
    pub facets: Option<Vec<String>>,
    pub canonical_id: Option<String>,
    /// Whether the label is no text of the author's.
    #[serde(default)]
    pub synthetic_label: bool,
    pub author_id: Option<String>,
    pub loc: Option<LocAt>,
    /// Of an edge whose source is a ghost: the edge as the page of its source spells it.
    pub written: Option<EdgeAt>,
    /// The end the model names, where `to` is the card that holds it.
    #[serde(skip)]
    pub written_to: Option<String>,
}

impl KrsEdge {
    /// Whether the edge between two services comes from edges of their domains.
    pub fn is_implicit(&self) -> bool {
        has_tag(self.tags.as_deref(), "implicit")
    }
}

/// A node on a canvas: one of the model's, or a stub that stands for several.
pub type Card<'a> = Cow<'a, KrsNode>;

/// An edge on a canvas: one of the model's, or one turned to another end.
pub type CardEdge<'a> = Cow<'a, KrsEdge>;

fn has_tag(tags: Option<&[String]>, tag: &str) -> bool {
    tags.is_some_and(|tags| tags.iter().any(|own| own == tag))
}

/// Nodes and edges for the tests of the passes.
#[cfg(test)]
pub mod samples {
    use super::*;

    pub fn node<'a>(kind: &str, id: &str) -> Card<'a> {
        Cow::Owned(KrsNode {
            kind: kind.into(),
            id: id.into(),
            ..KrsNode::default()
        })
    }

    pub fn edges<'a>(pairs: &[(&str, &str)]) -> Vec<CardEdge<'a>> {
        let edge = |&(from, to): &(&str, &str)| {
            Cow::Owned(KrsEdge {
                from: from.into(),
                to: to.into(),
                kind: Some("sync".into()),
                ..KrsEdge::default()
            })
        };
        pairs.iter().map(edge).collect()
    }

    /// The model of these nodes and edges, given as JSON, with the nodes at `systems` as
    /// its systems. An edge is `[from, to, target]`.
    pub fn model_of(nodes: Value, edges: &[(&str, &str, &[&str])], systems: &[usize]) -> Sample {
        let edge = |&(from, to, target): &(&str, &str, &[&str])| KrsEdge {
            from: from.into(),
            to: to.into(),
            kind: Some("sync".into()),
            tags: Some(Vec::new()),
            target: Some(target.iter().map(|&id| id.into()).collect()),
            ..KrsEdge::default()
        };
        let model = Model {
            nodes: serde_json::from_value(nodes).unwrap(),
            edges: edges.iter().map(edge).collect(),
            storages: Vec::new(),
            boundaries: Vec::new(),
        };
        let file = FileLists {
            systems: systems.iter().map(|&at| NodeAt(at)).collect(),
            ..FileLists::default()
        };
        (model, file)
    }

    pub type Sample = (Model, FileLists);
}
