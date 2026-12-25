// The pages of a model as the comparison writes them down: `systemPages` of
// scripts/wasm-parity/render/model-calls.ts, with the answer of the Rust.
import { systemPagesOf } from "../../../scripts/wasm-parity/render/model-calls.ts";
import { type Json, SAME } from "../../../scripts/wasm-parity/render/render-call.ts";
import { entityPages as extractEntities, systemPages as extract } from "../src/index.js";
import { namesOf } from "./model-names.ts";

const START = { line: 0, column: 0, offset: 0 };
/** The frame of the blocks without a system, as far as the Rust cannot tell none from empty. */
const FRAME = {
  ...{ edges: [], tags: [], annotations: [], properties: { links: [] } },
  loc: { start: START, end: START },
};
const OF_FRAME = ["services", "databases", "queues", "storages", "domains"];

/** The paths `systemPagesOf` asks for, without the services in place. */
const pagePathsOf = (roots: Json[]) =>
  systemPagesOf(roots).flatMap(({ path, expanded }) => (expanded ? [] : [path]));

/** The systems whose paths are asked for, as far as `systemPagesOf` reads them. */
export function rootsOf(file: Json): Json[] {
  const children = OF_FRAME.flatMap((list) => file[list] as Json[]);
  const frame = { id: "__unassigned__", children };
  return [...(file.systems as Json[]), ...(children.length > 0 ? [frame] : [])];
}

const NODES = ["containerNode", "childNodes", "ancestorChain", "ghostUsers", "systems"];
const GHOSTS = ["ghostSystems", "callerGhostSystems", "ghostDomains", "ghostEntities"];
const EDGES = [
  ...["childEdges", "ghostUserEdges", "crossSystemEdges", "ghostSystemEdges"],
  ...["callerGhostSystemEdges", "ghostDomainEdges", "ghostEntityEdges"],
];

const mapped = (places: unknown, at: (place: number) => unknown) =>
  Array.isArray(places) ? places.map(at) : typeof places === "number" ? at(places) : places;

/** The edges that stand in a page twice, numbered in the order of `sharedEdges`. */
function sharedPlaces(slice: Json, isMade: (place: number) => boolean): Map<number, number> {
  const seen = new Set<number>();
  const shared = new Map<number, number>();
  const add = (place: number) => {
    if (!isMade(place)) return;
    if (seen.has(place) && !shared.has(place)) shared.set(place, shared.size);
    seen.add(place);
  };
  for (const name of [...EDGES, "systemEdges"].sort()) {
    if (name !== "systemEdges") (slice[name] as number[]).forEach(add);
    else
      for (const [, frame] of (slice[name] ?? []) as [string, Json][]) {
        (frame.edges as number[]).forEach(add);
      }
  }
  return shared;
}

type Answer = Pick<ReturnType<typeof extract>, "madeNodes" | "tables">;

/** The objects behind the places in an answer. */
function objectsOf(file: Json, { madeNodes, tables }: Answer) {
  const own = namesOf(file);
  const at = (table: readonly object[]) => (place: number) => own(table[place]);
  const nodeAt = (place: number): unknown => {
    const row = madeNodes[place - tables.nodes.length];
    if (row === undefined) return own(tables.nodes[place]);
    const { original, loc, properties, ...rest } = row;
    const base = (original === null ? FRAME : tables.nodes[original as number]) as Json;
    const { resources, ...others } = properties as Json;
    const node = known(base, {
      ...rest,
      children: mapped(rest.children, nodeAt),
      edges: mapped(rest.edges, at(tables.edges)),
      boundaries: mapped(rest.boundaries, at(tables.boundaries)),
      properties: known(base.properties as Json, {
        ...others,
        resources: mapped(resources, at(tables.storages)),
      }),
    });
    // The host gives the frame its range: the Rust has no place to name.
    return { ...node, loc: original === null ? FRAME.loc : tables.locs[loc as number] };
  };
  const locAt = ({ loc, ...rest }: Json) =>
    loc === undefined || loc === null ? rest : { ...rest, loc: tables.locs[loc as number] };
  /** The slice of a page, but for what all pages have in common. */
  const pageOf = (slice: Json, madeEdges: Json[]): Json => {
    const isMade = (place: number) => place >= tables.edges.length;
    const shared = sharedPlaces(slice, isMade);
    const written = (place: number): Json => {
      if (!isMade(place)) return own(tables.edges[place]) as Json;
      const edge = withoutNull(locAt(madeEdges[place - tables.edges.length]!));
      if (edge.syntheticLabel === false) delete edge.syntheticLabel;
      return edge.written === undefined
        ? edge
        : { ...edge, written: written(edge.written as number) };
    };
    const edgeAt = (place: number) => {
      const number = shared.get(place);
      return number === undefined ? written(place) : { ...written(place), [SAME]: number };
    };
    const page: Json = { ...slice };
    for (const name of NODES) page[name] = mapped(slice[name], nodeAt);
    for (const name of EDGES) page[name] = mapped(slice[name], edgeAt);
    for (const name of GHOSTS) {
      page[name] = (slice[name] as Json[]).map((ghost) =>
        "systemNode" in ghost
          ? {
              systemNode: nodeAt(ghost.systemNode as number),
              visibleServices: (ghost.visibleServices as Json[]).map((service) => ({
                ...service,
                node: nodeAt(service.node as number),
              })),
            }
          : { ...ghost, node: nodeAt(ghost.node as number) },
      );
    }
    const details = (entries: unknown) => new Map(entries as [string, unknown][]);
    page.implicitEdgeDetails = details(slice.implicitEdgeDetails);
    if (slice.systemEdges !== undefined) {
      page.systemEdges = new Map(
        (slice.systemEdges as [string, Json][]).map(([key, frame]) => [
          key,
          {
            edges: mapped(frame.edges, edgeAt),
            implicitEdgeDetails: details(frame.implicitEdgeDetails),
          },
        ]),
      );
    }
    return page;
  };
  return { pageOf, locAt };
}

export function systemPages(file: Json): unknown {
  const asked = systemPagesOf(rootsOf(file));
  const { pages, resourceLabels, resourceTags, ...answer } = extract(file, asked);
  const { pageOf, locAt } = objectsOf(file, answer);
  return pages.map(({ slice, madeEdges, diagnostics, ids }, n) => {
    const page = pageOf(slice, madeEdges);
    if (n === 0) {
      page.resourceLabelMap = new Map(resourceLabels);
      page.resourceInferredTagsMap = new Map(resourceTags);
    }
    return {
      ...asked[n],
      page,
      diagnostics: diagnostics.map(locAt),
      ids: ids.map((id) => id ?? undefined),
    };
  });
}

/** The pages of the entity view: `entityPages` of `model-calls.ts`. */
export function entityPages(file: Json): unknown {
  const paths = pagePathsOf(rootsOf(file));
  const { pages, ...answer } = extractEntities(file, paths);
  const { pageOf } = objectsOf(file, answer);
  return pages.map(({ slice, madeEdges }, n) => ({
    path: paths[n],
    page: {
      ...pageOf(slice, madeEdges),
      resourceLabelMap: new Map(),
      resourceInferredTagsMap: new Map(),
    },
  }));
}

export const withoutNull = (value: Json): Json =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null));

/**
 * What the Rust answers of an object, and of `original` only the fields it does not know.
 * An empty list stands for none, too: which it was, the original tells.
 */
function known(original: Json, answered: Json): Json {
  const node: Json = { ...original };
  for (const [name, value] of Object.entries(answered)) {
    const isNone = Array.isArray(value) && value.length === 0 && original[name] === undefined;
    if (value === null || isNone) delete node[name];
    else node[name] = value;
  }
  return node;
}
