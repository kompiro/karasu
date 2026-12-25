//! The edges between the systems of the root view (`cross-system-edges.ts`).

use std::collections::{HashMap, HashSet};

use super::collapse_stub::{Remap, add_facets};
use super::edge_points::facing_anchors;
use super::edge_routing_bundles::mark_parallel_bundles;
use super::geometry::Rect;
use super::layout_types::{LayoutEdge, LayoutNode, Nodes};
use super::port_frame::{Ports, seat_straight_ends};
use crate::group_key::boundary_scope_key;
use crate::ordered_map::OrderedMap;
use crate::view::model::{EdgeAt, KrsNode, Model, NodeAt};
use crate::view::view_slice::ViewSlice;

/// The key of a card of the root view: two systems may have one of the same id.
pub fn card_key(system: &str, id: &str) -> String {
    boundary_scope_key(&[system, id])
}

/// The edges a system declares, with those its children declare from themselves.
pub fn with_child_anchored_edges(model: &Model, system: &KrsNode) -> Vec<EdgeAt> {
    let children = system.children.iter().map(|&at| &model[at]);
    let anchored = children.flat_map(|child| {
        let own = child.edges.iter().copied();
        own.filter(|&at| model[at].from == child.id)
    });
    system.edges.iter().copied().chain(anchored).collect()
}

/// Where the ends of the edges between systems are, found out frame by frame.
pub struct CrossSystemRemap<'a> {
    view: &'a ViewSlice,
    model: &'a Model,
    /// The system each edge was declared in.
    source: HashMap<EdgeAt, NodeAt>,
    /// The stub of each folded card, by its key.
    scoped: HashMap<String, String>,
    /// The same by the id alone; `None` where two systems disagree.
    unscoped: HashMap<&'a str, Option<String>>,
    drawn_in_frame: HashSet<EdgeAt>,
}

impl<'a> CrossSystemRemap<'a> {
    pub fn new(view: &'a ViewSlice, model: &'a Model) -> Self {
        let source = view.systems.iter().flat_map(|&system| {
            let edges = with_child_anchored_edges(model, &model[system]);
            edges.into_iter().map(move |edge| (edge, system))
        });
        Self {
            view,
            model,
            source: source.collect(),
            scoped: HashMap::new(),
            unscoped: HashMap::new(),
            drawn_in_frame: HashSet::new(),
        }
    }

    pub fn record_system_folds(
        &mut self,
        system: &str,
        nodes: impl IntoIterator<Item = &'a KrsNode>,
        remap: &Remap,
    ) {
        for node in nodes {
            let stub = remap.of(&node.id);
            if stub == node.id {
                continue;
            }
            self.scoped.insert(card_key(system, &node.id), stub.into());
            let known = self
                .unscoped
                .entry(&node.id)
                .or_insert_with(|| Some(stub.into()));
            if known.as_deref() != Some(stub) {
                *known = None;
            }
        }
    }

    /// The edges from a card of `system` to inside another of its cards. They are
    /// drawn in its frame.
    pub fn claim_frame_paths(&mut self, system: NodeAt) -> Vec<EdgeAt> {
        let (view, model) = (self.view, self.model);
        let holds = |system: NodeAt, id: &str| {
            // Compare mode keeps a removed card in the slice only.
            let cards = match view.systems.first() == Some(&system) {
                true => &view.child_nodes,
                false => &model[system].children,
            };
            cards.iter().any(|&card| model[card].id == id)
        };
        let is_own = |at: &EdgeAt| {
            let edge = &model[*at];
            let Some([target_system, card, ..]) = edge.target.as_deref() else {
                return false;
            };
            if *target_system != model[system].id || *card == edge.from || !holds(system, card) {
                return false;
            }
            if let Some(&source) = self.source.get(at) {
                return source == system;
            }
            // An edge removed since names no system: it is this one's if only this
            // one has the card.
            let systems = view.systems.iter();
            let holders: Vec<&NodeAt> = systems.filter(|&&own| holds(own, &edge.from)).collect();
            holders == [&system]
        };
        let own: Vec<EdgeAt> = view
            .cross_system_edges
            .iter()
            .copied()
            .filter(is_own)
            .collect();
        self.drawn_in_frame.extend(&own);
        own
    }

    /// The card `id` was folded into, or itself.
    fn of(&self, system: Option<&str>, id: &str) -> String {
        let stub = match system {
            Some(system) => self.scoped.get(&card_key(system, id)),
            None => self.unscoped.get(id).and_then(Option::as_ref),
        };
        stub.map_or(id, String::as_str).into()
    }

    /// The edges not drawn in a frame, straight between the sides that face each
    /// other. `nodes` are the cards of all systems, and `ports` theirs.
    pub fn layout_cross_system_edges(
        &self,
        nodes: &Nodes,
        ports: Option<&Ports>,
    ) -> Vec<LayoutEdge> {
        let cards = RootCards::new(nodes);
        let mut out: Vec<LayoutEdge> = Vec::new();
        // The system each edge of `out` starts in.
        let mut sources: Vec<Option<&str>> = Vec::new();
        // An edge that was turned stands for all between the same two cards.
        let mut folded: HashMap<FoldedLine, usize> = HashMap::new();
        for &at in &self.view.cross_system_edges {
            if self.drawn_in_frame.contains(&at) {
                continue;
            }
            let edge = &self.model[at];
            let source = self
                .source
                .get(&at)
                .map(|&system| self.model[system].id.as_str());
            let written = std::slice::from_ref(&edge.to);
            let target = edge.target.as_deref().unwrap_or(written);
            let Some(system) = target.first() else {
                continue;
            };
            // The root view draws the children of a system: the service, for a
            // target inside it.
            let service = target.get(1).unwrap_or(system);
            let from = self.of(source, &edge.from);
            let card = self.of(Some(system), service);
            let is_target_folded = card != *service;
            let is_folded = is_target_folded || from != edge.from;
            let to = match is_target_folded {
                true => format!("{system}.{card}"),
                false => edge.to.clone(),
            };
            let target_system = (target.len() > 1).then_some(system.as_str());
            let (Some((from_key, from_node)), Some((to_key, to_node))) =
                (cards.find(source, &from), cards.find(target_system, &card))
            else {
                continue;
            };
            if is_folded {
                let key = (source, from.clone(), to.clone(), edge.kind.as_deref());
                if let Some(&at) = folded.get(&key) {
                    let facets = &mut out[at].detail.facets;
                    add_facets(facets, edge.facets.as_deref().unwrap_or_default());
                    continue;
                }
                folded.insert(key, out.len());
            }
            let (from_point, to_point) = facing_anchors(&from_node.rect, &to_node.rect);
            let mut drawn = match is_folded {
                true => {
                    let mut line = LayoutEdge::straight(from, to, from_point, to_point);
                    line.kind.clone_from(&edge.kind);
                    line.detail.facets.clone_from(&edge.facets);
                    line
                }
                false => edge.drawn(&from, &to, from_point, to_point),
            };
            if let Some(ports) = ports {
                let seat = |key: &str, node: &'_ LayoutNode| Some((node.rect, ports.get(key)?));
                let seats = [seat(from_key, from_node), seat(to_key, to_node)];
                let seats = seats
                    .each_ref()
                    .map(|seat| seat.as_ref().map(|(rect, own)| (rect, *own)));
                seat_straight_ends(&mut drawn, seats);
            }
            drawn.detail.from_key = Some(from_key.into());
            drawn.detail.to_key = Some(to_key.into());
            out.push(drawn);
            sources.push(source);
        }

        // Two systems may both have an `Api` with an edge to one service of a third.
        let mut by_source: OrderedMap<Option<&str>, Vec<&mut LayoutEdge>> = OrderedMap::default();
        for (edge, source) in out.iter_mut().zip(sources) {
            by_source.or_default(source).push(edge);
        }
        for (source, edges) in by_source.into_entries() {
            let rect_of = |id: &str| -> Option<Rect> { Some(cards.find(source, id)?.1.rect) };
            mark_parallel_bundles(edges, rect_of);
        }
        out
    }
}

/// The system a line starts in, its ends and its arrow.
type FoldedLine<'a> = (Option<&'a str>, String, String, Option<&'a str>);

/// The cards of the root view.
struct RootCards<'a> {
    nodes: &'a Nodes,
    /// By the id alone; `None` where several systems have it.
    by_id: HashMap<&'a str, Option<(&'a str, &'a LayoutNode)>>,
}

impl<'a> RootCards<'a> {
    fn new(nodes: &'a Nodes) -> Self {
        let mut by_id = HashMap::new();
        for (key, node) in nodes.entries() {
            by_id
                .entry(node.id.as_str())
                .and_modify(|own| *own = None)
                .or_insert(Some((key.as_str(), node)));
        }
        Self { nodes, by_id }
    }

    /// The card `id` of a system with its key, or the only one of that id where the
    /// system is not known.
    fn find(&self, system: Option<&str>, id: &str) -> Option<(&'a str, &'a LayoutNode)> {
        match system {
            Some(system) => {
                let (key, node) = self.nodes.get_key_value(&card_key(system, id))?;
                Some((key, node))
            }
            None => *self.by_id.get(id)?,
        }
    }
}
