//! The layer of each card (`layer-assignment.ts`): by kind where the canvas has
//! actors, clients, infrastructure or external services, else by the edges.

use std::collections::{HashMap, HashSet, VecDeque};

use super::resolved_styles::{EdgeDirection, EdgeStyle};
use crate::ordered_map::OrderedMap;
use crate::view::edge_key::edge_key;
use crate::view::model::{Card, CardEdge, KrsEdge, KrsNode};

pub type Layers = OrderedMap<String, usize>;

/// The direction hints that are not `auto`, by the key of the edge as written. They stay
/// with the styles: those are the whole model's, and each page asks for a few.
#[derive(Clone, Copy)]
pub struct EdgeDirections<'a>(Option<&'a OrderedMap<String, EdgeStyle>>);

impl<'a> EdgeDirections<'a> {
    pub fn of(styles: &'a OrderedMap<String, EdgeStyle>) -> Self {
        let is_hinted = |style: &EdgeStyle| style.direction != EdgeDirection::Auto;
        Self(styles.values().any(is_hinted).then_some(styles))
    }

    pub fn is_empty(self) -> bool {
        self.0.is_none()
    }
}

/// The direction of the edge as the model wrote it.
pub fn direction_of(directions: EdgeDirections, edge: &KrsEdge) -> Option<EdgeDirection> {
    let direction = directions.0?.get(&written_edge_key(edge))?.direction;
    (direction != EdgeDirection::Auto).then_some(direction)
}

/// The key of the edge the model wrote, which may end inside the card.
pub fn written_edge_key(edge: &KrsEdge) -> String {
    edge_key(&edge.from, edge.written_to.as_ref().unwrap_or(&edge.to))
}

pub fn is_infra_kind(kind: &str) -> bool {
    matches!(kind, "database" | "queue" | "storage")
}

const TIERS: usize = 5;
const USERS: usize = 0;
const INFRA: usize = 3;
/// The tier of the external services, below every other one.
pub const EXTERNAL: usize = 4;

/// Where a card is from top to bottom: users, clients, services, infrastructure,
/// external services.
pub fn system_tier(node: &KrsNode) -> usize {
    match node.kind.as_str() {
        "user" => USERS,
        "client" => 1,
        kind if is_infra_kind(kind) => INFRA,
        _ if node.has_tag("external") => EXTERNAL,
        _ => 2,
    }
}

/// The layers, and whether they were forced: then the cards of a layer keep the
/// order of their declaration.
pub fn compute_layers(
    nodes: &[Card],
    edges: &[CardEdge],
    grouped_layers: Option<Layers>,
    directions: EdgeDirections,
) -> (Layers, bool) {
    let forced = grouped_layers.or_else(|| forced_system_layers(nodes, edges));
    let is_forced = forced.is_some();
    let mut layers = forced.unwrap_or_else(|| {
        let ids: Vec<&str> = nodes.iter().map(|node| node.id.as_str()).collect();
        assign_layers(&ids, &dependency_pairs(&ids, edges, directions))
    });
    apply_direction_hints(&mut layers, edges, directions);
    (layers, is_forced)
}

type Pair<'a> = (&'a str, &'a str);

/// The edges between `ids`, turned round where the hint is `up`. All keep their
/// own direction when turning some makes a cycle.
fn dependency_pairs<'a>(
    ids: &[&str],
    edges: &'a [CardEdge],
    directions: EdgeDirections,
) -> Vec<Pair<'a>> {
    let known: HashSet<&str> = ids.iter().copied().collect();
    let inside = |edge: &&CardEdge| known.contains(&*edge.from) && known.contains(&*edge.to);
    let own = |edge: &'a CardEdge| (edge.from.as_str(), edge.to.as_str());
    let turned = |edge: &'a CardEdge| match direction_of(directions, edge) {
        Some(EdgeDirection::Up) => (edge.to.as_str(), edge.from.as_str()),
        _ => own(edge),
    };
    if !directions.is_empty() {
        let pairs: Vec<Pair> = edges.iter().filter(inside).map(turned).collect();
        if !has_cycle(ids, &pairs) {
            return pairs;
        }
    }
    edges.iter().filter(inside).map(own).collect()
}

fn successors<'a>(pairs: &[Pair<'a>]) -> HashMap<&'a str, Vec<&'a str>> {
    let mut next: HashMap<&str, Vec<&str>> = HashMap::new();
    for &(from, to) in pairs {
        next.entry(from).or_default().push(to);
    }
    next
}

fn has_cycle(ids: &[&str], pairs: &[Pair]) -> bool {
    let next = successors(pairs);
    let mut waiting: HashMap<&str, usize> = ids.iter().map(|&id| (id, 0)).collect();
    for (_, to) in pairs {
        *waiting.entry(to).or_default() += 1;
    }
    let mut free: Vec<&str> = Vec::new();
    free.extend(
        waiting
            .iter()
            .filter(|(_, count)| **count == 0)
            .map(|(&id, _)| id),
    );
    let mut done = 0;
    while let Some(id) = free.pop() {
        done += 1;
        for &to in next.get(id).into_iter().flatten() {
            let count = waiting.entry(to).or_default();
            *count -= 1;
            if *count == 0 {
                free.push(to);
            }
        }
    }
    done < waiting.len()
}

/// The longest way to each id from one that nothing points at. The ids of a
/// cycle, and those only it reaches, are in the layer reached so far, or 0.
fn assign_layers(ids: &[&str], pairs: &[Pair]) -> Layers {
    let next = successors(pairs);
    let mut waiting: HashMap<&str, i64> = HashMap::new();
    for (_, to) in pairs {
        *waiting.entry(to).or_default() += 1;
    }
    let mut layers = Layers::default();
    let mut queue = VecDeque::new();
    for &id in ids {
        if !waiting.contains_key(id) {
            queue.push_back(id);
            layers.set(id.into(), 0);
        }
    }
    while let Some(id) = queue.pop_front() {
        let layer = layers.get(id).map_or(1, |layer| layer + 1);
        for &to in next.get(id).into_iter().flatten() {
            if layers.get(to).is_none_or(|&own| own < layer) {
                layers.set(to.into(), layer);
            }
            let count = waiting.entry(to).or_default();
            *count -= 1;
            if *count == 0 {
                queue.push_back(to);
            }
        }
    }
    for &id in ids {
        if !layers.contains_key(id) {
            layers.set(id.into(), 0);
        }
    }
    layers
}

fn apply_direction_hints(layers: &mut Layers, edges: &[CardEdge], directions: EdgeDirections) {
    for edge in edges {
        let Some(direction) = direction_of(directions, edge) else {
            continue;
        };
        let (Some(&from), Some(&to)) = (layers.get(&edge.from), layers.get(&edge.to)) else {
            continue;
        };
        let layer = match direction {
            EdgeDirection::Up if from <= to => to + 1,
            EdgeDirection::Down if from >= to && to > 0 => to - 1,
            // Side by side in one layer; the order in the row does the rest.
            EdgeDirection::Left | EdgeDirection::Right => to,
            _ => continue,
        };
        layers.set(edge.from.clone(), layer);
    }
}

/// The layers by kind, or `None` on a canvas of plain services and domains.
fn forced_system_layers(nodes: &[Card], edges: &[CardEdge]) -> Option<Layers> {
    let mut by_tier: [Vec<&str>; TIERS] = Default::default();
    for node in nodes {
        by_tier[system_tier(node)].push(&node.id);
    }
    let [users, clients, _, infra, external] = &by_tier;
    if [users, clients, infra, external]
        .iter()
        .all(|ids| ids.is_empty())
    {
        return None;
    }

    // Each tier takes the rows its own edges need.
    let own_layers = |ids: &Vec<&str>| {
        let pairs = dependency_pairs(ids, edges, EdgeDirections(None));
        assign_layers(ids, &pairs)
    };
    let sub_layers = by_tier.each_ref().map(own_layers);
    let mut base = [0; TIERS];
    let mut rows = 0;
    for (tier, own) in sub_layers.iter().enumerate() {
        base[tier] = rows;
        rows += own.values().max().map_or(0, |deepest| deepest + 1);
    }
    let sub_layer = |tier: usize, id: &str| sub_layers[tier].get(id).copied().unwrap_or(0);
    let mut layers = Layers::default();
    for node in nodes {
        let tier = system_tier(node);
        layers.set(node.id.clone(), base[tier] + sub_layer(tier, &node.id));
    }

    pull_infra_up(&mut layers, infra, edges);

    // The external services keep a band of their own below all that.
    let is_external: HashSet<&str> = external.iter().copied().collect();
    let others = layers.entries().iter();
    let others = others.filter(|(id, _)| !is_external.contains(id.as_str()));
    let below = others.map(|&(_, layer)| layer).max().unwrap_or(0) + 1;
    for &id in external {
        layers.set(id.into(), below + sub_layer(EXTERNAL, id));
    }

    pull_users_down(&mut layers, nodes, users, edges);
    Some(layers)
}

/// Moves each infrastructure node up to right below the deepest node that uses it,
/// so that no long edge runs to the bottom. A chain of them needs several passes.
fn pull_infra_up(layers: &mut Layers, infra: &[&str], edges: &[CardEdge]) {
    let mut sources: HashMap<&str, Vec<&str>> = infra.iter().map(|&id| (id, vec![])).collect();
    for edge in edges {
        if let Some(sources) = sources.get_mut(edge.to.as_str()) {
            sources.push(&edge.from);
        }
    }
    for _ in infra {
        let mut changed = false;
        for &id in infra {
            let used_from = sources[id].iter().filter_map(|&from| layers.get(from));
            let Some(deepest) = used_from.max().copied() else {
                continue;
            };
            if deepest + 1 < layers.get(id).copied().unwrap_or(0) {
                layers.set(id.into(), deepest + 1);
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
}

/// Moves each user down to right above the nearest node it uses, so that its edge
/// does not run through a client's card. External services do not count: they may
/// still move beside the canvas.
fn pull_users_down(layers: &mut Layers, nodes: &[Card], users: &[&str], edges: &[CardEdge]) {
    // Where ids are not unique, an edge starts at the first one and ends at the last.
    let mut first: HashMap<&str, &KrsNode> = HashMap::new();
    let mut last: HashMap<&str, &KrsNode> = HashMap::new();
    for node in nodes {
        first.entry(&node.id).or_insert(node);
        last.insert(&node.id, node);
    }
    let mut targets: HashMap<&str, Vec<&str>> = HashMap::new();
    for edge in edges {
        if first
            .get(&*edge.from)
            .is_some_and(|node| node.kind == "user")
        {
            targets.entry(&edge.from).or_default().push(&edge.to);
        }
    }
    for &user in users {
        let used = targets.get(user).into_iter().flatten().filter(|&&id| {
            let node = last.get(id);
            node.is_none_or(|node| system_tier(node) != EXTERNAL)
        });
        let nearest = used.filter_map(|&id| layers.get(id)).min();
        let Some(above) = nearest.map(|layer| layer.saturating_sub(1)) else {
            continue;
        };
        if above > layers.get(user).copied().unwrap_or(0) {
            layers.set(user.into(), above);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::view::model::samples::{edges, node};

    fn layers(nodes: &[Card], pairs: &[(&str, &str)], directions: EdgeDirections) -> Vec<usize> {
        let (layers, _) = compute_layers(nodes, &edges(pairs), None, directions);
        nodes
            .iter()
            .map(|node| layers.get(&node.id).copied().unwrap())
            .collect()
    }

    #[test]
    fn plain_services_follow_their_edges() {
        let nodes = [
            node("service", "a"),
            node("service", "b"),
            node("service", "c"),
        ];
        let none = EdgeDirections(None);
        assert_eq!(layers(&nodes, &[("a", "b"), ("b", "c")], none), [0, 1, 2]);
        assert_eq!(layers(&nodes, &[("a", "b"), ("b", "a")], none), [0, 0, 0]);
    }

    #[test]
    fn up_turns_an_edge_unless_that_makes_a_cycle() {
        let nodes = [node("service", "a"), node("service", "b")];
        let style = EdgeStyle {
            direction: EdgeDirection::Up,
            ..EdgeStyle::default()
        };
        let styles = [("a->b".into(), style)].into_iter().collect();
        let up = EdgeDirections::of(&styles);
        assert_eq!(layers(&nodes, &[("a", "b")], up), [1, 0]);
        // Turned, `a -> b` closes a cycle: then the hint only moves `a` below `b`.
        let nodes = [
            node("service", "a"),
            node("service", "b"),
            node("service", "c"),
        ];
        let pairs = [("a", "b"), ("a", "c"), ("c", "b")];
        assert_eq!(layers(&nodes, &pairs, up), [3, 2, 1]);
    }

    #[test]
    fn the_kinds_stack_and_move_toward_what_they_touch() {
        let nodes = [
            node("user", "admin"),
            node("client", "web"),
            node("service", "api"),
            node("service", "worker"),
            node("database", "db"),
        ];
        let used = [
            ("web", "api"),
            ("api", "worker"),
            ("admin", "worker"),
            ("api", "db"),
        ];
        assert_eq!(layers(&nodes, &used, EdgeDirections(None)), [2, 1, 2, 3, 3]);
    }
}
