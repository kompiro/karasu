//! Which usecase does what with which resource (`view/crud-matrix-extract.ts`).

use serde::Deserialize;

use super::model::{Model, NodeAt, ResourceOperation};
use crate::locale::locale_compare;
use crate::ordered_map::{OrderedMap, OrderedSet};
use crate::parser::node_path::node_path_key;
use crate::render::crud_matrix::{
    CrudMatrix, CrudMatrixCell, CrudMatrixColumn, CrudMatrixRow, CrudTally, CrudVerb, Omitted,
    cell_key,
};
use crate::spec::physical_targets::{InfraKind, PhysicalTargets, client_storage_label};

/// An empty filter lets everything through.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CrudMatrixOptions {
    pub service_filter: Vec<String>,
    pub infra_filter: Vec<InfraKind>,
    pub external_only: bool,
    pub exclude_external: bool,
    pub writes_only: bool,
    /// Leaves out the rows and columns without a cell.
    pub omit_empty: bool,
}

struct Usecase {
    node: NodeAt,
    service: Option<NodeAt>,
    resources: Vec<NodeAt>,
}

fn collect_usecases(model: &Model, systems: &[NodeAt]) -> Vec<Usecase> {
    let mut usecases = Vec::new();
    let below = |at: NodeAt, service| {
        let children = model[at].children.iter().rev();
        children.map(move |&child| (child, service))
    };
    for &system in systems {
        let mut open: Vec<_> = below(system, None).collect();
        while let Some((at, service)) = open.pop() {
            match &*model[at].kind {
                "usecase" => usecases.push(Usecase {
                    node: at,
                    service,
                    resources: model.children_of_kind(at, "resource"),
                }),
                "service" => open.extend(below(at, Some(at))),
                _ => open.extend(below(at, service)),
            }
        }
    }
    usecases
}

/// A column for each leaf of an infra block and each storage of a client, and then one for
/// each other resource of the usecases. Two may have one id: the later one counts, at the
/// place of the first.
fn collect_columns(
    model: &Model,
    usecases: &[Usecase],
    targets: &PhysicalTargets,
) -> OrderedMap<String, CrudMatrixColumn> {
    let mut columns: OrderedMap<String, CrudMatrixColumn> = OrderedMap::default();
    let column = |id: &str, label: String| CrudMatrixColumn {
        resource_id: id.into(),
        label,
        infra_kind: None,
        external: false,
        client_id: None,
        storage_kind: None,
    };
    for (block, leaves) in targets.infra.entries() {
        for (leaf_id, leaf) in leaves.entries() {
            let id = node_path_key(&[block, leaf_id]);
            let leaf = CrudMatrixColumn {
                infra_kind: targets.infra_kinds.get(block).copied(),
                ..column(&id, model[*leaf].name().into())
            };
            columns.set(id, leaf);
        }
    }
    for (client, storages) in targets.clients.entries() {
        for (storage_id, storages) in storages.entries() {
            let id = node_path_key(&[client, storage_id]);
            let storage = match storages[..] {
                [only] => CrudMatrixColumn {
                    client_id: Some(client.clone()),
                    storage_kind: model[only]["storageKind"].as_str().map(String::from),
                    ..column(&id, client_storage_label(&model[only]))
                },
                _ => column(&id, id.clone()),
            };
            columns.set(id, storage);
        }
    }
    for &at in usecases.iter().flat_map(|usecase| &usecase.resources) {
        let resource = &model[at];
        if !columns.contains_key(&resource.id) {
            let own = column(&resource.id, resource.name().into());
            columns.set(resource.id.clone(), own);
        }
        if resource.has_tag("external")
            && let Some(column) = columns.get_mut(&resource.id)
        {
            column.external = true;
        }
    }
    columns
}

impl CrudMatrixOptions {
    fn has_column(&self, column: &CrudMatrixColumn) -> bool {
        let of_kind = |kind| self.infra_filter.contains(&kind);
        !(self.external_only && !column.external)
            && !(self.exclude_external && column.external)
            && (self.infra_filter.is_empty() || column.infra_kind.is_some_and(of_kind))
    }

    /// A service whose id is an empty text is none, as in TypeScript.
    fn has_service(&self, id: Option<&str>) -> bool {
        self.service_filter.is_empty()
            || id
                .is_some_and(|id| !id.is_empty() && self.service_filter.iter().any(|own| own == id))
    }
}

/// A cell while its resources are read: a usecase may name one several times.
#[derive(Default)]
struct Relation<'m> {
    recognized: OrderedSet<CrudVerb>,
    unknown: OrderedSet<&'m str>,
    declared: bool,
}

impl<'m> Relation<'m> {
    fn read(&mut self, operations: &'m [ResourceOperation]) {
        self.declared |= !operations.is_empty();
        for ResourceOperation { verb, decorated_as } in operations {
            match decorated_as.as_deref() {
                None | Some([]) => match CrudVerb::of(verb) {
                    Some(verb) => self.recognized.extend([verb]),
                    None => self.unknown.extend([&**verb]),
                },
                Some(verbs) => {
                    let verbs = verbs.iter().filter_map(|verb| CrudVerb::of(verb));
                    self.recognized.extend(verbs);
                }
            }
        }
    }

    fn into_cell(self) -> CrudMatrixCell {
        let recognized = self.recognized.items().to_vec();
        let unknown = self.unknown.items().iter().map(ToString::to_string);
        let unknown: Vec<_> = unknown.collect();
        CrudMatrixCell {
            is_write: recognized.iter().any(|&verb| verb != CrudVerb::Read),
            recognized,
            has_unknown: !unknown.is_empty(),
            unknown_verbs: unknown,
            declared: self.declared,
        }
    }
}

/// By the service and then by the label. Names of services that differ and sort alike
/// are taken in the order they come in: the order of TypeScript, which looks no further
/// there, is none once there are three rows.
fn sort_rows(rows: Vec<CrudMatrixRow>) -> Vec<CrudMatrixRow> {
    // Each name of a service once.
    let mut names: OrderedMap<String, usize> = OrderedMap::default();
    let placed = rows.into_iter().map(|row| {
        let name = row.service_label.as_deref().unwrap_or_default();
        let place = names.get(name).copied().unwrap_or_else(|| {
            let next = names.entries().len();
            names.set(name.into(), next);
            next
        });
        (place, row)
    });
    let mut rows: Vec<_> = placed.collect();
    let name = |place: usize| &*names.entries()[place].0;
    rows.sort_by(|(place_a, a), (place_b, b)| {
        locale_compare(name(*place_a), name(*place_b))
            .then(place_a.cmp(place_b))
            .then_with(|| locale_compare(&a.label, &b.label))
    });
    rows.into_iter().map(|(_, row)| row).collect()
}

/// Keeps the items whose flag is set.
fn keep<T>(items: &mut Vec<T>, flags: &[bool]) {
    let mut flags = flags.iter();
    items.retain(|_| flags.next().is_some_and(|&flag| flag));
}

/// `extractCrudMatrix()`. `systems` has the frame of the blocks without a system too.
pub fn extract_crud_matrix(
    model: &Model,
    systems: &[NodeAt],
    options: &CrudMatrixOptions,
    targets: &PhysicalTargets,
) -> CrudMatrix {
    let usecases = collect_usecases(model, systems);
    let columns = collect_columns(model, &usecases, targets);

    let mut rows: OrderedMap<String, CrudMatrixRow> = OrderedMap::default();
    let mut relations: OrderedMap<String, Relation> = OrderedMap::default();
    for usecase in &usecases {
        let service = usecase.service.map(|at| &model[at]);
        if !options.has_service(service.map(|service| &*service.id)) {
            continue;
        }
        let node = &model[usecase.node];
        let row = CrudMatrixRow {
            usecase_id: node.id.clone(),
            label: node.name().into(),
            service_id: service.map(|service| service.id.clone()),
            service_label: service.map(|service| service.name().into()),
        };
        rows.set(node.id.clone(), row);
        for &at in &usecase.resources {
            let resource = &model[at];
            let column = columns.get(&resource.id);
            if column.is_some_and(|column| options.has_column(column)) {
                let relation = relations.or_default(cell_key(&node.id, &resource.id));
                relation.read(&resource.properties.operations);
            }
        }
    }
    let cells = relations.into_entries().into_iter();
    let cells = cells.map(|(key, relation)| (key, relation.into_cell()));
    let cells: OrderedMap<String, CrudMatrixCell> = cells
        .filter(|(_, cell)| cell.is_write || !options.writes_only)
        .collect();

    let mut rows = sort_rows(
        rows.into_entries()
            .into_iter()
            .map(|(_, row)| row)
            .collect(),
    );
    let columns = columns.into_entries().into_iter();
    let mut columns: Vec<CrudMatrixColumn> = columns
        .map(|(_, column)| column)
        .filter(|column| options.has_column(column))
        .collect();
    columns.sort_by(|a, b| {
        let kind = |column: &CrudMatrixColumn| (column.infra_kind.is_none(), column.infra_kind);
        let by_kind = kind(a).cmp(&kind(b));
        by_kind.then_with(|| locale_compare(&a.label, &b.label))
    });

    // Asked by the key, as by all readers of the cells: two pairs of ids may share one.
    let mut row_tallies = vec![CrudTally::default(); rows.len()];
    let mut column_tallies = vec![CrudTally::default(); columns.len()];
    let mut has_row = vec![false; rows.len()];
    let mut has_column = vec![false; columns.len()];
    for (r, row) in rows.iter().enumerate() {
        for (c, column) in columns.iter().enumerate() {
            let Some(cell) = cells.get(&cell_key(&row.usecase_id, &column.resource_id)) else {
                continue;
            };
            has_row[r] = true;
            has_column[c] = true;
            for &verb in &cell.recognized {
                row_tallies[r].add(verb);
                column_tallies[c].add(verb);
            }
        }
    }
    if options.writes_only {
        keep(&mut rows, &has_row);
        keep(&mut row_tallies, &has_row);
        has_row.retain(|&has| has);
        keep(&mut columns, &has_column);
        keep(&mut column_tallies, &has_column);
        has_column.retain(|&has| has);
    }
    // The totals keep the rows and columns that are omitted next.
    let ids = rows.iter().map(|row| row.usecase_id.clone());
    let row_totals = ids.zip(row_tallies).collect();
    let ids = columns.iter().map(|column| column.resource_id.clone());
    let column_totals = ids.zip(column_tallies).collect();

    let mut omitted = Omitted::default();
    if options.omit_empty {
        let (all_rows, all_columns) = (rows.len(), columns.len());
        keep(&mut rows, &has_row);
        keep(&mut columns, &has_column);
        omitted = Omitted {
            rows: all_rows - rows.len(),
            columns: all_columns - columns.len(),
        };
    }
    CrudMatrix {
        rows,
        columns,
        cells,
        row_totals,
        column_totals,
        omitted,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;
    use crate::view::model::FileLists;

    fn matrix_of(nodes: Value, storages: Value, options: Value) -> CrudMatrix {
        let model = json!({"nodes": nodes, "edges": [], "storages": storages});
        let model: Model = serde_json::from_value(model).unwrap();
        let lists = json!({"systems": [0], "services": [], "clients": [], "domains": [],
                           "databases": [], "queues": [], "storages": []});
        let lists: FileLists = serde_json::from_value(lists).unwrap();
        let options = serde_json::from_value(options).unwrap();
        let targets = PhysicalTargets::new(&model, &lists);
        extract_crud_matrix(&model, &lists.systems, &options, &targets)
    }

    fn resource(id: &str, operations: Value) -> Value {
        json!({"kind": "resource", "id": id, "properties": {"operations": operations}})
    }

    fn usecase(id: &str, children: &[usize]) -> Value {
        json!({"kind": "usecase", "id": id, "children": children})
    }

    fn row_ids(matrix: &CrudMatrix) -> Vec<&str> {
        let rows = matrix.rows.iter();
        rows.map(|row| &*row.usecase_id).collect()
    }

    fn column_ids(matrix: &CrudMatrix) -> Vec<&str> {
        let columns = matrix.columns.iter();
        columns.map(|column| &*column.resource_id).collect()
    }

    #[test]
    fn a_resource_named_twice_is_one_cell_and_a_decoration_wins_over_its_verb() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1]},
            usecase("U", &[2, 3]),
            resource("R", json!([{"verb": "delete", "decoratedAs": ["read"]}, {"verb": "list"}])),
            resource("R", json!([{"verb": "list"}, {"verb": "create", "decoratedAs": []}]))
        ]);
        let matrix = matrix_of(nodes, json!([]), json!({}));
        let cell = matrix.cells.get("U::R").unwrap();
        assert_eq!(cell.recognized, [CrudVerb::Read, CrudVerb::Create]);
        assert_eq!(cell.unknown_verbs, ["list"]);
        assert!(cell.is_write && cell.declared && cell.has_unknown);
        assert_eq!(matrix.row_totals.get("U").unwrap().of(CrudVerb::Read), 1);
    }

    #[test]
    fn totals_keep_what_is_omitted_and_not_what_has_no_writes() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 2, 3]},
            usecase("Idle", &[]),
            usecase("Reads", &[4]),
            usecase("Writes", &[5]),
            resource("A", json!([{"verb": "read"}])),
            resource("B", json!([{"verb": "update"}]))
        ]);
        let omitted = matrix_of(nodes.clone(), json!([]), json!({"omitEmpty": true}));
        assert_eq!(row_ids(&omitted), ["Reads", "Writes"]);
        assert_eq!((omitted.omitted.rows, omitted.omitted.columns), (1, 0));
        assert_eq!(omitted.row_totals.entries().len(), 3);
        let options = json!({"writesOnly": true, "omitEmpty": true});
        let writes = matrix_of(nodes, json!([]), options);
        assert_eq!(
            (row_ids(&writes), column_ids(&writes)),
            (vec!["Writes"], vec!["B"])
        );
        assert_eq!((writes.omitted.rows, writes.omitted.columns), (0, 0));
        assert_eq!(writes.row_totals.entries().len(), 1);
        assert_eq!(
            writes.column_totals.get("B").unwrap().of(CrudVerb::Update),
            1
        );
    }

    #[test]
    fn columns_are_those_of_the_targets_first_and_sorted_by_kind() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 2, 3, 4, 5, 6]},
            {"kind": "queue", "id": "Q", "children": [7]},
            {"kind": "database", "id": "Db", "children": [8]},
            // The kind of a block is that of its first declaration.
            {"kind": "storage", "id": "Db", "children": [9]},
            {"kind": "client", "id": "Web", "properties": {"resources": [0, 1]}},
            {"kind": "client", "id": "Web", "properties": {"resources": [2]}},
            usecase("U", &[10, 11]),
            {"kind": "queue-item", "id": "I", "label": "a"},
            {"kind": "table", "id": "T", "label": "z"},
            {"kind": "bucket", "id": "B", "label": "Y"},
            {"kind": "resource", "id": "Db.T", "tags": ["external"]},
            {"kind": "resource", "id": "Db.T"}
        ]);
        let storages = json!([
            {"id": "one", "name": "n", "storageKind": "cookie"},
            {"id": "two", "name": "n", "storageKind": "cookie"},
            {"id": "two", "name": "m", "storageKind": "cookie"}
        ]);
        let matrix = matrix_of(nodes, storages, json!({}));
        let ids = ["Db.B", "Db.T", "Q.I", "Web.one", "Web.two"];
        assert_eq!(column_ids(&matrix), ids);
        let [bucket, table, _, one, two] = &matrix.columns[..] else {
            panic!("five columns");
        };
        assert_eq!(bucket.infra_kind, Some(InfraKind::Database));
        assert!(table.external && !bucket.external);
        assert_eq!(
            (&*one.label, one.client_id.as_deref()),
            ("n (cookie)", Some("Web"))
        );
        assert_eq!((&*two.label, &two.client_id), ("Web.two", &None));
    }

    #[test]
    fn rows_are_sorted_by_service_even_where_two_names_sort_alike() {
        // The host outside wasm takes `a` and `A` for equal.
        let count = 60;
        let names = ["a", "A", "b"];
        let mut nodes = vec![json!({"kind": "system", "id": "S",
                                    "children": (1..=count).collect::<Vec<_>>()})];
        nodes.extend((0..count).map(
            |at| json!({"kind": "service", "id": names[at % 3], "children": [at + 1 + count]}),
        ));
        nodes.extend((0..count).map(|at| usecase(&format!("u{:02}", count - at), &[])));
        let matrix = matrix_of(json!(nodes), json!([]), json!({}));
        let services = matrix.rows.iter().map(|row| row.service_id.as_deref());
        let mut services: Vec<_> = services.collect();
        services.dedup();
        assert_eq!(services, [Some("a"), Some("A"), Some("b")]);
        assert!(matrix.rows[..20].is_sorted_by(|a, b| a.label < b.label));
    }

    #[test]
    fn a_service_without_an_id_passes_no_filter() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 3]},
            {"kind": "service", "id": "", "children": [2]},
            usecase("U", &[]),
            usecase("V", &[])
        ]);
        let filtered = matrix_of(nodes.clone(), json!([]), json!({"serviceFilter": [""]}));
        assert!(filtered.rows.is_empty());
        let all = matrix_of(nodes, json!([]), json!({"serviceFilter": []}));
        assert_eq!(row_ids(&all), ["U", "V"]);
    }
}
