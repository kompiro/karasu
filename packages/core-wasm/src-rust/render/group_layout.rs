//! Stacks the groups of a canvas into bands of layers (`group-layout.ts`).

use std::collections::{HashMap, HashSet};

use super::group_collapse::GroupIndex;
use super::layer_assignment::Layers;
use super::layout_options::Membership;
use crate::ordered_map::OrderedMap;
use crate::view::model::CardEdge;

pub struct GroupedNode<'a> {
    pub id: &'a str,
    pub group_id: Option<&'a str>,
    /// The band of a card without a group, from top to bottom.
    pub ungrouped_rank: usize,
    /// All the groups the card is in, its own first.
    pub memberships: Vec<&'a str>,
}

/// The first and the last layer of a group.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GroupBand {
    pub min: usize,
    pub max: usize,
}

#[derive(Debug)]
pub struct GroupedLayers {
    pub layers: Layers,
    /// From top to bottom.
    pub group_order: Vec<String>,
    pub group_bands: OrderedMap<String, GroupBand>,
}

/// Up to so many groups every order is tried.
const EXHAUSTIVE_GROUP_LIMIT: usize = 8;
/// The rank of the services: cards of a lower one go above the groups.
const GROUP_TIER: usize = 2;

type Positions<'a> = HashMap<&'a str, usize>;

/// The groups from first to last.
fn positions_of<'a>(order: &[&'a str]) -> Positions<'a> {
    order
        .iter()
        .enumerate()
        .map(|(at, &group)| (group, at))
        .collect()
}

/// How many edges run from one group to another, or how many cards two share.
#[derive(Default)]
struct Weights {
    /// By the places of the two groups in the declared order.
    entries: OrderedMap<(usize, usize), usize>,
}

impl Weights {
    fn between(&self, from: usize, to: usize) -> usize {
        self.entries.get(&(from, to)).copied().unwrap_or(0)
    }

    fn iter(&self) -> impl Iterator<Item = (usize, usize, usize)> {
        let entries = self.entries.entries().iter();
        entries.map(|&((from, to), weight)| (from, to, weight))
    }
}

/// The groups to order, by their place in the declared order. One after them all
/// stands for the groups that are not to be ordered.
struct Groups {
    count: usize,
    /// Each id once, where it comes first, by the place the weights have for it.
    distinct: Vec<usize>,
    edges: Weights,
    /// Each pair once.
    shared: Weights,
}

impl Groups {
    fn of(nodes: &[GroupedNode], edges: &[CardEdge], declared: &[&str]) -> Self {
        let place = positions_of(declared);
        // An empty id is no group to the TypeScript here.
        let group_of: HashMap<&str, &str> = nodes
            .iter()
            .map(|node| (node.id, node.group_id.unwrap_or_default()))
            .collect();
        let group = |id: &str| group_of.get(id).copied().filter(|group| !group.is_empty());
        let mut seen = HashSet::new();
        let distinct = declared.iter().filter(|&&group| seen.insert(group));
        let mut out = Self {
            count: declared.len(),
            distinct: distinct.map(|group| place[group]).collect(),
            edges: Weights::default(),
            shared: Weights::default(),
        };
        for edge in edges {
            let (Some(from), Some(to)) = (group(&edge.from), group(&edge.to)) else {
                continue;
            };
            if from != to {
                let ends = [from, to].map(|id| place.get(id).copied().unwrap_or(declared.len()));
                *out.edges.entries.or_default((ends[0], ends[1])) += 1;
            }
        }
        for node in nodes {
            let mut own: Vec<usize> = Vec::new();
            own.extend(node.memberships.iter().filter_map(|id| place.get(id)));
            own.sort_unstable();
            own.dedup();
            for (i, &a) in own.iter().enumerate() {
                for &b in &own[i + 1..] {
                    *out.shared.entries.or_default((a, b)) += 1;
                }
            }
        }
        out
    }

    /// The place of each group in an order. A group that is not in it counts as
    /// the first.
    fn places(&self, order: &[usize]) -> Vec<usize> {
        let mut places = vec![0; self.count + 1];
        for (at, &group) in order.iter().enumerate() {
            places[group] = at;
        }
        places
    }

    fn cost(&self, order: &[usize]) -> OrderCost {
        let places = self.places(order);
        let mut cost = OrderCost::default();
        for (from, to, weight) in self.edges.iter() {
            cost.span += weight * places[from].abs_diff(places[to]);
            if places[to] < places[from] {
                cost.upward += weight;
                cost.upward_pairs += 1;
            }
        }
        for (a, b, count) in self.shared.iter() {
            let gap = places[a].abs_diff(places[b]);
            cost.separation += count * gap.saturating_sub(1);
        }
        cost
    }

    /// The best order, or the declared one among equals.
    fn order(&self) -> Vec<usize> {
        if self.count > EXHAUSTIVE_GROUP_LIMIT {
            return self.improve_shared(self.peel());
        }
        let mut order: Vec<usize> = (0..self.count).collect();
        let mut best = (self.cost(&order), order.clone());
        while next_permutation(&mut order) {
            let cost = self.cost(&order);
            if cost < best.0 {
                best = (cost, order.clone());
            }
        }
        best.1
    }

    /// The order of Eades, Lin and Smyth: takes the groups nothing leaves to the
    /// end and those nothing enters to the start, and breaks a cycle at the group
    /// that most leaves.
    fn peel(&self) -> Vec<usize> {
        let mut left = self.distinct.clone();
        let mut head = Vec::new();
        let mut tail = Vec::new();
        let leaving = |group: usize, left: &[usize]| -> usize {
            left.iter()
                .map(|&other| self.edges.between(group, other))
                .sum()
        };
        let entering = |group: usize, left: &[usize]| -> usize {
            left.iter()
                .map(|&other| self.edges.between(other, group))
                .sum()
        };
        while !left.is_empty() {
            peel_while_zero(&mut left, &mut tail, leaving);
            peel_while_zero(&mut left, &mut head, entering);
            let score = |group: usize| leaving(group, &left) as i64 - entering(group, &left) as i64;
            // The first of the highest: `max_by_key` would take the last.
            let pick = left.iter().rev().copied().max_by_key(|&group| score(group));
            if let Some(pick) = pick {
                head.push(pick);
                left.retain(|&group| group != pick);
            }
        }
        head.extend(tail.into_iter().rev());
        head
    }

    /// Swaps neighbours to bring groups that share cards together, as long as no
    /// edge runs up for it.
    fn improve_shared(&self, mut order: Vec<usize>) -> Vec<usize> {
        if self.shared.entries.is_empty() || order.len() < 3 {
            return order;
        }
        let mut best = self.cost(&order);
        for _ in 0..order.len() {
            let mut improved = false;
            for i in 0..order.len() - 1 {
                order.swap(i, i + 1);
                let cost = self.cost(&order);
                if cost.upward <= best.upward
                    && cost.upward_pairs <= best.upward_pairs
                    && cost.separation < best.separation
                {
                    best = cost;
                    improved = true;
                } else {
                    order.swap(i, i + 1);
                }
            }
            if !improved {
                break;
            }
        }
        order
    }
}

/// What is wrong with an order, the worst first.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
struct OrderCost {
    /// The edges that run up, and between how many pairs of groups.
    upward: usize,
    upward_pairs: usize,
    /// How far apart the groups that share cards are.
    separation: usize,
    /// How many bands the edges run over.
    span: usize,
}

/// Moves the groups `weight` finds nothing for from `left` to `out`, until every
/// one left has something.
fn peel_while_zero(
    left: &mut Vec<usize>,
    out: &mut Vec<usize>,
    weight: impl Fn(usize, &[usize]) -> usize,
) {
    loop {
        let before = left.len();
        for group in left.clone() {
            if weight(group, left) == 0 {
                out.push(group);
                left.retain(|&other| other != group);
            }
        }
        if left.len() == before {
            return;
        }
    }
}

/// Steps to the next order; `false` after the last.
fn next_permutation(order: &mut [usize]) -> bool {
    let Some(pivot) = order.windows(2).rposition(|pair| pair[0] < pair[1]) else {
        return false;
    };
    // There is one: the item after the pivot is larger.
    let next = order.iter().rposition(|&item| item > order[pivot]);
    order.swap(pivot, next.unwrap_or(pivot + 1));
    order[pivot + 1..].reverse();
    true
}

/// The groups in the order they first come in, then the declared ones that hold
/// no card of the index.
pub fn group_order_for(group_index: &GroupIndex, declared: Option<&[String]>) -> Vec<String> {
    let mut seen: HashSet<&String> = HashSet::new();
    let groups = group_index.values().chain(declared.unwrap_or_default());
    groups
        .filter(|&group| seen.insert(group))
        .cloned()
        .collect()
}

/// The group of each card, and the groups in their order. A card of several
/// boundaries is in the first; a declared boundary left without a card takes one
/// it shares with a boundary that has more.
pub fn resolve_placement_axis(
    membership: &Membership,
    declared: Option<&[String]>,
    present: &HashSet<&str>,
) -> (GroupIndex, Vec<String>) {
    let primary =
        |(id, groups): &(String, Vec<String>)| Some((id.clone(), groups.first()?.clone()));
    let mut axis: GroupIndex = membership.entries().iter().filter_map(primary).collect();
    let mut order = group_order_for(&axis, declared);

    let mut held: HashMap<String, usize> = HashMap::new();
    for (id, group) in axis.entries() {
        if present.contains(id.as_str()) {
            *held.entry(group.clone()).or_default() += 1;
        }
    }
    let mentioned: Vec<String>;
    let declared = match declared {
        Some(declared) => declared,
        None => {
            let mut seen = HashSet::new();
            let all = membership.values().flatten();
            mentioned = all.filter(|&group| seen.insert(group)).cloned().collect();
            &mentioned
        }
    };
    for group in declared {
        if held.get(group).is_some_and(|&count| count > 0) {
            continue;
        }
        let claimed = membership.entries().iter().find_map(|(id, groups)| {
            let from = axis.get(id).filter(|&from| from != group)?;
            let can_give = held.get(from).is_some_and(|&count| count >= 2);
            let is_shared = present.contains(id.as_str()) && groups.contains(group);
            (is_shared && can_give).then(|| (id, from.clone()))
        });
        let Some((id, from)) = claimed else {
            continue;
        };
        axis.set(id.clone(), group.clone());
        *held.entry(from).or_default() -= 1;
        held.insert(group.clone(), 1);
        if !order.contains(group) {
            order.push(group.clone());
        }
    }
    (axis, order)
}

/// The longest way to each id inside `ids`. On a cycle the layers grow with every
/// pass, and the number of passes ends it.
fn longest_path_layers<'a>(ids: &[&'a str], edges: &[CardEdge]) -> HashMap<&'a str, usize> {
    let mut layer: HashMap<&str, usize> = ids.iter().map(|&id| (id, 0)).collect();
    let inside =
        |edge: &&CardEdge| layer.contains_key(&*edge.from) && layer.contains_key(&*edge.to);
    let edges: Vec<&CardEdge> = edges.iter().filter(inside).collect();
    for _ in 0..=ids.len() {
        let mut changed = false;
        for edge in &edges {
            let below = layer[&*edge.from] + 1;
            if let Some(own) = layer.get_mut(&*edge.to)
                && *own < below
            {
                *own = below;
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
    layer
}

/// Moves a card two neighbouring bands share to the row next to the other band,
/// unless an edge inside the band holds it.
fn apply_seam_bias<'a>(
    members: &[&GroupedNode<'a>],
    edges: &[CardEdge],
    layers: &mut HashMap<&'a str, usize>,
    last: usize,
    group_at: &Positions,
) {
    if last == 0 {
        return;
    }
    let is_member = |id: &str| members.iter().any(|node| node.id == id);
    for node in members {
        let own = node.group_id.and_then(|group| group_at.get(group));
        // The first neighbour the author declared decides.
        let to = node.memberships.iter().find_map(|&other| {
            let (own, other) = (*own?, *group_at.get(other)?);
            if other + 1 == own {
                Some(0)
            } else {
                (other == own + 1).then_some(last)
            }
        });
        let Some(to) = to else {
            continue;
        };
        let is_held = edges.iter().any(|edge| {
            let (own, other) = if to == 0 {
                (&edge.to, &edge.from)
            } else {
                (&edge.from, &edge.to)
            };
            own == node.id && is_member(other)
        });
        if !is_held {
            layers.insert(node.id, to);
        }
    }
}

/// The layers of a canvas in bands: users and clients, then the groups, then the
/// other cards by rank. `None` where no declared group has a card.
pub fn assign_grouped_layers(
    nodes: &[GroupedNode],
    edges: &[CardEdge],
    declared: &[String],
) -> Option<GroupedLayers> {
    let present: HashSet<&str> = nodes.iter().filter_map(|node| node.group_id).collect();
    let declared = declared.iter().map(String::as_str);
    let declared: Vec<&str> = declared.filter(|group| present.contains(group)).collect();
    if declared.is_empty() {
        return None;
    }
    let order = Groups::of(nodes, edges, &declared).order();
    let order: Vec<&str> = order.into_iter().map(|at| declared[at]).collect();
    let group_at = positions_of(&order);

    let mut layers = Layers::default();
    let mut base = 0;
    let (above, below): (Vec<&GroupedNode>, Vec<&GroupedNode>) = nodes
        .iter()
        .filter(|node| node.group_id.is_none())
        .partition(|node| node.ungrouped_rank < GROUP_TIER);
    base = place_rank_bands(&above, edges, base, &mut layers);
    let mut group_bands = OrderedMap::default();
    for &group in &order {
        let members: Vec<&GroupedNode> = nodes
            .iter()
            .filter(|node| node.group_id == Some(group))
            .collect();
        let ids: Vec<&str> = members.iter().map(|node| node.id).collect();
        let mut own = longest_path_layers(&ids, edges);
        let last = own.values().copied().max().unwrap_or(0);
        apply_seam_bias(&members, edges, &mut own, last, &group_at);
        for id in ids {
            layers.set(id.into(), base + own[id]);
        }
        let band = GroupBand {
            min: base,
            max: base + last,
        };
        group_bands.set(group.into(), band);
        base = band.max + 1;
    }
    place_rank_bands(&below, edges, base, &mut layers);
    Some(GroupedLayers {
        layers,
        group_order: order.into_iter().map(String::from).collect(),
        group_bands,
    })
}

/// Places cards without a group, one band for each rank, and returns the layer
/// after them.
fn place_rank_bands(
    nodes: &[&GroupedNode],
    edges: &[CardEdge],
    mut base: usize,
    layers: &mut Layers,
) -> usize {
    let mut ranks: Vec<usize> = nodes.iter().map(|node| node.ungrouped_rank).collect();
    ranks.sort_unstable();
    ranks.dedup();
    for rank in ranks {
        let own = nodes.iter().filter(|node| node.ungrouped_rank == rank);
        let ids: Vec<&str> = own.map(|node| node.id).collect();
        let own = longest_path_layers(&ids, edges);
        for id in ids {
            layers.set(id.into(), base + own[id]);
        }
        base += own.values().max().map_or(0, |deepest| deepest + 1);
    }
    base
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::view::model::samples::edges;

    fn nodes<'a>(ids: &[(&'a str, &'a str)]) -> Vec<GroupedNode<'a>> {
        let node = |&(id, group): &(&'a str, &'a str)| GroupedNode {
            id,
            group_id: Some(group).filter(|group| !group.is_empty()),
            ungrouped_rank: 2,
            memberships: vec![],
        };
        ids.iter().map(node).collect()
    }

    fn order(nodes: &[GroupedNode], pairs: &[(&str, &str)], declared: &[&str]) -> Vec<String> {
        let declared: Vec<String> = declared.iter().map(|&group| group.into()).collect();
        let grouped = assign_grouped_layers(nodes, &edges(pairs), &declared);
        grouped.unwrap().group_order
    }

    #[test]
    fn the_groups_stand_in_the_order_of_their_edges() {
        let nodes = nodes(&[("a", "x"), ("b", "y"), ("c", "z")]);
        assert_eq!(order(&nodes, &[], &["x", "y", "z"]), ["x", "y", "z"]);
        let pairs = [("c", "a"), ("a", "b")];
        assert_eq!(order(&nodes, &pairs, &["x", "y", "z"]), ["z", "x", "y"]);
    }

    #[test]
    fn many_groups_are_peeled_from_both_ends() {
        let ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
        let nodes = nodes(&ids.map(|id| (id, id)));
        // A chain from the last declared to the first.
        let pairs: Vec<(&str, &str)> = ids.windows(2).map(|pair| (pair[1], pair[0])).collect();
        let mut from_the_end = ids;
        from_the_end.reverse();
        assert_eq!(order(&nodes, &pairs, &ids), from_the_end);
        // A cycle breaks at the first of equals.
        let cycle: Vec<(&str, &str)> = (0..10).map(|i| (ids[i], ids[(i + 1) % 10])).collect();
        assert_eq!(order(&nodes, &cycle, &ids), ids);
        // An id that is declared twice is one group.
        let twice = [&ids[..], &["a", "d"]].concat();
        assert_eq!(order(&nodes, &pairs, &twice), from_the_end);
    }

    #[test]
    fn a_shared_card_goes_to_the_seam() {
        let mut nodes = nodes(&[("a", "x"), ("b", "x"), ("shared", "x"), ("c", "y")]);
        nodes[2].memberships = vec!["x", "y"];
        let declared = ["x", "y"].map(String::from);
        let grouped = assign_grouped_layers(&nodes, &edges(&[("a", "b")]), &declared);
        let layers = grouped.unwrap().layers;
        assert_eq!(layers.values().copied().collect::<Vec<_>>(), [0, 1, 1, 2]);
    }

    #[test]
    fn a_boundary_without_a_card_takes_a_shared_one() {
        let groups = |groups: &[&str]| groups.iter().map(|&group| group.into()).collect();
        let membership: Membership = [("a", groups(&["x"])), ("b", groups(&["x", "y"]))]
            .map(|(id, groups)| (id.into(), groups))
            .into_iter()
            .collect();
        let axis = |present: &[&str]| {
            let present = present.iter().copied().collect();
            let (axis, order) = resolve_placement_axis(&membership, None, &present);
            (axis.get("b").cloned().unwrap(), order.join(","))
        };
        assert_eq!(axis(&["a", "b"]), ("y".into(), "x,y".into()));
        assert_eq!(axis(&["b"]), ("x".into(), "x".into()));
    }
}
