import type { Diagnostic, KrsFile, KrsNode } from "../types/ast.js";
import type { SourceRange } from "../types/tokens.js";

type CollisionDiagnostic = Extract<
  Diagnostic,
  {
    code:
      | "duplicate-node-in-system"
      | "duplicate-node-id-parent"
      | "duplicate-node-in-deploy"
      | "duplicate-team-in-organization";
  }
>;

/** Two children of `parent` have the id `nodeId`. */
export function nodeCollision(parent: KrsNode, nodeId: string): CollisionDiagnostic {
  return parent.kind === "system"
    ? {
        severity: "error",
        code: "duplicate-node-in-system",
        params: { nodeId, systemId: parent.id },
      }
    : { severity: "error", code: "duplicate-node-id-parent", params: { nodeId } };
}

interface Declaration {
  loc: SourceRange;
}

/**
 * Where two declarations met: `["deploy" | "organization" | "system", id, …ids]`,
 * or `["", …ids]` below a top-level node.
 */
export type CollisionPath = readonly string[];

export const TOP_LEVEL: CollisionPath = [""];

export function systemPath(system: KrsNode): CollisionPath {
  return ["system", system.id];
}

/** What collided at one path: the declarations, each with those it collided with. */
interface Place<T> {
  diagnostic: CollisionDiagnostic;
  /** The nodes each came as: a path import brings a declaration without its body. */
  nodes: Map<SourceRange, Set<T>>;
  against: Map<SourceRange, Set<SourceRange>>;
}

/**
 * The collisions the merges of a project's files met, reported once the entry's
 * model is complete (#4183).
 *
 * Every file merges its own imports, so two declarations can collide in several
 * files, and which of them is kept depends on the order each file imports them
 * in. The author sees the entry's model: each declaration that model left out is
 * one error, whichever files' merges met it.
 *
 * A declaration is known by its `loc` object, which every copy of it shares.
 */
export class CollisionReports<T extends Declaration> {
  private places = new Map<string, Place<T>>();

  /** `isPartOf` tells whether `node` is in the model through `shown`, another declaration. */
  constructor(
    private readonly report: (diagnostic: Diagnostic) => void,
    private readonly isPartOf: (node: T, shown: T) => boolean = () => false,
  ) {}

  /** `kept` and `leftOut` met at `path`; the location is decided in {@link flush}. */
  add(path: CollisionPath, diagnostic: CollisionDiagnostic, kept: T, leftOut: T): void {
    const key = JSON.stringify(path);
    const place = this.places.get(key) ?? { diagnostic, nodes: new Map(), against: new Map() };
    this.places.set(key, place);
    for (const [one, other] of [
      [kept, leftOut],
      [leftOut, kept],
    ]) {
      place.nodes.set(one.loc, (place.nodes.get(one.loc) ?? new Set()).add(one));
      place.against.set(one.loc, (place.against.get(one.loc) ?? new Set()).add(other.loc));
    }
  }

  /** Reports what was added, against `entry`, the finished model of the file asked for. */
  flush(entry: KrsFile): void {
    if (this.places.size === 0) return;
    const shown = shownIn(entry, this.places) as Map<string, T[]>;
    // Below a system the message names no parent, so two places can give one error.
    const reported = new Map<string, Set<SourceRange>>();
    for (const [key, place] of this.places) {
      const { diagnostic } = place;
      const message = JSON.stringify([diagnostic.code, diagnostic.params]);
      const done = reported.get(message) ?? new Set<SourceRange>();
      reported.set(message, done);
      const report = (loc: SourceRange) => {
        if (done.has(loc)) return;
        done.add(loc);
        this.report({ ...diagnostic, loc });
      };
      const here = shown.get(key) ?? [];
      const isShown = (loc: SourceRange) => {
        const nodes = [...(place.nodes.get(loc) ?? [])];
        return here.some((s) => s.loc === loc || nodes.every((n) => this.isPartOf(n, s)));
      };
      for (const group of groupsOf(place)) {
        const leftOut = group.filter((loc) => !isShown(loc));
        // Where the entry shows none of them, or all, the one that was kept first stands.
        const some = leftOut.length > 0 && leftOut.length < group.length;
        for (const loc of some ? leftOut : group.slice(1)) report(loc);
      }
    }
    this.places.clear();
  }
}

/** The declarations of `place` that collided with each other, directly or through others. */
function groupsOf({ against }: Place<unknown>): SourceRange[][] {
  const seen = new Set<SourceRange>();
  const groups: SourceRange[][] = [];
  for (const first of against.keys()) {
    if (seen.has(first)) continue;
    // A set also takes what is added while it is gone through.
    const group = new Set([first]);
    for (const loc of group) {
      seen.add(loc);
      against.get(loc)?.forEach((other) => group.add(other));
    }
    groups.push([...group]);
  }
  return groups;
}

/** The declarations `entry` shows at each of `places`. */
function shownIn(entry: KrsFile, places: ReadonlyMap<string, unknown>): Map<string, Declaration[]> {
  const shown = new Map<string, Declaration[]>();
  const add = (path: CollisionPath, declaration: Declaration) => {
    const key = JSON.stringify(path);
    if (!places.has(key)) return;
    const here = shown.get(key);
    if (here) here.push(declaration);
    else shown.set(key, [declaration]);
  };
  for (const { id, nodes } of entry.deploys) {
    for (const unit of nodes) add(["deploy", id, unit.id], unit);
  }
  for (const { id, teams } of entry.organizations) {
    for (const team of teams) add(["organization", id, team.id], team);
  }
  const open: { node: KrsNode; path: CollisionPath }[] = [];
  for (const system of entry.systems) open.push({ node: system, path: ["system", system.id] });
  for (const list of [entry.services, entry.clients, entry.domains]) {
    for (const node of list) open.push({ node, path: ["", node.id] });
  }
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    for (const child of next.node.children) {
      const path = [...next.path, child.id];
      add(path, child);
      open.push({ node: child, path });
    }
  }
  return shown;
}
