//! Which nodes the edges of a block can reach
//! (`packages/core/src/resolver/edge-endpoint.ts`).

use std::cell::OnceCell;
use std::collections::HashSet;

use crate::ast::NodeKind;
use crate::parser::reference_validation::{DeclaredNodes, NodeAt};

/// The children of one block, for the questions asked once per edge.
#[derive(Default)]
struct Children<'f> {
    by_kind_and_id: HashSet<(NodeKind, &'f str)>,
    /// Those the block's own view draws: an entity is on the entity view instead.
    drawn: HashSet<&'f str>,
}

pub struct EdgeEndpointIndex<'d, 'f, 't> {
    pub declared: &'d DeclaredNodes<'f, 't>,
    /// Per node, made when it is first asked for.
    children: Vec<OnceCell<Box<Children<'f>>>>,
    /// Per path, the kinds declared there inside a system, one bit each.
    inside_system: Vec<u16>,
}

fn bit(kind: NodeKind) -> u16 {
    1 << kind as u16
}

impl<'d, 'f, 't> EdgeEndpointIndex<'d, 'f, 't> {
    pub fn new(declared: &'d DeclaredNodes<'f, 't>) -> Self {
        let nodes = &declared.nodes;
        let mut inside_system = vec![0; declared.path_count()];
        for node in nodes {
            if node.depth > 1 && nodes[node.root].node.kind == NodeKind::System {
                inside_system[node.path_id] |= bit(node.node.kind);
            }
        }
        Self {
            declared,
            children: (0..nodes.len()).map(|_| OnceCell::new()).collect(),
            inside_system,
        }
    }

    fn children(&self, at: NodeAt) -> &Children<'f> {
        self.children[at].get_or_init(|| {
            let children = &self.declared.nodes[at].node.children;
            let drawn = children
                .iter()
                .filter(|child| child.kind != NodeKind::Entity);
            Box::new(Children {
                by_kind_and_id: children.iter().map(|c| (c.kind, &*c.id)).collect(),
                drawn: drawn.map(|child| &*child.id).collect(),
            })
        })
    }

    pub fn draws_child(&self, container: NodeAt, id: &str) -> bool {
        self.children(container).drawn.contains(id)
    }

    /// Whether the node's path is that of a child of `container`.
    pub fn is_child(&self, at: NodeAt, container: NodeAt) -> bool {
        let nodes = &self.declared.nodes;
        nodes[at]
            .parent
            .is_some_and(|parent| nodes[parent].path_id == nodes[container].path_id)
    }

    /// Whether a node of this kind at this path is declared inside a system. A
    /// top-level block can share its id with a system, and then their contents
    /// share their paths.
    fn is_inside_system(&self, at: NodeAt) -> bool {
        let node = &self.declared.nodes[at];
        self.inside_system[node.path_id] & bit(node.node.kind) != 0
    }

    /// Whether `target` stands beside `container` on a canvas: a child of the
    /// same block, or a top-level block beside another. The container is its own
    /// peer. The peers of a system are its children and the top-level domains.
    pub fn is_peer(&self, container: NodeAt, target: NodeAt) -> bool {
        let nodes = &self.declared.nodes;
        let (block, other) = (&nodes[container], &nodes[target]);
        let key = (other.node.kind, &*other.node.id);
        let holds = |parent: NodeAt| {
            self.is_child(target, parent) && self.children(parent).by_kind_and_id.contains(&key)
        };
        if block.node.kind == NodeKind::System {
            return holds(container) || (other.depth == 1 && other.node.kind == NodeKind::Domain);
        }
        if other.path_id == block.path_id && other.node.kind == block.node.kind {
            return true;
        }
        match block.parent {
            Some(parent) => holds(parent),
            None => self.is_framed_orphan(container) && self.is_framed_orphan(target),
        }
    }

    /// Whether a top-level block is drawn in the frame of blocks without a
    /// system. A client is not.
    fn is_framed_orphan(&self, at: NodeAt) -> bool {
        let node = &self.declared.nodes[at];
        node.depth == 1 && !matches!(node.node.kind, NodeKind::System | NodeKind::Client)
    }

    /// Whether some view draws an edge declared in `container` that ends on `target`.
    pub fn draws_edge_target(
        &self,
        container: NodeAt,
        from: &str,
        reference: &[&str],
        target: NodeAt,
    ) -> bool {
        let nodes = &self.declared.nodes;
        let (block, other) = (&nodes[container], &nodes[target]);
        let (kind, other_kind) = (block.node.kind, other.node.kind);
        let is_path = reference.len() > 1;
        let framed = self.is_inside_system(target);
        let same_frame = framed == self.is_inside_system(container)
            && (!framed || nodes[block.root].node.id == nodes[other.root].node.id);

        // A top-level client is drawn on no frame, not even beside itself.
        if block.depth == 1 && kind == NodeKind::Client {
            return false;
        }
        if kind == NodeKind::Entity {
            let reached = if is_path {
                same_frame
            } else {
                self.is_peer(container, target)
            };
            return other_kind == NodeKind::Entity && reached;
        }
        if is_path {
            // Only a whole path from a system names something a frame can hold.
            if !framed || reference.len() != other.depth {
                return false;
            }
            if kind == NodeKind::System {
                return true;
            }
            let at_system = block
                .parent
                .is_none_or(|parent| nodes[parent].node.kind == NodeKind::System);
            // An edge of a service or a domain has to start at it.
            let at_source =
                matches!(kind, NodeKind::Service | NodeKind::Domain) || from == block.node.id;
            if at_system && at_source {
                return true;
            }
        }
        if self.is_peer(container, target) {
            return other_kind != NodeKind::Entity;
        }
        if self.is_child(target, container)
            && self.draws_child(container, from)
            && self.draws_child(container, &other.node.id)
        {
            return true;
        }
        let depth_in_service = if framed { 3 } else { 2 };
        kind == NodeKind::Domain
            && other_kind == NodeKind::Domain
            && same_frame
            && block.depth == depth_in_service
            && other.depth == depth_in_service
    }
}
