//! The pages of the system view (`view/view-extract.ts`).

use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use super::anchored_edges::{
    ChildEnds, container_canvas_edges, peer_end, with_child_anchored_edges,
};
use super::deploy_model::DeployModel;
use super::deploy_view_extract::extract_deploy_view;
use super::derived_edges::derive_canvas_edges;
use super::entity_relations::{
    IncomingRelations, extract_entity_view, project_store_relations, union_projected_relations,
};
use super::ghost_synthesis::synthesize_ghosts;
use super::model::{EdgeAt, FileLists, KrsEdge, Model, NodeAt};
use super::path_index::PathIndex;
use super::resource_promotion::{
    TaggedNodes, build_resource_inferred_tags, build_resource_labels, collect_promoted_children,
};
use super::unassigned_system::{system_path, with_unassigned_system, without_unassigned_segment};
use super::view_path::resolve_container_chain;
use super::view_slice::{EdgeDetails, ExpandedFrame, SystemFrameEdges, ViewSlice};
use crate::ordered_map::OrderedMap;
use crate::render::deploy_view::DeployViewSlice;
use crate::resolver::resource_entity::EntityResolver;
use crate::spec::physical_targets::PhysicalTargets;

/// `createViewExtractor()`: a model, with what all its pages ask of the whole of it.
pub struct ViewExtractor {
    pub model: Model,
    /// With the frame of the blocks that have none.
    pub systems: Vec<NodeAt>,
    pub resource_labels: Rc<OrderedMap<String, String>>,
    pub shown: TaggedNodes,
    pub targets: PhysicalTargets,
    entities: EntityResolver,
    pub places: PathIndex,
    /// Made when the first page of entities is asked for.
    incoming: OnceCell<IncomingRelations>,
    /// How many of the model's edges are the host's.
    own_edges: usize,
}

impl ViewExtractor {
    pub fn new(mut model: Model, file: &FileLists) -> Self {
        let systems = with_unassigned_system(&mut model, file);
        Self::of_systems(model, file, systems)
    }

    /// With the systems in an order of the caller's, the frame of the blocks that have none
    /// among them.
    pub fn of_systems(model: Model, file: &FileLists, systems: Vec<NodeAt>) -> Self {
        let targets = PhysicalTargets::new(&model, file);
        let tags = build_resource_inferred_tags(&model, &targets);
        Self {
            resource_labels: Rc::new(build_resource_labels(&model, &targets)),
            shown: TaggedNodes::new(tags),
            entities: EntityResolver::new(&model, &systems),
            places: PathIndex::new(&model, &systems),
            incoming: OnceCell::new(),
            own_edges: model.edges.len(),
            model,
            systems,
            targets,
        }
    }

    /// Whether the edge is the host's, and none that a view made.
    pub fn is_own_edge(&self, at: EdgeAt) -> bool {
        at.is_among(self.own_edges)
    }

    /// The page of `path`. At the root the services of the first system named in
    /// `expanded` have their domains drawn in place. The edges it makes are in the model
    /// until the next page is asked for.
    pub fn page(&mut self, path: &[String], expanded: &[String]) -> ViewSlice {
        self.model.edges.truncate(self.own_edges);
        let slice = match path {
            [] => self.root_page(expanded),
            _ => self.drill_down_page(path),
        };
        slice.unwrap_or_else(|| ViewSlice::empty(Rc::clone(&self.resource_labels)))
    }

    /// The page of the entities of the domain at `path`. Its edges go as those of `page()`.
    pub fn entity_page(&mut self, path: &[String]) -> ViewSlice {
        self.model.edges.truncate(self.own_edges);
        let model = &mut self.model;
        let places = &self.places;
        let incoming = self
            .incoming
            .get_or_init(|| IncomingRelations::new(model, places));
        extract_entity_view(model, &self.systems, places, incoming, path)
    }

    /// `extractModelDeployView()`: the block with the id `selected`, or else the first one.
    pub fn deploy_page(&self, deploy: &DeployModel, selected: Option<&str>) -> DeployViewSlice {
        extract_deploy_view(&self.model, &self.systems, &self.entities, deploy, selected)
    }

    /// The edges the last page made. Their places follow those of the host's.
    pub fn made_edges(&self) -> &[KrsEdge] {
        &self.model.edges[self.own_edges..]
    }

    fn root_page(&mut self, expanded: &[String]) -> Option<ViewSlice> {
        let &system = self.systems.first()?;
        let services = self.expanded_services(system, expanded);
        let expanded_ids = services.entries().iter().map(|(id, _)| &**id).collect();

        let mut system_edges: OrderedMap<String, SystemFrameEdges> = OrderedMap::default();
        let mut implicit_edge_details = EdgeDetails::default();
        let none = HashSet::new();
        let keys = system_frame_keys(&self.model, &self.systems);
        for ((place, &system), key) in self.systems.iter().enumerate().zip(keys) {
            let expanded = if place == 0 { &expanded_ids } else { &none };
            let frame = derive_canvas_edges(&mut self.model, system, &self.entities, expanded);
            if place == 0 {
                implicit_edge_details = frame.implicit_edge_details.clone();
            }
            system_edges.set(key, frame);
        }
        let child_edges = system_edges.values().flat_map(|frame| &frame.edges);
        let child_edges = child_edges.copied().collect();
        let (child_nodes, expanded_frames) = self.with_domains_in_place(system, &services);
        let systems = self.systems.iter();
        let past_peers = systems.flat_map(|&system| edges_past_peers(&self.model, system));
        Some(ViewSlice {
            container_node: Some(system),
            child_nodes,
            child_edges,
            systems: self.systems.clone(),
            cross_system_edges: past_peers.collect(),
            resource_label_map: Rc::clone(&self.resource_labels),
            implicit_edge_details,
            system_edges: Some(system_edges),
            expanded_frames,
            ..ViewSlice::default()
        })
    }

    /// The services to draw in place, by their id: those with a domain.
    fn expanded_services(&self, system: NodeAt, ids: &[String]) -> OrderedMap<String, NodeAt> {
        let model = &self.model;
        let services = model.children_of_kind(system, "service").into_iter();
        let named = services.filter(|&at| ids.contains(&model[at].id));
        let with_domains = named.filter(|&at| !model.children_of_kind(at, "domain").is_empty());
        with_domains.map(|at| (model[at].id.clone(), at)).collect()
    }

    /// The children of the system, with its domains instead of an expanded service. As in
    /// TypeScript, any child with the id of such a service is replaced.
    fn with_domains_in_place(
        &mut self,
        system: NodeAt,
        services: &OrderedMap<String, NodeAt>,
    ) -> (Vec<NodeAt>, Vec<ExpandedFrame>) {
        let mut nodes = Vec::new();
        let mut frames = Vec::new();
        for at in self.model[system].children.clone() {
            let Some(&service) = services.get(&self.model[at].id) else {
                nodes.push(at);
                continue;
            };
            let domains = self.model.children_of_kind(service, "domain");
            nodes.extend(self.shown.show_all(&mut self.model, &domains));
            let members = domains.iter().map(|&domain| self.model[domain].id.clone());
            frames.push(ExpandedFrame {
                container_id: self.model[service].id.clone(),
                label: self.model[service].name().into(),
                member_ids: members.collect(),
            });
        }
        (nodes, frames)
    }

    fn drill_down_page(&mut self, path: &[String]) -> Option<ViewSlice> {
        let model = &mut self.model;
        let chain = resolve_container_chain(model, &self.systems, path)?;
        let mut ancestor_chain = chain.nodes;
        let &system = ancestor_chain.first()?;
        let ids = ancestor_chain.iter().map(|&at| model[at].id.clone());
        let ids: Vec<String> = ids.collect();
        let container = ancestor_chain.pop()?;
        let mut slice = ViewSlice {
            container_node: Some(container),
            ancestor_chain,
            resource_label_map: Rc::clone(&self.resource_labels),
            ..ViewSlice::default()
        };

        if model[container].kind == "system" {
            let frame = derive_canvas_edges(model, container, &self.entities, &HashSet::new());
            slice.child_edges = frame.edges;
            slice.implicit_edge_details = frame.implicit_edge_details;
            // An edge that leaves the system stays with the root, which has the other frame.
            slice.cross_system_edges = edges_past_peers(model, container);
            slice.cross_system_edges.retain(|&at| {
                let first = model[at].target.as_ref().and_then(|path| path.first());
                first == Some(&model[container].id)
            });
        } else {
            let path = without_unassigned_segment(&ids);
            let recorded = container_canvas_edges(model, container, path);
            let projected = project_store_relations(model, &self.places, container);
            slice.child_edges = union_projected_relations(model, recorded, projected);
        }
        if path.len() == chain.start_index + 1 {
            let (places, systems) = (&self.places, &self.systems);
            synthesize_ghosts(model, places, systems, system, container, &mut slice);
        }
        slice.child_nodes = collect_promoted_children(
            model,
            container,
            &mut slice.child_edges,
            &mut self.shown,
            &self.entities,
        );
        Some(slice)
    }
}

/// `systemFrameKey()` of each system. A later block with an id used before has one of its
/// own.
pub fn system_frame_keys(model: &Model, systems: &[NodeAt]) -> Vec<String> {
    let mut counts: HashMap<&str, usize> = HashMap::new();
    let keys = systems.iter().map(|&at| {
        let id = &model[at].id;
        let count = counts.entry(id).or_default();
        *count += 1;
        match *count {
            1 => id.clone(),
            own => serde_json::to_string(&[id, &(own - 1).to_string()]).unwrap_or_default(),
        }
    });
    keys.collect()
}

/// The edges of a system that end in another one, or deeper than its own children.
/// Without those the page of one of its cards draws between two children.
fn edges_past_peers(model: &Model, system: NodeAt) -> Vec<EdgeAt> {
    let mut of_cards = HashSet::new();
    for &card in &model[system].children {
        if model[card].edges.is_empty() {
            continue;
        }
        let mut path = system_path(&model[system]).to_vec();
        path.push(model[card].id.clone());
        let children = model.drawn_children(card);
        let ids = model.ids_of(&children);
        let edges = model[card].edges.iter().copied();
        of_cards.extend(edges.filter(|&at| peer_end(&model[at], &path, &ids, false).is_some()));
    }
    let ends = ChildEnds::new(model, system, std::slice::from_ref(&model[system].id));
    let mut edges = with_child_anchored_edges(model, system);
    edges.retain(|&at| {
        let edge = &model[at];
        let is_path = edge.target.as_ref().is_some_and(|path| path.len() > 1);
        is_path && !ends.is_end_of(edge) && !of_cards.contains(&at)
    });
    edges
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::super::model::samples::model_of;
    use super::*;

    fn extractor(
        nodes: Value,
        edges: &[(&str, &str, &[&str])],
        systems: &[usize],
    ) -> ViewExtractor {
        let (model, file) = model_of(nodes, edges, systems);
        ViewExtractor::new(model, &file)
    }

    fn page(extractor: &mut ViewExtractor, path: &[&str], expanded: &[&str]) -> ViewSlice {
        let texts = |ids: &[&str]| ids.iter().map(|&id| id.into()).collect::<Vec<String>>();
        extractor.page(&texts(path), &texts(expanded))
    }

    fn drawn(extractor: &ViewExtractor, edges: &[EdgeAt]) -> Vec<String> {
        let edges = edges.iter().map(|&at| &extractor.model[at]);
        let text = |label: &Option<String>| label.as_ref().map(|label| format!(" {label}"));
        edges
            .map(|e| format!("{}->{}{}", e.from, e.to, text(&e.label).unwrap_or_default()))
            .collect()
    }

    fn ids(extractor: &ViewExtractor, nodes: &[NodeAt]) -> Vec<String> {
        let nodes = nodes.iter().map(|&at| extractor.model[at].id.clone());
        nodes.collect()
    }

    /// Two services whose domains depend on each other.
    fn two_services() -> ViewExtractor {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 4]},
            {"kind": "service", "id": "A", "children": [2, 3]},
            {"kind": "domain", "id": "x", "edges": [0]},
            {"kind": "domain", "id": "y", "edges": [1, 2]},
            {"kind": "service", "id": "B", "children": [5]},
            {"kind": "domain", "id": "x"}
        ]);
        let edges: [(&str, &str, &[&str]); 3] = [
            ("x", "S.B.x", &["S", "B", "x"]),
            ("y", "S.B.x", &["S", "B", "x"]),
            ("y", "x", &["S", "A", "x"]),
        ];
        extractor(nodes, &edges, &[0])
    }

    #[test]
    fn domain_edges_become_one_edge_between_their_services() {
        let mut pages = two_services();
        let root = page(&mut pages, &[], &[]);
        assert_eq!(drawn(&pages, &root.child_edges), ["A->B 2 domain edges"]);
        assert_eq!(
            root.implicit_edge_details.get("A->B#sync").unwrap().len(),
            2
        );
        // The frame holds the same edge and no copy.
        let frames = root.system_edges.unwrap();
        assert_eq!(frames.get("S").unwrap().edges, root.child_edges);
    }

    #[test]
    fn a_service_drawn_in_place_has_its_own_edges_on_the_canvas() {
        let mut pages = two_services();
        let root = page(&mut pages, &[], &["A"]);
        assert_eq!(ids(&pages, &root.child_nodes), ["x", "y", "B"]);
        assert_eq!(drawn(&pages, &root.child_edges), ["x->B", "y->B", "y->x"]);
        // Written as the canvas names its end, so it is the edge of the model.
        assert_eq!(root.child_edges[2], pages.model.nodes[3].edges[1]);
    }

    #[test]
    fn a_ghost_domain_with_a_taken_id_has_a_longer_key() {
        let mut pages = two_services();
        let service = page(&mut pages, &["S", "A"], &[]);
        assert_eq!(service.ghost_domains[0].key, "B.x");
        assert_eq!(
            drawn(&pages, &service.ghost_domain_edges),
            ["x->B.x", "y->B.x"]
        );
        let other = page(&mut pages, &["S", "B"], &[]);
        let keys = other.ghost_domains.iter().map(|ghost| &*ghost.key);
        assert_eq!(keys.collect::<Vec<_>>(), ["A.x", "y"]);
        let into = &pages.model[other.ghost_domain_edges[0]];
        let written = &pages.model[into.written.unwrap()];
        assert_eq!(
            (&*into.from, &*written.from, &*written.to),
            ("A.x", "x", "x")
        );
    }

    #[test]
    fn a_path_without_a_system_names_a_top_level_block_first() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1]},
            {"kind": "service", "id": "A", "children": [2]},
            {"kind": "domain", "id": "d"},
            {"kind": "service", "id": "A"}
        ]);
        let (model, mut file) = model_of(nodes, &[], &[0]);
        file.services = serde_json::from_value(json!([3])).unwrap();
        let mut pages = ViewExtractor::new(model, &file);
        let top = page(&mut pages, &["A"], &[]);
        assert_eq!(ids(&pages, &top.ancestor_chain), ["__unassigned__"]);
        // Only the one in the system has the domain.
        let domain = page(&mut pages, &["A", "d"], &[]);
        assert_eq!(ids(&pages, &domain.ancestor_chain), ["S", "A"]);
        assert!(page(&mut pages, &["A", "e"], &[]).container_node.is_none());
    }

    #[test]
    fn systems_of_one_id_keep_their_frames_and_find_what_either_holds() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1]},
            {"kind": "service", "id": "A"},
            {"kind": "system", "id": "S", "children": [3]},
            {"kind": "service", "id": "B"}
        ]);
        let mut pages = extractor(nodes, &[], &[0, 2]);
        let root = page(&mut pages, &[], &[]);
        let frames = root.system_edges.unwrap();
        let keys: Vec<_> = frames.entries().iter().map(|(key, _)| &**key).collect();
        assert_eq!(keys, ["S", r#"["S","1"]"#]);
        assert!(page(&mut pages, &["S", "B"], &[]).container_node.is_some());
    }

    #[test]
    fn the_page_has_the_details_of_the_first_frame_though_another_took_its_key() {
        let nodes = json!([
            {"kind": "system", "id": r#"["S","1"]"#, "children": [1, 3]},
            {"kind": "service", "id": "A", "children": [2]},
            {"kind": "domain", "id": "a", "edges": [0]},
            {"kind": "service", "id": "B", "children": [4]},
            {"kind": "domain", "id": "b"},
            {"kind": "system", "id": "S"},
            {"kind": "system", "id": "S"}
        ]);
        let edges: [(&str, &str, &[&str]); 1] = [("a", "b", &[r#"["S","1"]"#, "B", "b"])];
        let mut pages = extractor(nodes, &edges, &[0, 5, 6]);
        let root = page(&mut pages, &[], &[]);
        assert_eq!(root.implicit_edge_details.entries().len(), 1);
        let frames = root.system_edges.unwrap();
        let (_, frame) = &frames.entries()[0];
        assert!(frame.implicit_edge_details.is_empty() && frame.edges.is_empty());
    }

    #[test]
    fn the_edges_a_page_made_go_with_the_next_one() {
        let mut pages = two_services();
        page(&mut pages, &["S", "A"], &[]);
        let made = pages.made_edges().len();
        page(&mut pages, &["S", "A"], &[]);
        assert_eq!(
            (pages.made_edges().len(), pages.model.edges.len()),
            (made, made + 3)
        );
    }

    #[test]
    fn a_node_knows_all_its_paths() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [2]},
            {"kind": "system", "id": "T", "children": [2]},
            {"kind": "service", "id": "A", "children": [3]},
            {"kind": "domain", "id": "d"}
        ]);
        let pages = extractor(nodes, &[], &[0, 1]);
        let domain = pages.model.nodes[2].children[0];
        let places = pages.places.places_of(domain).iter();
        let paths: Vec<_> = places
            .map(|place| pages.places.path_of(&pages.model, place))
            .collect();
        assert_eq!(paths, [["S", "A", "d"], ["T", "A", "d"]]);
    }

    #[test]
    fn a_ghost_of_another_system_says_what_it_stands_in() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1]},
            {"kind": "service", "id": "A", "edges": [0]},
            {"kind": "system", "id": "T", "children": [3]},
            {"kind": "service", "id": "B", "label": "Billing", "children": [4]},
            {"kind": "domain", "id": "d"}
        ]);
        let edges: [(&str, &str, &[&str]); 1] = [("A", "T.B.d", &["T", "B", "d"])];
        let mut pages = extractor(nodes, &edges, &[0, 2]);
        let service = page(&mut pages, &["S", "A"], &[]);
        let ghost = &service.ghost_systems[0].visible_services[0];
        assert_eq!(ghost.sub_label.as_deref(), Some("Billing"));
        assert_eq!(service.ghost_system_edges, pages.model.nodes[1].edges);
    }

    #[test]
    fn a_copy_of_an_entity_is_the_same_entity_and_another_one_is_not() {
        let model = |loc: usize| {
            json!([
                {"kind": "system", "id": "S", "children": [1, 5, 6]},
                {"kind": "domain", "id": "d", "children": [2, 4]},
                {"kind": "usecase", "id": "u", "children": [3]},
                {"kind": "resource", "id": "E"},
                {"kind": "entity", "id": "E", "loc": 1},
                {"kind": "entity", "id": "E", "loc": loc},
                {"kind": "service", "id": "A"}
            ])
        };
        let cards = |loc| {
            let mut pages = extractor(model(loc), &[], &[0]);
            let domain = page(&mut pages, &["S", "d"], &[]);
            ids(&pages, &domain.child_nodes)
        };
        assert_eq!(cards(1), ["u", "E"]);
        assert_eq!(cards(2), ["u"]);
    }

    #[test]
    fn a_resource_has_the_tag_of_its_table_on_its_card_and_in_its_usecase() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 5]},
            {"kind": "domain", "id": "d", "children": [2]},
            {"kind": "usecase", "id": "u", "children": [3, 4]},
            {"kind": "resource", "id": "Db.T", "ref": {"parent": "Db", "child": "T"},
             "properties": {"operations": [{"verb": "read"}]}},
            {"kind": "resource", "id": "Db.T", "ref": {"parent": "Db", "child": "T"},
             "properties": {"operations": [{"verb": "list", "decoratedAs": ["update"]}]}},
            {"kind": "database", "id": "Db", "children": [6]},
            {"kind": "table", "id": "T"}
        ]);
        let mut pages = extractor(nodes, &[], &[0]);
        let domain = page(&mut pages, &["S", "d"], &[]);
        // The later of two rows decides about the edge.
        assert_eq!(drawn(&pages, &domain.child_edges), ["u->Db.T W"]);
        let [usecase, resource] = domain.child_nodes[..] else {
            panic!("a usecase and one resource");
        };
        assert!(pages.model[resource].has_tag("table"));
        assert_eq!(pages.model[usecase].children[0], resource);
        assert!(!pages.model.nodes[3].has_tag("table"));
        let original = pages.model[resource].original.unwrap();
        assert_eq!(original, pages.model.nodes[2].children[0]);
    }

    #[test]
    fn a_recorded_edge_between_tables_wins_over_a_relation() {
        let entity = |id: &str, table: &str, edges: &[usize]| {
            let table = json!({"parent": "Db", "child": table});
            json!({"kind": "entity", "id": id, "tableRef": table, "edges": edges})
        };
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 5]},
            {"kind": "domain", "id": "d", "children": [2, 3, 4]},
            entity("E", "a", &[1, 2]), entity("F", "b", &[3]), entity("G", "c", &[]),
            {"kind": "database", "id": "Db", "children": [6, 7, 8]},
            {"kind": "table", "id": "a", "edges": [0]},
            {"kind": "table", "id": "b"}, {"kind": "table", "id": "c"}
        ]);
        let edges: [(&str, &str, &[&str]); 4] = [
            ("a", "b", &["S", "Db", "b"]),
            ("E", "F", &["S", "d", "F"]),
            ("E", "G", &["S", "d", "G"]),
            ("F", "E", &["S", "d", "E"]),
        ];
        let (mut model, file) = model_of(nodes, &edges, &[0]);
        model.edges[1].label = Some("has".into());
        model.edges[3].label = Some("belongs to".into());
        let mut pages = ViewExtractor::new(model, &file);
        let store = page(&mut pages, &["S", "Db"], &[]);
        // The label comes from the relation in the same direction; the other adds nothing.
        assert_eq!(drawn(&pages, &store.child_edges), ["a->b has", "a->c"]);
    }

    #[test]
    fn a_deep_model_does_not_exhaust_the_stack() {
        const DEPTH: usize = 100_000;
        let mut nodes = vec![json!({"kind": "system", "id": "S", "children": [1]})];
        nodes.extend(
            (1..DEPTH).map(|at| json!({"kind": "service", "id": "A", "children": [at + 1]})),
        );
        nodes.push(json!({"kind": "resource", "id": "Db.T"}));
        let mut pages = extractor(Value::Array(nodes), &[], &[0]);
        assert_eq!(page(&mut pages, &["S", "A"], &[]).child_nodes.len(), 1);
    }
}
