//! Which rules style each node, edge and frame of a model (`style-resolver.ts`).

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use super::canonical_id::{AmbiguousEdgeBase, assign_edge_canonical_ids};
use super::style_values::{
    default_node_style, edge_style_of, frame_style_of, layout_hints_of, node_style_of, painted_of,
};
use crate::builtins::icon_theme::is_variant;
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::render::layout_types::by_id;
use crate::render::node_style::node_style_key;
use crate::render::resolved_styles::{
    EdgeStyle, FrameStyles, LayoutHints, NodeStyle, PaintedColors, ResolvedStyles, StyleWarning,
};
use crate::style::cascade::{
    FlatRule, Merged, StyleSheet, flatten_sheets_in_cascade_order, merge_in_cascade_order,
};
use crate::style_ast::StyleSelector;
use crate::view::anchored_edges::child_end;
use crate::view::deploy_model::DeployUnit;
use crate::view::edge_key::edge_style_key;
use crate::view::model::{EdgeAt, KrsEdge, KrsNode, LocAt, Model, NodeAt};
use crate::view::org_model::{OrgModel, OrgNodeKind};
use crate::view::unassigned_system::{is_unassigned_system, system_path};
use crate::view::view_slice::ViewSlice;

/// The rules of all sheets, found by what they are for. Rules are named by their place in
/// the order of the cascade.
pub struct Cascade<'s> {
    /// As they are declared.
    declared: Vec<FlatRule<'s>>,
    /// The places in `declared` of the rules that can be for a node, by the id they name.
    /// Most rules an author writes for a large model name one.
    of_id: HashMap<&'s str, Vec<usize>>,
    of_any_id: Vec<usize>,
    of_edges: Vec<usize>,
}

/// What a rule may ask of a node, a deploy unit, a team or a member.
#[derive(Default)]
struct Subject<'m> {
    kind: &'m str,
    id: &'m str,
    tags: &'m [String],
    /// The tag of a resource without one, from what it refers to.
    inferred_tag: Option<&'static str>,
    annotations: &'m [String],
    facets: &'m [String],
}

/// As TypeScript takes an empty text for none.
fn named(text: &Option<impl AsRef<str>>) -> Option<&str> {
    text.as_ref()
        .map(AsRef::as_ref)
        .filter(|text| !text.is_empty())
}

fn has_all(own: &[String], asked: &[impl AsRef<str>]) -> bool {
    let mut asked = asked.iter().map(AsRef::as_ref);
    asked.all(|name| own.iter().any(|own| own == name))
}

impl<'m> Subject<'m> {
    fn has_tag(&self, tag: &str) -> bool {
        self.inferred_tag == Some(tag) || self.tags.iter().any(|own| own == tag)
    }

    fn is_matched_by(&self, selector: &StyleSelector) -> bool {
        let (kind, id) = (named(&selector.node_type), named(&selector.id));
        let is_bare = selector.tags.is_empty()
            && selector.annotations.is_empty()
            && selector.facets.is_empty();
        id.is_none_or(|id| id == self.id)
            && kind.is_none_or(|kind| kind == self.kind)
            && selector.tags.iter().all(|tag| self.has_tag(tag))
            && has_all(self.annotations, &selector.annotations)
            && has_all(self.facets, &selector.facets)
            && !(is_bare && kind.is_none() && id.is_none())
    }

    /// Whether the rule is one karasu ships for a variant the node is not drawn as: of the
    /// tags for one, the first the author wrote decides (`withoutLosingBuiltinVariants()`).
    fn loses(&self, rule: &FlatRule) -> bool {
        let mut variants = self.tags.iter().filter(|tag| is_variant(self.kind, tag));
        let Some(first) = variants.next() else {
            return false;
        };
        let mut tags = rule.selector.tags.iter();
        rule.is_shipped && tags.any(|tag| tag != first && is_variant(self.kind, tag))
    }
}

/// An edge as a rule sees it: a canvas may name its end in another way than the model.
#[derive(Clone, Copy)]
struct Spelled<'m> {
    edge: &'m KrsEdge,
    to: &'m str,
    canonical_id: Option<&'m str>,
}

impl<'m> From<&'m KrsEdge> for Spelled<'m> {
    fn from(edge: &'m KrsEdge) -> Self {
        Self {
            edge,
            to: &edge.to,
            canonical_id: edge.canonical_id.as_deref(),
        }
    }
}

impl<'m> Spelled<'m> {
    /// `canvasSpelling()`: a peer of the block at `path`, which declares the edge, or of
    /// one of its children goes by its own id.
    fn on_canvas(edge: &'m KrsEdge, path: &[String]) -> Self {
        let around = path.split_last().map_or(path, |(_, around)| around);
        let peer = child_end(edge, path).or_else(|| child_end(edge, around));
        let own = Self::from(edge);
        Self {
            to: peer.unwrap_or(own.to),
            ..own
        }
    }

    fn is_matched_by(&self, selector: &StyleSelector) -> bool {
        let edge = self.edge;
        let is = |asked: &Option<_>, own: Option<&str>| {
            let asked: Option<&str> = asked.as_ref().map(|text: &std::borrow::Cow<str>| &**text);
            asked.is_none_or(|asked| own == Some(asked))
        };
        let tags = edge.tags.as_deref().unwrap_or_default();
        has_all(edge.facets.as_deref().unwrap_or_default(), &selector.facets)
            && is(&selector.edge_id, self.canonical_id)
            && is(&selector.edge_from, Some(&edge.from))
            && is(&selector.edge_to, Some(self.to))
            && selector.tags.iter().all(|tag| {
                let is_kind =
                    matches!(&**tag, "async" | "sync") && edge.kind.as_deref() == Some(tag);
                let is_cyclic = tag == "cyclic" && edge.cyclic == Some(true);
                is_kind || is_cyclic || tags.iter().any(|own| own == tag)
            })
    }

    /// The keys of its style: with its arrow, and for a drawing that knows none.
    fn keys(&self) -> [String; 2] {
        [self.edge.kind.as_deref(), None].map(|kind| edge_style_key(&self.edge.from, self.to, kind))
    }
}

impl<'s> Cascade<'s> {
    pub fn new(sheets: impl IntoIterator<Item = &'s StyleSheet>) -> Self {
        let declared = flatten_sheets_in_cascade_order(sheets);
        let mut of_id: HashMap<&str, Vec<usize>> = HashMap::new();
        let mut of_any_id = Vec::new();
        let mut of_edges = Vec::new();
        for (place, FlatRule { selector, .. }) in declared.iter().enumerate() {
            match named(&selector.id) {
                _ if selector.node_type.as_deref() == Some("edge") => of_edges.push(place),
                Some(id) => of_id.entry(id).or_default().push(place),
                None => of_any_id.push(place),
            }
        }
        Self {
            declared,
            of_id,
            of_any_id,
            of_edges,
        }
    }

    fn merged(&self, subject: &Subject) -> Merged<'s> {
        let of_id = self.of_id.get(subject.id).into_iter().flatten();
        let mut places: Vec<usize> = of_id.chain(&self.of_any_id).copied().collect();
        places.retain(|&place| {
            let rule = &self.declared[place];
            subject.is_matched_by(rule.selector) && !subject.loses(rule)
        });
        places.sort_unstable();
        merge_in_cascade_order(places.iter().map(|&place| &self.declared[place]))
    }

    /// The style of an edge. `written` is the edge as the page of its source spells it.
    fn edge_style(&self, edge: Spelled, written: Option<Spelled>) -> EdgeStyle {
        let rules = self.of_edges.iter().map(|&place| &self.declared[place]);
        let is_matched = |edge: Spelled, rule: &FlatRule| edge.is_matched_by(rule.selector);
        edge_style_of(&merge_in_cascade_order(rules.filter(|rule| {
            is_matched(edge, rule) || written.is_some_and(|edge| is_matched(edge, rule))
        })))
    }

    /// Of the rules for all edges: one that names some says nothing about the others.
    fn default_edge_style(&self) -> EdgeStyle {
        let rules = self.of_edges.iter().map(|&place| &self.declared[place]);
        let of_all = rules.filter(|FlatRule { selector, .. }| {
            selector.tags.is_empty()
                && selector.facets.is_empty()
                && selector.edge_id.is_none()
                && selector.edge_from.is_none()
                && selector.edge_to.is_none()
        });
        edge_style_of(&merge_in_cascade_order(of_all))
    }

    fn boundary_frames(&self) -> FrameStyles {
        let rules = self.declared.iter();
        let rules = rules.filter(|rule| rule.selector.node_type.as_deref() == Some("boundary"));
        frames_of(rules, |selector| selector.boundary_id.as_deref())
    }

    /// Of the author's rules alone: those karasu ships are for the card of a team. A rule
    /// that asks what a frame has no answer to is for no frame.
    fn team_frames(&self) -> FrameStyles {
        let rules = self.declared.iter().filter(|rule| {
            let selector = rule.selector;
            let asks_more = !selector.tags.is_empty()
                || !selector.annotations.is_empty()
                || !selector.facets.is_empty()
                || selector.edge_from.is_some()
                || selector.edge_to.is_some()
                || selector.edge_id.is_some()
                || selector.boundary_id.is_some();
            let is_of_team = match selector.node_type.as_deref() {
                Some(kind) => kind == "team",
                None => selector.id.is_some(),
            };
            !rule.is_shipped && !asks_more && is_of_team
        });
        frames_of(rules, |selector| selector.id.as_deref())
    }
}

/// `resolveFrames()`: `rules` come in the order they are declared, as the ids do.
fn frames_of<'r, 's: 'r>(
    rules: impl Iterator<Item = &'r FlatRule<'s>>,
    id_of: impl Fn(&'s StyleSelector<'static>) -> Option<&'s str>,
) -> FrameStyles {
    let mut of_all = Vec::new();
    let mut of_id: OrderedMap<&str, Vec<(usize, &FlatRule)>> = OrderedMap::default();
    for (place, rule) in rules.enumerate() {
        match id_of(rule.selector) {
            Some(id) => of_id.or_default(id).push((place, rule)),
            None => of_all.push((place, rule)),
        }
    }
    let style_of = |own: &[(usize, &'r FlatRule<'s>)]| {
        let mut rules = [&of_all, own].concat();
        rules.sort_by_key(|&(place, _)| place);
        frame_style_of(&merge_in_cascade_order(
            rules.into_iter().map(|(_, rule)| rule),
        ))
    };
    let by_id = of_id.entries().iter();
    FrameStyles {
        base: style_of(&[]),
        by_id: by_id
            .map(|(id, own)| (String::from(*id), style_of(own)))
            .collect(),
    }
}

/// What of a model gets its styles.
#[derive(Default)]
pub struct Styled<'m> {
    pub systems: &'m [NodeAt],
    /// More nodes, each with all in it. Their edges get no style.
    pub extra_nodes: &'m [NodeAt],
    /// What `viewSpelledEdges()` answers for the page that is drawn.
    pub extra_edges: &'m [EdgeAt],
    /// In the order the deploy view has them, each as often as it is there.
    pub units: &'m [&'m DeployUnit],
    pub org: Option<&'m OrgModel>,
    /// `node_path_ranking` of the file. Without it a shared id is that of the first path.
    pub ranking: Option<&'m OrderedMap<String, Vec<Vec<String>>>>,
}

/// `resolveStyles()`. An edge is matched with the canonical id it has in the model.
pub fn resolve_styles(cascade: &Cascade, model: &Model, styled: &Styled) -> ResolvedStyles {
    let mut nodes = NodeStyles::default();
    let logical = logical_nodes(cascade, model, styled, &mut nodes);

    // One node for each id, the same in all maps. The units and the teams come after
    // them, and take the place of a node of their id.
    let mut layout_hints = OrderedMap::default();
    for (id, node) in bare_id_view(&logical, styled.ranking) {
        nodes.set(id.into(), node.style.clone(), node.painted);
        if node.hints != LayoutHints::default() {
            layout_hints.set(id.into(), node.hints);
        }
    }

    let mut warnings = Vec::new();
    let mut warn = |hints: LayoutHints, id: &str, view_type| {
        if hints.column.is_some() {
            warnings.push(StyleWarning {
                kind: "style-column-ignored-non-system-view",
                node_id: id.into(),
                view_type,
            });
        }
    };
    for unit in styled.units {
        let merged = cascade.merged(&Subject {
            kind: &unit.kind,
            id: &unit.id,
            ..Subject::default()
        });
        warn(layout_hints_of(&merged), &unit.id, "deploy");
        nodes.set(unit.id.clone(), node_style_of(&merged), painted_of(&merged));
    }

    let mut org_nodes_by_path = OrderedMap::default();
    let mut org_layout_hints_by_path = OrderedMap::default();
    let mut org_node = |subject: Subject, path: String| {
        let merged = cascade.merged(&subject);
        let hints = layout_hints_of(&merged);
        warn(hints, subject.id, "org");
        let grid = LayoutHints {
            column: None,
            ..hints
        };
        if grid.grid_columns.is_some() {
            layout_hints.set(subject.id.into(), grid);
        }
        let style = node_style_of(&merged);
        nodes.set(subject.id.into(), style.clone(), painted_of(&merged));
        org_layout_hints_by_path.set(path.clone(), grid);
        org_nodes_by_path.set(path, style);
    };
    if let Some(org) = styled.org {
        org.for_each_team(|at, path| {
            let team = Subject {
                kind: "team",
                id: &org[at].id,
                annotations: &org[at].annotations,
                ..Subject::default()
            };
            let path = node_path_ref_id(path);
            org_node(team, path.clone());
            for member in org.children_of_kind(at, OrgNodeKind::Member) {
                let id = &*org[member].id;
                let member = Subject {
                    kind: "member",
                    id,
                    ..Subject::default()
                };
                org_node(member, child_path(&path, id));
            }
        });
    }

    let mut edges = model_edges(cascade, model, styled.systems);
    let extra = styled.extra_edges.iter();
    let extra = extra.map(|&at| Spelled::from(&model[at]));
    style_slice_edges(&mut edges, cascade, model, extra, |_, _| {});

    let mut paths = Paths::default();
    for (key, node) in logical.into_entries() {
        paths.nodes.set(key.clone(), node.style);
        if let Some(painted) = node.painted {
            paths.painted.set(key.clone(), painted);
        }
        paths.hints.set(key, node.hints);
    }
    ResolvedStyles {
        nodes: nodes.styles,
        nodes_by_path: paths.nodes,
        painted_colors: nodes.painted.into_map(),
        painted_colors_by_path: paths.painted,
        default_node_style: default_node_style(),
        edges,
        default_edge_style: cascade.default_edge_style(),
        layout_hints: Some(layout_hints),
        layout_hints_by_path: Some(paths.hints),
        boundary_frames: Some(cascade.boundary_frames()),
        team_frames: Some(cascade.team_frames()),
        org_nodes_by_path,
        org_layout_hints_by_path,
        warnings,
    }
}

#[derive(Default)]
struct Paths {
    nodes: OrderedMap<String, NodeStyle>,
    painted: OrderedMap<String, PaintedColors>,
    hints: OrderedMap<String, LayoutHints>,
}

/// The maps by id: of a node that is styled twice both hold the later answer.
#[derive(Default)]
struct NodeStyles {
    styles: OrderedMap<String, NodeStyle>,
    painted: Painted,
}

impl NodeStyles {
    fn set(&mut self, id: String, style: NodeStyle, painted: Option<PaintedColors>) {
        self.painted.set(&id, painted);
        self.styles.set(id, style);
    }
}

/// A map a key can be taken out of. As in JavaScript it is the last one when it is set
/// again.
#[derive(Default)]
struct Painted {
    entries: Vec<Option<(String, PaintedColors)>>,
    at: HashMap<String, usize>,
}

impl Painted {
    fn set(&mut self, id: &str, painted: Option<PaintedColors>) {
        match (self.at.get(id), painted) {
            (Some(&at), Some(painted)) => self.entries[at] = Some((id.into(), painted)),
            (Some(&at), None) => {
                self.entries[at] = None;
                self.at.remove(id);
            }
            (None, Some(painted)) => {
                self.at.insert(id.into(), self.entries.len());
                self.entries.push(Some((id.into(), painted)));
            }
            (None, None) => {}
        }
    }

    fn into_map(self) -> OrderedMap<String, PaintedColors> {
        self.entries.into_iter().flatten().collect()
    }
}

struct LogicalNode<'m> {
    id: &'m str,
    style: NodeStyle,
    painted: Option<PaintedColors>,
    hints: LayoutHints,
}

/// The node at the end of the path `around`, which is empty at the top.
fn child_path(around: &str, id: &str) -> String {
    let own = node_path_ref_id(&[id]);
    match around {
        "" => own,
        _ => format!("{around}.{own}"),
    }
}

/// Every node by its path. A node with annotations goes into `by_id`, too, with them in
/// the key: two of one id may be there while one takes the place of the other.
fn logical_nodes<'m>(
    cascade: &Cascade,
    model: &'m Model,
    styled: &Styled<'m>,
    by_id: &mut NodeStyles,
) -> OrderedMap<String, LogicalNode<'m>> {
    let inferred_tags = inferred_tags(model, styled.systems);
    let mut nodes = OrderedMap::default();
    // Each with the path around it and the annotations it has if it has none of its own.
    let top = styled.systems.iter().chain(styled.extra_nodes).rev();
    let mut open: Vec<(NodeAt, Rc<str>, &[String])> =
        top.map(|&at| (at, "".into(), &[][..])).collect();
    while let Some((at, around, inherited)) = open.pop() {
        let node = &model[at];
        let tags = node.tags.as_deref().unwrap_or_default();
        let is_reference = node.kind == "resource" && node.reference.is_some();
        let inferred_tag = (is_reference && tags.is_empty())
            .then(|| inferred_tags.get(&node.id).copied())
            .flatten();
        let annotations = match &*node.annotations {
            [] => inherited,
            own => own,
        };
        let merged = cascade.merged(&Subject {
            kind: &node.kind,
            id: &node.id,
            tags,
            inferred_tag,
            annotations,
            facets: &node.facets,
        });
        let path = child_path(&around, &node.id);
        let style = node_style_of(&merged);
        let painted = painted_of(&merged);
        if !annotations.is_empty() {
            let key = node_style_key(&node.id, annotations);
            by_id.set(key, style.clone(), painted);
        }

        if !node.children.is_empty() {
            // What a system has is not that of its services, and theirs is their own.
            let down = match &*node.kind {
                "system" => &[],
                "service" => &*node.annotations,
                _ => annotations,
            };
            // What is in the made system has a path without it.
            let is_made = node.kind == "system" && is_unassigned_system(node);
            let around: Rc<str> = if is_made { "" } else { &*path }.into();
            let children = node.children.iter().rev();
            open.extend(children.map(|&child| (child, Rc::clone(&around), down)));
        }
        let logical = LogicalNode {
            id: &node.id,
            style,
            painted,
            hints: layout_hints_of(&merged),
        };
        nodes.set(path, logical);
    }
    nodes
}

/// By `<store>.<leaf>`, the tag of a resource that names a leaf of a store in a system.
fn inferred_tags(model: &Model, systems: &[NodeAt]) -> HashMap<String, &'static str> {
    let mut tags = HashMap::new();
    let nodes_in = |at: NodeAt| {
        model[at]
            .children
            .iter()
            .map(|&child| (child, &model[child]))
    };
    let nodes = systems.iter().flat_map(|&system| nodes_in(system));
    let is_store = |node: &KrsNode| matches!(&*node.kind, "database" | "queue" | "storage");
    for (at, store) in nodes.filter(|(_, node)| is_store(node)) {
        for (_, leaf) in nodes_in(at) {
            let tag = match &*leaf.kind {
                "table" => "table",
                "queue-item" => "queue",
                "bucket" => "storage",
                _ => continue,
            };
            tags.insert(format!("{}.{}", store.id, leaf.id), tag);
        }
    }
    tags
}

/// `bareIdView()`: for each id the node whose path the ranking has first. The paths it
/// does not have come after those, by their text.
fn bare_id_view<'n, 'm>(
    nodes: &'n OrderedMap<String, LogicalNode<'m>>,
    ranking: Option<&OrderedMap<String, Vec<Vec<String>>>>,
) -> Vec<(&'m str, &'n LogicalNode<'m>)> {
    let mut of_id: OrderedMap<&str, Vec<&(String, LogicalNode)>> = OrderedMap::default();
    for entry in nodes.entries() {
        of_id.or_default(entry.1.id).push(entry);
    }
    let of_id = of_id.into_entries().into_iter();
    let first = of_id.filter_map(|(id, same)| {
        let (_, node) = match same[..] {
            [only] => only,
            _ => {
                let ranked = ranking.and_then(|ranking| ranking.get(id));
                let mut ranks: HashMap<String, usize> = HashMap::new();
                for (rank, path) in ranked.into_iter().flatten().enumerate() {
                    ranks.entry(node_path_ref_id(path)).or_insert(rank);
                }
                let rank_of = |key: &str| ranks.get(key).copied().unwrap_or(usize::MAX);
                same.into_iter().min_by(|(a, _), (b, _)| {
                    let by_rank = rank_of(a).cmp(&rank_of(b));
                    by_rank.then_with(|| by_id(a, b))
                })?
            }
        };
        Some((id, node))
    });
    first.collect()
}

/// The edges declared in the systems, as the canvas that draws them spells them.
fn model_edges(
    cascade: &Cascade,
    model: &Model,
    systems: &[NodeAt],
) -> OrderedMap<String, EdgeStyle> {
    let mut edges = OrderedMap::default();
    for &system in systems {
        let mut path = system_path(&model[system]).to_vec();
        // Each node with the length of the path around it.
        let mut open = vec![(system, None)];
        while let Some((at, depth)) = open.pop() {
            let node = &model[at];
            if let Some(depth) = depth {
                path.truncate(depth);
                path.push(node.id.clone());
            }
            for &edge in &node.edges {
                let edge = Spelled::on_canvas(&model[edge], &path);
                let style = cascade.edge_style(edge, None);
                let [key, bare] = edge.keys();
                edges.set(key, style.clone());
                edges.set(bare, style);
            }
            let children = node.children.iter().rev();
            open.extend(children.map(|&child| (child, Some(path.len()))));
        }
    }
    edges
}

/// `styleSliceEdges()`: an edge an author wrote gets its style as this page spells it. One
/// that a view derives has no `target`, and takes no key that is there. `replaced` is told
/// what a key had before.
fn style_slice_edges<'m>(
    styles: &mut OrderedMap<String, EdgeStyle>,
    cascade: &Cascade,
    model: &'m Model,
    edges: impl Iterator<Item = Spelled<'m>>,
    mut replaced: impl FnMut(String, EdgeStyle),
) {
    for edge in edges {
        let is_written = edge.edge.target.is_some();
        let keys = edge.keys();
        if !is_written && styles.contains_key(&keys[0]) {
            continue;
        }
        let written = edge.edge.written.map(|at| Spelled::from(&model[at]));
        let style = cascade.edge_style(edge, written);
        for key in keys {
            if (is_written || !styles.contains_key(&key))
                && let Some(before) = styles.replace(key.clone(), style.clone())
            {
                replaced(key, before);
            }
        }
    }
}

/// `viewSpelledEdges()`: the edges a page may spell in a way the model does not.
pub fn view_spelled_edges(slice: &ViewSlice) -> Vec<EdgeAt> {
    [&slice.child_edges[..], &edges_beside_children(slice)].concat()
}

fn edges_beside_children(slice: &ViewSlice) -> Vec<EdgeAt> {
    [
        &slice.cross_system_edges[..],
        &slice.ghost_user_edges,
        &slice.ghost_system_edges,
        &slice.caller_ghost_system_edges,
        &slice.ghost_domain_edges,
        &slice.ghost_entity_edges,
    ]
    .concat()
}

/// `pageStyles()`: the styles of the model, which each page has its own edges in.
pub struct PageStyles<'c, 's> {
    cascade: &'c Cascade<'s>,
    styles: ResolvedStyles,
    /// How many edge styles are the model's.
    own_edges: usize,
    /// What the last page put another style in the place of.
    replaced: Vec<(String, EdgeStyle)>,
}

impl<'c, 's> PageStyles<'c, 's> {
    pub fn new(
        cascade: &'c Cascade<'s>,
        model: &Model,
        systems: &[NodeAt],
        ranking: &OrderedMap<String, Vec<Vec<String>>>,
    ) -> Self {
        let styled = Styled {
            systems,
            ranking: Some(ranking),
            ..Styled::default()
        };
        let styles = resolve_styles(cascade, model, &styled);
        Self {
            cascade,
            own_edges: styles.edges.len(),
            styles,
            replaced: Vec::new(),
        }
    }

    /// Those of the model alone.
    pub fn of_model(&mut self) -> &ResolvedStyles {
        // Backwards: a key may have been replaced twice.
        for (key, style) in self.replaced.drain(..).rev() {
            self.styles.edges.set(key, style);
        }
        self.styles.edges.truncate(self.own_edges);
        &self.styles
    }

    /// Those of a page, and the edges of it that would share an id, as far as `reported`
    /// does not have them. A rule is matched with the ids the edges have on this page, and
    /// the model keeps those it had.
    pub fn of(
        &mut self,
        model: &mut Model,
        slice: &ViewSlice,
        reported: &mut HashSet<Option<LocAt>>,
    ) -> (&ResolvedStyles, Vec<AmbiguousEdgeBase>) {
        self.of_model();
        let children = &slice.child_edges;
        let ids_of = |model: &Model| -> Vec<Option<String>> {
            let edges = children.iter().map(|&at| &model[at]);
            edges.map(|edge| edge.canonical_id.clone()).collect()
        };
        let before = ids_of(model);
        let mut diagnostics = assign_edge_canonical_ids(model, children);
        diagnostics.retain(|diagnostic| reported.insert(diagnostic.loc));
        let on_page = ids_of(model);
        for (&at, id) in children.iter().zip(before) {
            model[at].canonical_id = id;
        }

        let model = &*model;
        let children = children.iter().zip(&on_page).map(|(&at, id)| Spelled {
            canonical_id: id.as_deref(),
            ..Spelled::from(&model[at])
        });
        let others = edges_beside_children(slice).into_iter();
        let edges = children.chain(others.map(|at| Spelled::from(&model[at])));
        let replaced = &mut self.replaced;
        let styles = &mut self.styles.edges;
        style_slice_edges(styles, self.cascade, model, edges, |key, style| {
            replaced.push((key, style));
        });
        (&self.styles, diagnostics)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;
    use crate::builtins::default_style::{BadgeLabels, builtin_style_sheet};
    use crate::builtins::icon_theme::display_mode_sheet;
    use crate::parser::style::parse;
    use crate::render::layout_constants::DisplayMode;
    use crate::render::palette::Theme;
    use crate::view::model::samples::model_of;

    fn author(source: &str) -> StyleSheet {
        parse(source, None, |parsed| StyleSheet::shipped(parsed, "author"))
    }

    fn styles_with(source: &str, model: &Model, styled: &Styled) -> ResolvedStyles {
        let builtin = builtin_style_sheet(Theme::default(), &BadgeLabels::default());
        let sheet = author(source);
        resolve_styles(&Cascade::new([&*builtin, &sheet]), model, styled)
    }

    fn texts(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|&id| id.into()).collect()
    }

    fn ranked(id: &str, paths: &[&[&str]]) -> OrderedMap<String, Vec<Vec<String>>> {
        let paths = paths.iter().map(|path| texts(path)).collect();
        [(id.to_string(), paths)].into_iter().collect()
    }

    fn keys<V>(map: &OrderedMap<String, V>) -> Vec<&str> {
        map.entries().iter().map(|(key, _)| &**key).collect()
    }

    fn color<'s>(styles: &'s OrderedMap<String, NodeStyle>, key: &str) -> &'s str {
        &styles.get(key).unwrap().color
    }

    fn nested() -> Value {
        json!([
            {"kind": "system", "id": "S", "annotations": ["deprecated"], "children": [1]},
            {"kind": "service", "id": "A", "children": [2]},
            {"kind": "domain", "id": "D", "annotations": ["new"], "children": [3]},
            {"kind": "usecase", "id": "U"},
            {"kind": "service", "id": "B", "annotations": ["draft"], "children": [5]},
            {"kind": "domain", "id": "E", "children": [6]},
            {"kind": "usecase", "id": "V"}
        ])
    }

    #[test]
    fn annotations_go_down_from_a_service_and_a_domain_but_not_from_a_system() {
        let (model, lists) = model_of(nested(), &[], &[0, 4]);
        let styled = Styled {
            systems: &lists.systems[..1],
            extra_nodes: &lists.systems[1..],
            ..Styled::default()
        };
        let sheet = "@deprecated { color: red; } @new { color: green; } @draft { color: blue; }";
        let styles = styles_with(sheet, &model, &styled);
        let of = |path| color(&styles.nodes_by_path, path);
        assert_eq!(
            [of("S"), of("S.A.D"), of("S.A.D.U")],
            ["red", "green", "green"]
        );
        assert_eq!([of("B"), of("B.E"), of("B.E.V")], ["blue"; 3]);
        assert!(!["red", "green"].contains(&of("S.A")));
        assert_eq!(
            keys(&styles.nodes)[..6],
            [
                "S@deprecated",
                "D@new",
                "U@new",
                "B@draft",
                "E@draft",
                "V@draft"
            ]
        );
    }

    #[test]
    fn the_first_variant_tag_decides_among_the_shipped_rules_alone() {
        let nodes = json!([
            {"kind": "client", "id": "C", "tags": ["mobile", "web"]},
            {"kind": "client", "id": "M", "tags": ["mobile"]},
            {"kind": "client", "id": "W", "tags": ["web"]}
        ]);
        let (model, clients) = model_of(nodes, &[], &[0, 1, 2]);
        let styled = Styled {
            extra_nodes: &clients.systems,
            ..Styled::default()
        };
        let sheet = author("client[web] { color: red; }");
        let icons = display_mode_sheet(DisplayMode::Icon).unwrap();
        let styles = resolve_styles(&Cascade::new([&sheet, &*icons]), &model, &styled);
        let shape = |id| styles.nodes.get(id).unwrap().shape.name();
        assert_eq!(shape("C"), shape("M"));
        assert_ne!(shape("C"), shape("W"));
        assert_eq!(color(&styles.nodes, "C"), "red");
    }

    #[test]
    fn a_resource_without_a_tag_has_that_of_the_leaf_it_names() {
        let reference = json!({"parent": "Db", "child": "T"});
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 3]},
            {"kind": "database", "id": "Db", "children": [2]},
            {"kind": "table", "id": "T"},
            {"kind": "resource", "id": "Db.T", "ref": reference},
            {"kind": "system", "id": "Tagged", "children": [5]},
            {"kind": "resource", "id": "Db.T", "ref": reference, "tags": ["api"]}
        ]);
        let (model, lists) = model_of(nodes, &[], &[0, 4]);
        let styled = Styled {
            systems: &lists.systems,
            ..Styled::default()
        };
        let styles = styles_with("resource[table] { color: red; }", &model, &styled);
        assert_eq!(color(&styles.nodes_by_path, "S.\"Db.T\""), "red");
        assert_ne!(color(&styles.nodes_by_path, "Tagged.\"Db.T\""), "red");
    }

    #[test]
    fn a_shared_id_is_that_of_the_path_ranked_first_then_of_the_least_text() {
        let nodes = json!([
            {"kind": "system", "id": "\u{ff01}", "children": [2]},
            {"kind": "system", "id": "\u{20bb7}", "children": [3]},
            {"kind": "service", "id": "X"},
            {"kind": "database", "id": "X"}
        ]);
        let (model, lists) = model_of(nodes, &[], &[0, 1]);
        let color_with = |ranking: Option<&_>| {
            let styled = Styled {
                systems: &lists.systems,
                ranking,
                ..Styled::default()
            };
            let sheet = "service { color: red; } database { color: blue; }";
            color(&styles_with(sheet, &model, &styled).nodes, "X").to_string()
        };
        // In UTF-16 a surrogate comes before U+FF01; in UTF-8 it is the other way round.
        assert_eq!(color_with(None), "blue");
        assert_eq!(color_with(Some(&ranked("X", &[&["\u{ff01}", "X"]]))), "red");
        assert_eq!(color_with(Some(&ranked("X", &[&["gone", "X"]]))), "blue");
    }

    #[test]
    fn what_is_painted_is_last_when_it_is_painted_again() {
        let paint = Some(PaintedColors::default());
        let mut painted = Painted::default();
        for (id, value) in [
            ("a", paint),
            ("b", paint),
            ("a", None),
            ("a", paint),
            ("b", paint),
        ] {
            painted.set(id, value);
        }
        assert_eq!(keys(&painted.into_map()), ["b", "a"]);
    }

    #[test]
    fn a_unit_and_a_team_take_the_place_of_a_node_and_have_no_column() {
        let (model, lists) = model_of(json!([{"kind": "system", "id": "X"}]), &[], &[0]);
        let unit = DeployUnit {
            kind: "job".into(),
            id: "X".into(),
            ..DeployUnit::default()
        };
        let org: OrgModel = serde_json::from_value(json!({
            "organizations": [{"id": "O", "teams": [0]}],
            "nodes": [
                {"kind": "team", "id": "a.b", "annotations": [], "owns": [], "children": [1]},
                {"kind": "member", "id": "X", "annotations": [], "owns": [], "children": []}
            ]
        }))
        .unwrap();
        let mut styled = Styled {
            systems: &lists.systems,
            units: &[&unit, &unit],
            ..Styled::default()
        };
        let sheet = "#X { column: left; } system { color: red; } job { color: green; }
            member { color: blue; grid-columns: 2; }";
        let deploy = styles_with(sheet, &model, &styled);
        assert_eq!(color(&deploy.nodes, "X"), "green");
        assert_eq!(color(&deploy.nodes_by_path, "X"), "red");
        let warned = |styles: &ResolvedStyles| -> Vec<_> {
            let warnings = styles.warnings.iter();
            warnings.map(|w| (w.node_id.clone(), w.view_type)).collect()
        };
        assert_eq!(
            warned(&deploy),
            [("X".into(), "deploy"), ("X".into(), "deploy")]
        );
        assert!(
            deploy
                .layout_hints
                .unwrap()
                .get("X")
                .unwrap()
                .column
                .is_some()
        );

        styled.units = &[];
        styled.org = Some(&org);
        let org = styles_with(sheet, &model, &styled);
        assert_eq!(keys(&org.org_nodes_by_path), ["O.\"a.b\"", "O.\"a.b\".X"]);
        assert_eq!(color(&org.nodes, "X"), "blue");
        assert_eq!(warned(&org), [("X".into(), "org")]);
        let grid = LayoutHints {
            column: None,
            grid_columns: Some(2.0),
        };
        assert_eq!(org.layout_hints.unwrap().get("X"), Some(&grid));
    }

    #[test]
    fn frames_are_styled_by_the_author_in_the_order_of_the_rules() {
        let (model, _) = model_of(json!([]), &[], &[]);
        let sheet = "team#b { color: red; } team { color: blue; border-width: 2px; }
            #a { color: green; } team@new { color: black; } service#c { color: black; }
            boundary#x { color: red; } boundary { color: blue; }";
        let styles = styles_with(sheet, &model, &Styled::default());
        let teams = styles.team_frames.unwrap();
        assert_eq!(keys(&teams.by_id), ["b", "a"]);
        let color = |frame: &crate::render::resolved_styles::FrameStyle| frame.color.clone();
        assert_eq!(color(teams.of("b")).as_deref(), Some("red"));
        assert_eq!(color(teams.of("c")).as_deref(), Some("blue"));
        assert_eq!(teams.of("a").border_width, Some(2.0));
        let boundaries = styles.boundary_frames.unwrap();
        assert_eq!(color(boundaries.of("x")).as_deref(), Some("red"));
        assert_eq!(color(&boundaries.base).as_deref(), Some("blue"));
    }

    fn color_of<'s>(edges: &'s OrderedMap<String, EdgeStyle>, key: &str) -> Option<&'s str> {
        edges.get(key).map(|style| &*style.color)
    }

    #[test]
    fn an_edge_of_the_model_goes_by_the_name_its_canvas_has_for_its_end() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 2]},
            {"kind": "service", "id": "A", "edges": [0, 1]},
            {"kind": "service", "id": "B"}
        ]);
        let edges = [("A", "S.B", &["S", "B"][..]), ("A", "T.B", &["T", "B"])];
        let (model, lists) = model_of(nodes, &edges, &[0]);
        let styled = Styled {
            systems: &lists.systems,
            ..Styled::default()
        };
        let styles = styles_with("edge[to=B] { color: red; }", &model, &styled);
        let edges = &styles.edges;
        assert_eq!(color_of(edges, "A->B#sync"), Some("red"));
        assert_eq!(color_of(edges, "A->B"), Some("red"));
        assert_eq!(color_of(edges, "A->S.B"), None);
        assert_eq!(edges.len(), 4);
        assert_ne!(styles.default_edge_style.color, "red");
    }

    #[test]
    fn a_written_edge_of_a_page_takes_a_key_and_a_derived_one_does_not() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1]},
            {"kind": "service", "id": "A", "edges": [0]}
        ]);
        let own: &[&str] = &["S", "B"];
        let (mut model, lists) = model_of(nodes, &[("A", "B", own)], &[0]);
        let tagged = |target: Option<Vec<String>>, to: &str| KrsEdge {
            from: "A".into(),
            to: to.into(),
            kind: Some("sync".into()),
            tags: Some(texts(&["cyclic"])),
            target,
            ..KrsEdge::default()
        };
        let extra = [
            model.add_edge(tagged(None, "B")),
            model.add_edge(tagged(None, "C")),
            model.add_edge(tagged(Some(texts(own)), "B")),
        ];
        let color_with = |extra: &[EdgeAt], key: &str| {
            let styled = Styled {
                systems: &lists.systems,
                extra_edges: extra,
                ..Styled::default()
            };
            let sheet = "edge { color: blue; } edge[cyclic] { color: red; }";
            let styles = styles_with(sheet, &model, &styled);
            color_of(&styles.edges, key).map(String::from)
        };
        assert_eq!(color_with(&extra[..2], "A->B").as_deref(), Some("blue"));
        assert_eq!(color_with(&extra[..2], "A->C#sync").as_deref(), Some("red"));
        assert_eq!(color_with(&extra, "A->B").as_deref(), Some("red"));
    }

    #[test]
    fn a_page_leaves_the_styles_and_the_ids_of_the_model_as_they_were() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1]},
            {"kind": "service", "id": "A", "edges": [0]},
            {"kind": "service", "id": "Page", "edges": [0, 1, 2]}
        ]);
        let edges = [
            ("A", "B", &["S", "B"][..]),
            ("A", "C", &["C"]),
            ("A", "C", &["C"]),
        ];
        let (mut model, lists) = model_of(nodes, &edges, &[0, 2]);
        let edges = model[lists.systems[1]].edges.clone();
        let systems = &lists.systems[..1];
        model[edges[0]].canonical_id = Some("of the model".into());
        let ghost = model.add_edge(KrsEdge {
            from: "Ghost".into(),
            to: "B".into(),
            written: Some(edges[0]),
            ..KrsEdge::default()
        });

        let sheet = author("edge#A->B { color: red; } edge[from=A] { font-size: 21px; }");
        let cascade = Cascade::new([&sheet]);
        let ranking = OrderedMap::default();
        let mut styles = PageStyles::new(&cascade, &model, systems, &ranking);
        let before = styles.of_model().edges.entries().to_vec();
        assert_eq!(keys(&styles.of_model().edges), ["A->B#sync", "A->B"]);

        let page = ViewSlice {
            // Twice the same edge replaces its styles twice.
            child_edges: vec![edges[0], edges[1], edges[2]],
            ghost_user_edges: vec![edges[0], ghost],
            ..ViewSlice::default()
        };
        let mut reported = HashSet::new();
        let (on_page, ambiguous) = styles.of(&mut model, &page, &mut reported);
        assert_eq!(ambiguous.len(), 1, "both have no place in a source");
        assert_eq!(on_page.edges.get("Ghost->B").unwrap().font_size, 21.0);
        assert_eq!(on_page.edges.len(), 5);
        let (_, again) = styles.of(&mut model, &page, &mut reported);
        assert!(again.is_empty());
        assert_eq!(styles.of_model().edges.entries(), before);
        assert_eq!(
            model[edges[0]].canonical_id.as_deref(),
            Some("of the model")
        );

        let alone = ViewSlice {
            child_edges: vec![edges[0]],
            ..ViewSlice::default()
        };
        let (on_page, _) = styles.of(&mut model, &alone, &mut reported);
        assert_eq!(color_of(&on_page.edges, "A->B"), Some("red"));
    }
}
