// A whole `KrsFile` as tables, which the Rust extracts its views from (#4257).
import { tableOf } from "./page.js";

/** The lists of `FileLists` of `model.rs`, in the order the nodes are numbered in. */
const LISTS = ["systems", "services", "clients", "domains", "databases", "queues", "storages"];

/** What `KrsNode` of `model.rs` has of a node. */
function nodeOf(node, { nodes, edges, storages, locs }) {
  const { kind, id, label, tags, annotations, children, ref, tableRef, authorId } = node;
  const { description, links, role, resources, capabilities } = node.properties;
  const { delivers, operations } = node.properties;
  return {
    ...{ kind, id, label, tags, annotations, ref, tableRef, authorId },
    hasChildren: children.length > 0,
    children: children.map(nodes.placeOf),
    edges: node.edges.map(edges.placeOf),
    properties: {
      ...{ description, links, role, capabilities, delivers, operations },
      resources: resources?.map(storages.placeOf),
    },
    loc: locs.placeOf(node.loc),
  };
}

/** What `KrsEdge` has of an edge the author wrote. */
function edgeOf(edge, locs) {
  const { from, to, toPath, target, label, kind, tags, cyclic } = edge;
  const { authorId, description, links, facets, canonicalId } = edge;
  return {
    ...{ from, to, toPath, target, label, kind, tags, cyclic },
    ...{ authorId, description, links, facets, canonicalId },
    loc: locs.placeOf(edge.loc),
  };
}

/**
 * The model and the lists of `file` for the Rust, and the tables behind their numbers.
 * An object that stands in the file twice has one place: core tells nodes, edges,
 * storages and the declarations behind copies apart by the object. The source ranges
 * stay here.
 */
export function modelOf(file) {
  const tables = { nodes: tableOf(), edges: tableOf(), storages: tableOf(), locs: tableOf() };
  const { nodes, edges, storages, locs } = tables;
  for (const list of LISTS) {
    const open = [...(file[list] ?? [])].reverse();
    while (open.length > 0) {
      const node = open.pop();
      if (nodes.has(node)) continue;
      nodes.placeOf(node);
      node.edges.forEach(edges.placeOf);
      node.properties.resources?.forEach(storages.placeOf);
      for (let at = node.children.length - 1; at >= 0; at--) open.push(node.children[at]);
    }
  }
  return {
    model: {
      nodes: nodes.rows.map((node) => nodeOf(node, tables)),
      edges: edges.rows.map((edge) => edgeOf(edge, locs)),
      storages: storages.rows,
    },
    lists: Object.fromEntries(LISTS.map((list) => [list, (file[list] ?? []).map(nodes.placeOf)])),
    tables: {
      ...{ nodes: nodes.rows, edges: edges.rows },
      ...{ storages: storages.rows, locs: locs.rows },
    },
  };
}
