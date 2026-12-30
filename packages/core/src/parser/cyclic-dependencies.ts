import type { KrsEdge, KrsFile, KrsNode, NodeIdPath, SystemNode } from "../types/ast.js";
import { krsPath } from "../formatter/quote-id.js";
import { ORIGIN_SCOPED_KINDS } from "../resolver/edge-endpoint.js";
import { childEnd, holdsPath } from "../resolver/edge-target.js";
import { targetsMayBeImported } from "../resolver/import-coupled.js";
import type { Warning, WarningParamsByKind } from "../types/warnings.js";
import { containerCanvasEdges, edgesPastPeers } from "../view/anchored-edges.js";
import { gatheredDomainEdges } from "../view/derived-edges.js";
import { edgeKey } from "../view/edge-key.js";
import { isUnassignedSystem, synthesizeUnassignedSystem } from "../view/unassigned-system.js";

/**
 * The warnings about sync dependency cycles between the children of one block: a
 * system, the "Unassigned" frame of the nodes outside every system (#4446), or any
 * node below them. An edge between two children is the same edge whether it is
 * written beside them or inside the one it starts from, so a block's own edges and
 * those its children hold are searched together (#4404). Async edges are left out,
 * since an async cycle is usually an intended eventual-consistency pattern, and so
 * are entity relation edges, whose self-loops and mutual references are ordinary
 * ER shapes.
 *
 * Between the nodes of a frame, an edge that reaches into one of them counts as
 * well ({@link domainEdgesBetweenServices}, {@link edgesIntoNodes}, #4417). Of a cycle further down only the edges
 * between the children of one block count, so one that runs through several blocks
 * is not looked for.
 *
 * An edge is on a cycle exactly when each of its ends can be reached from the
 * other, that is, when both are in one strongly connected component. So every
 * such edge is found, whatever order the lines are in (#4389). Each component
 * gets one warning, and so does each edge from a node to itself.
 *
 * Pure: it reads the model and returns what it found (#2791). Which edges are
 * drawn as a cycle is narrower, and `markCyclicEdges` decides it.
 */
export function findCyclicDependencies(file: KrsFile): Warning[] {
  const warnings: Warning[] = [];
  const walk = (block: KrsNode, path: NodeIdPath): void => {
    warnings.push(...cycleWarnings(edgesBetweenChildren(block, path)));
    for (const child of block.children) walk(child, [...path, child.id]);
  };
  for (const { frame, path } of framesOf(file)) {
    const ends = [
      ...edgesBetweenChildren(frame, path),
      // An edge written between two services takes the place of their domain edges,
      // and it may be in a file that is not here.
      ...(targetsMayBeImported(file) ? [] : domainEdgesBetweenServices(frame, path)),
      ...edgesIntoNodes(frame),
    ];
    warnings.push(...cycleWarnings(ends));
    for (const child of frame.children) walk(child, [...path, child.id]);
  }
  return warnings;
}

/** `ends` are the sync edges between the children of one block. */
function cycleWarnings(ends: Ends[]): Warning[] {
  const { ids, hops, out, component } = graphOf(inWrittenOrder(ends));
  const warnings: Warning[] = [];
  const reported = new Set<number>();
  let members: string[][] | undefined;
  for (const hop of hops) {
    const { edge, from, to } = hop;
    if (component[from] !== component[to]) continue;
    if (from === to) {
      warnings.push({
        kind: "cyclic-dependency",
        params: { cyclePath: [ids[from], ids[from]], alsoInCycle: [], via: [] },
        loc: edge.loc,
      });
      continue;
    }
    if (reported.has(component[from])) continue;
    reported.add(component[from]);

    // The first edge written between two nodes of the component, and the shortest
    // way back. A step that is also written directly is that edge.
    const cycle = [hop, ...shortestPath(out, component, to, from)].map(
      (step) => out[step.from].find((h) => h.to === step.to && !h.via) ?? step,
    );
    const cyclePath = [ids[from], ...cycle.map((h) => ids[h.to])];
    const onPath = new Set(cyclePath);
    if (!members) {
      members = [];
      for (const [n, id] of ids.entries()) (members[component[n]] ??= []).push(id);
    }
    warnings.push({
      kind: "cyclic-dependency",
      params: {
        cyclePath,
        alsoInCycle: members[component[from]].filter((id) => !onPath.has(id)),
        via: cycle.flatMap((h) => h.via ?? []),
      },
      loc: cycle[cycle.length - 1].edge.loc,
    });
  }
  return warnings;
}

/** The nodes `ends` connect, numbered in the order the edges first name them. */
function graphOf(ends: readonly Ends[]): {
  ids: string[];
  hops: Hop[];
  /** the hops that leave each node */
  out: Hop[][];
  /** the strongly connected component each node is in */
  component: number[];
} {
  const ids: string[] = [];
  const numberOf = new Map<string, number>();
  const hops: Hop[] = [];
  const out: Hop[][] = [];
  const node = (id: string): number => {
    let n = numberOf.get(id);
    if (n === undefined) {
      numberOf.set(id, (n = ids.length));
      ids.push(id);
      out.push([]);
    }
    return n;
  };
  for (const { from, to, ...rest } of ends) {
    const hop = { ...rest, from: node(from), to: node(to) };
    hops.push(hop);
    out[hop.from].push(hop);
  }
  return { ids, hops, out, component: stronglyConnectedComponents(out) };
}

/**
 * The frames of the system view, with the path their children's paths start with:
 * each system, then the nodes outside all of them, whose paths start at the node.
 */
function framesOf(file: KrsFile): { frame: SystemNode; path: NodeIdPath }[] {
  const frames = file.systems.map((system) => ({ frame: system, path: [system.id] }));
  const unassigned = synthesizeUnassignedSystem(file);
  return unassigned ? [...frames, { frame: unassigned, path: [] }] : frames;
}

/** An edge that reaches into a node, as a warning names it. */
type CycleStep = WarningParamsByKind["cyclic-dependency"]["via"][number];

/** A sync edge with the ids of the two children it connects. */
interface Ends {
  edge: KrsEdge;
  from: string;
  to: string;
  /** The two ends as paths below the frame, when the edge reaches into a node. */
  via?: CycleStep;
}

/**
 * The sync edges between two children of `block`, or from one to itself: those
 * written in the block, then those each child holds.
 */
function edgesBetweenChildren(block: KrsNode, path: NodeIdPath): Ends[] {
  const found: Ends[] = [];
  for (const edge of block.edges) {
    const to = endBetweenChildren(edge, block, path);
    if (to !== undefined) found.push({ edge, from: edge.from, to });
  }
  for (const child of block.children) {
    if (child.kind === "entity") continue;
    let childIds: Set<string> | undefined;
    for (const edge of child.edges) {
      const to = endBesideHolder(edge, child, path);
      if (to === undefined) continue;
      // A source among the child's own children is not a node beside the child.
      if (edge.from !== child.id) {
        childIds ??= new Set(child.children.map((c) => c.id));
        if (childIds.has(edge.from)) continue;
      }
      found.push({ edge, from: edge.from, to });
    }
  }
  return found;
}

/**
 * The sync edges from a domain of a service in `frame` to a domain of another, which
 * the view gathers into a line between the two services. The lines it derives from a
 * `resource` or from `delivers` are not calls and are not counted.
 */
function domainEdgesBetweenServices(frame: SystemNode, path: NodeIdPath): Ends[] {
  const services = frame.children.filter((c) => c.kind === "service");
  const written = new Set(containerCanvasEdges(frame, path).map(edgeKey));
  return gatheredDomainEdges(services, written, path)
    .filter(({ edge }) => edge.kind === "sync")
    .map(({ edge, from, to }) => ({
      edge,
      from: from.service.id,
      to: to.service.id,
      via: {
        from: krsPath([from.service.id, from.domain.id]),
        to: krsPath([to.service.id, to.domain.id]),
      },
    }));
}

/**
 * The sync edges from a node of a system into the inside of another one. The target
 * of one in "Unassigned" settles on no node, so there are none there.
 */
function edgesIntoNodes(frame: SystemNode): Ends[] {
  if (isUnassignedSystem(frame)) return [];
  const found: Ends[] = [];
  const childIds = new Set(frame.children.map((c) => c.id));
  for (const edge of edgesPastPeers(frame)) {
    const { from, target } = edge;
    if (edge.kind !== "sync" || target?.[0] !== frame.id || !childIds.has(from)) continue;
    const below = target.slice(1);
    if (below[0] === from || !holdsPath(frame, below)) continue;
    found.push({ edge, from, to: below[0], via: { from: krsPath([from]), to: krsPath(below) } });
  }
  return found;
}

// An edge connects either two children of the block that holds it or the block
// and what stands beside it, never both, so it is searched once. The settled
// target says which, however it is spelled (#4054).

/**
 * The child of `holder`, at `path`, that `edge` ends on when it connects two of
 * them. A target that settled on no node is compared by its id alone.
 */
function endBetweenChildren(edge: KrsEdge, holder: KrsNode, path: NodeIdPath): string | undefined {
  if (edge.kind !== "sync" || startsAtHolder(edge, holder)) return undefined;
  return edge.target ? childEnd(edge, path) : edge.to;
}

/**
 * The child of `parentPath` that `edge` ends on when it leaves its `holder`, a
 * child there too. An edge the parser rejected for its source is drawn nowhere
 * outside its block, so it closes no cycle there either (#4142). Nor does one
 * whose target settled on no node: it may name a node in some other block.
 */
function endBesideHolder(
  edge: KrsEdge,
  holder: KrsNode,
  parentPath: NodeIdPath,
): string | undefined {
  if (edge.kind !== "sync") return undefined;
  if (ORIGIN_SCOPED_KINDS.has(holder.kind) && edge.from !== holder.id) return undefined;
  return childEnd(edge, parentPath);
}

/**
 * Whether the edge starts at the block that holds it. A system names its
 * children as sources, and so does a block with no origin rule, such as a
 * database, when one of them has its id.
 */
function startsAtHolder(edge: KrsEdge, holder: KrsNode): boolean {
  if (holder.kind === "system" || edge.from !== holder.id) return false;
  return ORIGIN_SCOPED_KINDS.has(holder.kind) || !holder.children.some((c) => c.id === holder.id);
}

/**
 * The edges in the order their lines are written, so that a mix of the two
 * spellings starts the shown cycle where either one alone would. Files keep the
 * order in which the model holds them.
 */
function inWrittenOrder(ends: Ends[]): Ends[] {
  const files = new Map<string | undefined, number>();
  for (const { edge } of ends) {
    if (!files.has(edge.loc.file)) files.set(edge.loc.file, files.size);
  }
  return ends.sort(
    (a, b) =>
      files.get(a.edge.loc.file)! - files.get(b.edge.loc.file)! ||
      a.edge.loc.start.offset - b.edge.loc.start.offset,
  );
}

/** A sync edge between two numbered nodes. */
interface Hop {
  edge: KrsEdge;
  via?: CycleStep;
  from: number;
  to: number;
}

/**
 * The component each node is in (Tarjan), in time linear in the nodes and
 * edges. The walk keeps its own stack: a recursive one ran out of call stack on
 * a long sync chain, and this runs inside `Parser.parse`, where a throw would
 * refuse a well-formed document (#2791).
 */
function stronglyConnectedComponents(out: readonly (readonly Hop[])[]): number[] {
  const component = new Array<number>(out.length).fill(-1);
  const index = new Array<number>(out.length).fill(-1);
  const low = new Array<number>(out.length).fill(0);
  // Nodes entered whose component is not settled yet.
  const open: number[] = [];
  let entered = 0;
  let components = 0;
  const stack: { node: number; next: number }[] = [];
  const enter = (node: number): void => {
    index[node] = low[node] = entered++;
    open.push(node);
    stack.push({ node, next: 0 });
  };
  for (let root = 0; root < out.length; root++) {
    if (index[root] !== -1) continue;
    enter(root);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const { node } = frame;
      if (frame.next < out[node].length) {
        const { to } = out[node][frame.next++];
        if (index[to] === -1) enter(to);
        else if (component[to] === -1) low[node] = Math.min(low[node], index[to]);
        continue;
      }
      stack.pop();
      if (stack.length > 0) {
        const caller = stack[stack.length - 1].node;
        low[caller] = Math.min(low[caller], low[node]);
      }
      if (low[node] !== index[node]) continue;
      let member: number;
      do {
        member = open.pop()!;
        component[member] = components;
      } while (member !== node);
      components++;
    }
  }
  return component;
}

/**
 * The hops of a shortest path between two nodes of one component. Of several,
 * the one whose edges are written first at each node.
 */
function shortestPath(
  out: readonly (readonly Hop[])[],
  component: readonly number[],
  start: number,
  end: number,
): Hop[] {
  const cameBy = new Map<number, Hop | undefined>([[start, undefined]]);
  const queue = [start];
  for (let i = 0; i < queue.length && !cameBy.has(end); i++) {
    for (const hop of out[queue[i]]) {
      if (component[hop.to] !== component[start] || cameBy.has(hop.to)) continue;
      cameBy.set(hop.to, hop);
      queue.push(hop.to);
    }
  }
  const path: Hop[] = [];
  for (let hop = cameBy.get(end); hop; hop = cameBy.get(hop.from)) path.push(hop);
  return path.reverse();
}

/**
 * Sets `KrsEdge.cyclic` on the edges to draw as a cycle, clearing it everywhere else
 * so a re-derivation never leaves a stale flag. Those are the edges of a cycle that
 * edges written between the nodes of a frame, the children of a system or of
 * "Unassigned", close on their own. Every other cycle is only warned about
 * (`findCyclicDependencies`). Domains of one service can be so entangled that nearly
 * every line between them is on a cycle, and red would then point at nothing
 * (#4404). A line gathered from the edges of domains is written nowhere, and keeps
 * the color that says so (#4417).
 * Called while a model is being built: by the Parser on the file it is
 * constructing, and by the ImportResolver on the merged model, where a cycle
 * split across files first becomes visible (TPL-2221). No pass that is handed
 * a finished model calls it (TPL-2791).
 */
export function markCyclicEdges(file: KrsFile): void {
  const cyclicEdges = new Set<KrsEdge>();
  for (const { frame, path } of framesOf(file)) {
    const { hops, component } = graphOf(edgesBetweenChildren(frame, path));
    for (const { edge, from, to } of hops) {
      if (component[from] === component[to]) cyclicEdges.add(edge);
    }
  }
  const visit = (edges: KrsEdge[]): void => {
    for (const edge of edges) {
      if (cyclicEdges.has(edge)) edge.cyclic = true;
      else delete edge.cyclic;
    }
  };
  const walk = (nodes: KrsNode[]): void => {
    for (const node of nodes) {
      visit(node.edges);
      walk(node.children);
    }
  };
  for (const { frame } of framesOf(file)) {
    visit(frame.edges);
    walk(frame.children);
  }
}
