import type { KrsEdge, KrsFile, KrsNode, NodeIdPath } from "../types/ast.js";
import { childEnd } from "../resolver/edge-target.js";
import type { Warning } from "../types/warnings.js";

/**
 * Sync dependency cycles, found per scope: a system's edges and the edges of
 * every node below it are each searched on their own, and a cycle that crosses
 * scopes is not looked for. Async edges are left out, since an async cycle is
 * usually an intended eventual-consistency pattern, and so are entity relation
 * edges, whose self-loops and mutual references are ordinary ER shapes.
 *
 * An edge is on a cycle exactly when each of its ends can be reached from the
 * other, that is, when both are in one strongly connected component. So every
 * such edge is found, whatever order the lines are in (#4389). Each component
 * gets one warning, and so does each edge from a node to itself.
 *
 * Pure: it reads the model and returns what it found (#2791). The flag the
 * renderers read is written by `markCyclicEdges`, which only the two places
 * that build a model call; `analyze()` takes just the warnings.
 */
export function findCyclicDependencies(
  file: KrsFile,
  /**
   * `false` skips building the warnings, which is all `markCyclicEdges` needs.
   * Marking runs on every parse.
   */
  { withWarnings = true }: { withWarnings?: boolean } = {},
): {
  cyclicEdges: Set<KrsEdge>;
  warnings: Warning[];
} {
  const cyclicEdges = new Set<KrsEdge>();
  const warnings: Warning[] = [];

  /** `canvases` are the paths of the blocks whose children the edges connect. */
  function detectInEdges(edges: KrsEdge[], ...canvases: NodeIdPath[]): void {
    // A source is an id on one of those canvases, so a target there is one too,
    // however it is spelled (#4054). Any other target closes no cycle.
    const toOf = (edge: KrsEdge): string => {
      for (const canvas of canvases) {
        const id = childEnd(edge, canvas);
        if (id !== undefined) return id;
      }
      return edge.to;
    };

    // Nodes are numbered in the order the edges first name them.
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
    for (const edge of edges) {
      if (edge.kind !== "sync") continue;
      const hop = { edge, from: node(edge.from), to: node(toOf(edge)) };
      hops.push(hop);
      out[hop.from].push(hop);
    }
    if (hops.length === 0) return;

    const component = stronglyConnectedComponents(out);
    const reported = new Set<number>();
    let members: string[][] | undefined;
    for (const hop of hops) {
      const { edge, from, to } = hop;
      if (component[from] !== component[to]) continue;
      cyclicEdges.add(edge);
      if (!withWarnings) continue;
      if (from === to) {
        warnings.push({
          kind: "cyclic-dependency",
          params: { cyclePath: [ids[from], ids[from]], alsoInCycle: [] },
          loc: edge.loc,
        });
        continue;
      }
      if (reported.has(component[from])) continue;
      reported.add(component[from]);

      // The first edge written between two nodes of the component, and the
      // shortest way back.
      const cycle = [hop, ...shortestPath(out, component, to, from)];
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
        },
        loc: cycle[cycle.length - 1].edge.loc,
      });
    }
  }

  function walkNodes(nodes: KrsNode[], parent: NodeIdPath): void {
    for (const node of nodes) {
      const path = [...parent, node.id];
      if (node.kind !== "entity") detectInEdges(node.edges, parent, path);
      walkNodes(node.children, path);
    }
  }

  for (const system of file.systems) {
    detectInEdges(system.edges, [system.id]);
    walkNodes(system.children, [system.id]);
  }

  return { cyclicEdges, warnings };
}

/** A sync edge between two numbered nodes. */
interface Hop {
  edge: KrsEdge;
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
 * Sets `KrsEdge.cyclic` on exactly the edges `findCyclicDependencies` reports,
 * clearing it everywhere else first so a re-derivation never leaves a stale
 * flag. Called while a model is being built: by the Parser on the file it is
 * constructing, and by the ImportResolver on the merged model, where a cycle
 * split across files first becomes visible (TPL-2221). No pass that is handed
 * a finished model calls it (TPL-2791).
 */
export function markCyclicEdges(file: KrsFile): void {
  const { cyclicEdges } = findCyclicDependencies(file, { withWarnings: false });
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
  for (const system of file.systems) {
    visit(system.edges);
    walk(system.children);
  }
}
