//! The edges a canvas draws for what stands deeper (`view/derived-edges.ts`).

use std::collections::{HashMap, HashSet};

use serde_json::value::to_raw_value;

use super::anchored_edges::{anchored_edges_of, container_canvas_edges, derived_edge, with_target};
use super::edge_key::{edge_key, edge_style_key};
use super::model::{EdgeAt, KrsEdge, Model, NodeAt};
use super::unassigned_system::system_path;
use super::view_slice::{DomainEdgeDetail, EdgeDetails, SystemFrameEdges};
use crate::ordered_map::OrderedMap;
use crate::resolver::resource_entity::EntityResolver;

#[derive(Clone, Copy)]
pub struct DomainEdgeTarget {
    pub service: NodeAt,
    pub domain: NodeAt,
}

/// The domains of some services of one system, for the edges that end on them.
pub struct DomainsByPath<'m> {
    model: &'m Model,
    system_path: &'m [String],
    by_id: HashMap<&'m str, Vec<DomainEdgeTarget>>,
}

impl<'m> DomainsByPath<'m> {
    pub fn new(model: &'m Model, services: &[NodeAt], system_path: &'m [String]) -> Self {
        let mut by_id: HashMap<&str, Vec<_>> = HashMap::new();
        for &service in services {
            for domain in model.children_of_kind(service, "domain") {
                let target = DomainEdgeTarget { service, domain };
                by_id.entry(&model[domain].id).or_default().push(target);
            }
        }
        Self {
            model,
            system_path,
            by_id,
        }
    }

    /// Of two domains with one path the later one counts.
    pub fn target_of(&self, edge: &KrsEdge) -> Option<DomainEdgeTarget> {
        let below = edge.target.as_deref()?.strip_prefix(self.system_path)?;
        let [service, domain] = below else {
            return None;
        };
        let targets = self.by_id.get(domain.as_str())?.iter().rev();
        let mut named = targets.filter(|target| self.model[target.service].id == *service);
        named.next().copied()
    }
}

/// The domain edges behind one edge between two services.
struct Bundle {
    first: EdgeAt,
    from: String,
    to: String,
    /// Whether both ends are domains drawn in place: the edge is then the written one.
    is_written: bool,
    count: usize,
    facets: Vec<String>,
}

impl Bundle {
    fn add(&mut self, edge: &KrsEdge) {
        self.count += 1;
        for facet in edge.facets.iter().flatten() {
            if !self.facets.contains(facet) {
                self.facets.push(facet.clone());
            }
        }
    }

    fn edge(self, model: &mut Model) -> EdgeAt {
        let first = if self.is_written {
            with_target(model, self.first, &self.to)
        } else {
            let tags = vec!["implicit".into()];
            let edge = derived_edge(&model[self.first], &self.from, &self.to, tags);
            model.add_edge(edge)
        };
        if self.count == 1 {
            return first;
        }
        // It is none of the edges in it, so it has no text of theirs.
        let aggregate = KrsEdge {
            label: Some(format!("{} domain edges", self.count)),
            synthetic_label: true,
            description: None,
            links: None,
            facets: Some(self.facets).filter(|facets| !facets.is_empty()),
            ..model[first].clone()
        };
        model.add_edge(aggregate)
    }
}

struct ImplicitEdges {
    edges: Vec<EdgeAt>,
    details: EdgeDetails,
    /// Between two domains of one service that is drawn in place.
    internal: Vec<EdgeAt>,
}

/// The edges between services that come from edges between their domains, one for each
/// pair and arrow. A pair in `explicit_keys` has an edge of its own.
fn derive_implicit_service_edges(
    model: &mut Model,
    system: NodeAt,
    explicit_keys: &HashSet<String>,
    expanded: &HashSet<&str>,
) -> ImplicitEdges {
    let mut bundles: OrderedMap<String, Bundle> = OrderedMap::default();
    let mut details = EdgeDetails::default();
    let mut internal: Vec<(EdgeAt, String)> = Vec::new();

    let services = model.children_of_kind(system, "service");
    let domains = DomainsByPath::new(model, &services, system_path(&model[system]));
    for &service_at in &services {
        let service = &model[service_at];
        let is_expanded = expanded.contains(&*service.id);
        for domain_at in model.children_of_kind(service_at, "domain") {
            let domain = &model[domain_at];
            for at in anchored_edges_of(model, domain_at) {
                let edge = &model[at];
                let Some(target) = domains.target_of(edge) else {
                    continue;
                };
                let (to_service, to_domain) = (&model[target.service], &model[target.domain]);
                if to_service.id == service.id {
                    if is_expanded {
                        internal.push((at, to_domain.id.clone()));
                    }
                    continue;
                }
                if explicit_keys.contains(&edge_key(&service.id, &to_service.id)) {
                    continue;
                }
                let is_target_expanded = expanded.contains(&*to_service.id);
                let from = if is_expanded { domain } else { service };
                let to = if is_target_expanded {
                    to_domain
                } else {
                    to_service
                };
                let key = edge_style_key(&from.id, &to.id, edge.kind.as_deref());
                if !bundles.contains_key(&key) {
                    let bundle = Bundle {
                        first: at,
                        from: from.id.clone(),
                        to: to.id.clone(),
                        is_written: is_expanded && is_target_expanded,
                        count: 0,
                        facets: Vec::new(),
                    };
                    bundles.set(key.clone(), bundle);
                }
                if let Some(bundle) = bundles.get_mut(&key) {
                    bundle.add(edge);
                }
                let detail = DomainEdgeDetail {
                    from_domain_id: &domain.id,
                    from_domain_label: domain.name(),
                    to_domain_id: &to_domain.id,
                    to_domain_label: to_domain.name(),
                    label: edge.label.as_deref(),
                };
                // Texts alone can always be written.
                details.or_default(key).extend(to_raw_value(&detail));
            }
        }
    }

    let bundles = bundles.into_entries().into_iter();
    ImplicitEdges {
        edges: bundles.map(|(_, bundle)| bundle.edge(model)).collect(),
        details,
        internal: internal
            .iter()
            .map(|(at, to)| with_target(model, *at, to))
            .collect(),
    }
}

/// The edges from the services among `children` to the stores among them that their
/// resources name, directly or by an entity.
pub fn derive_infra_edges(
    model: &Model,
    children: &[NodeAt],
    resolver: &EntityResolver,
) -> Vec<KrsEdge> {
    let is_infra = |&&at: &&NodeAt| matches!(&*model[at].kind, "database" | "queue" | "storage");
    let stores: HashSet<&str> = children
        .iter()
        .filter(is_infra)
        .map(|&at| &*model[at].id)
        .collect();
    if stores.is_empty() {
        return Vec::new();
    }
    let mut edges = Vec::new();
    let mut seen = HashSet::new();
    let services = children.iter().map(|&at| &model[at]);
    for service in services.filter(|node| node.kind == "service") {
        for at in model.walk(&service.children, |node| node.kind != "resource") {
            let resource = &model[at];
            if resource.kind != "resource" {
                continue;
            }
            let store = resolver.infra_parent(model, resource);
            let Some(store) = store.filter(|&store| stores.contains(store)) else {
                continue;
            };
            if seen.insert((&*service.id, store)) {
                edges.push(KrsEdge {
                    from: service.id.clone(),
                    to: store.into(),
                    kind: Some("sync".into()),
                    tags: Some(Vec::new()),
                    loc: resource.loc,
                    ..KrsEdge::default()
                });
            }
        }
    }
    edges
}

/// The edges from the services among `children` to the clients they deliver.
fn derive_delivers_edges(model: &Model, children: &[NodeAt]) -> Vec<KrsEdge> {
    let nodes = || children.iter().map(|&at| &model[at]);
    let clients = nodes().filter(|node| node.kind == "client");
    let clients: HashSet<&str> = clients.map(|client| &*client.id).collect();
    let mut edges = Vec::new();
    let mut seen = HashSet::new();
    for service in nodes().filter(|node| node.kind == "service") {
        for client in &service.properties.delivers {
            if clients.contains(&**client) && seen.insert((&service.id, client)) {
                edges.push(KrsEdge {
                    from: service.id.clone(),
                    to: client.clone(),
                    kind: Some("sync".into()),
                    tags: Some(vec!["delivers".into()]),
                    loc: service.loc,
                    ..KrsEdge::default()
                });
            }
        }
    }
    edges
}

/// All edges the frame of a system draws. The services in `expanded` have their domains
/// on the canvas instead of themselves.
pub fn derive_canvas_edges(
    model: &mut Model,
    system: NodeAt,
    resolver: &EntityResolver,
    expanded: &HashSet<&str>,
) -> SystemFrameEdges {
    let path = system_path(&model[system]).to_vec();
    let mut edges = container_canvas_edges(model, system, &path);
    let explicit = edges.iter().map(|&at| &model[at]);
    let explicit_keys: HashSet<String> = explicit
        .map(|edge| edge_key(&edge.from, &edge.to))
        .collect();

    let mut infra = derive_infra_edges(model, &model[system].children, resolver);
    infra.retain(|edge| !explicit_keys.contains(&edge_key(&edge.from, &edge.to)));
    let implicit = derive_implicit_service_edges(model, system, &explicit_keys, expanded);
    let delivers = derive_delivers_edges(model, &model[system].children);

    edges.extend(infra.into_iter().map(|edge| model.add_edge(edge)));
    edges.extend(implicit.edges);
    edges.extend(implicit.internal);
    edges.extend(delivers.into_iter().map(|edge| model.add_edge(edge)));
    SystemFrameEdges {
        edges,
        implicit_edge_details: implicit.details,
        edge_diff_state: None,
    }
}
