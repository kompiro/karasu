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

interface Collision {
  diagnostic: CollisionDiagnostic;
  kept: SourceRange;
  leftOut: SourceRange;
}

/**
 * The collisions the merges of a project's files met, reported once the entry's
 * model is complete (#4183).
 *
 * Every file merges its own imports, so two declarations can collide in several
 * files, and which of them is kept depends on the order each file imports them
 * in. The author sees the entry's model: a collision is one error, at the
 * declaration that model left out, whichever file's merge met it first.
 *
 * A declaration is known by its `loc` object, which every copy of it shares.
 */
export class CollisionReports {
  private collisions: Collision[] = [];

  constructor(private readonly report: (diagnostic: Diagnostic) => void) {}

  /** `diagnostic` says where the two met; its location is decided in {@link flush}. */
  add(
    diagnostic: CollisionDiagnostic,
    kept: { loc: SourceRange },
    leftOut: { loc: SourceRange },
  ): void {
    this.collisions.push({ diagnostic, kept: kept.loc, leftOut: leftOut.loc });
  }

  /** Reports what was added, against `entry`, the finished model of the file asked for. */
  flush(entry: KrsFile): void {
    if (this.collisions.length === 0) return;
    const shown = shownIn(entry);
    const settled = new Map<string, Map<SourceRange, Set<SourceRange>>>();
    const reported = new Map<string, Set<SourceRange>>();
    for (const { diagnostic, kept, leftOut } of this.collisions) {
      const place = placeOf(diagnostic);
      const known = settled.get(place) ?? new Map<SourceRange, Set<SourceRange>>();
      settled.set(place, known);
      if (known.get(kept)?.has(leftOut) || known.get(leftOut)?.has(kept)) continue;
      known.set(kept, (known.get(kept) ?? new Set()).add(leftOut));

      const inEntry = shown.get(place);
      // Where the entry shows neither, or both, the merge that met them decides.
      const loc = inEntry?.has(leftOut) && !inEntry.has(kept) ? kept : leftOut;
      // One declaration can lose to a different one in each file.
      const done = reported.get(place) ?? new Set<SourceRange>();
      reported.set(place, done);
      if (done.has(loc)) continue;
      done.add(loc);
      this.report({ ...diagnostic, loc });
    }
    this.collisions = [];
  }
}

/** The block two declarations met in, and the id they share. */
function placeOf({ code, params }: CollisionDiagnostic): string {
  switch (code) {
    case "duplicate-node-in-deploy":
      return placeKey("deploy", params.deployId, params.nodeId);
    case "duplicate-team-in-organization":
      return placeKey("organization", params.orgId, params.teamId);
    case "duplicate-node-in-system":
      return placeKey("system", params.systemId, params.nodeId);
    case "duplicate-node-id-parent":
      return placeKey("below", "", params.nodeId);
  }
}

function placeKey(block: string, blockId: string, id: string): string {
  return JSON.stringify([block, blockId, id]);
}

/**
 * The declarations `entry` shows at each {@link placeOf}. Below a system the
 * diagnostic names no parent, so those are one place for each id.
 */
function shownIn(entry: KrsFile): Map<string, Set<SourceRange>> {
  const shown = new Map<string, Set<SourceRange>>();
  const add = (place: string, { loc }: { loc: SourceRange }) => {
    shown.set(place, (shown.get(place) ?? new Set()).add(loc));
  };
  for (const { id, nodes } of entry.deploys) {
    for (const unit of nodes) add(placeKey("deploy", id, unit.id), unit);
  }
  for (const { id, teams } of entry.organizations) {
    for (const team of teams) add(placeKey("organization", id, team.id), team);
  }
  const open: KrsNode[] = [];
  for (const { id, children } of entry.systems) {
    for (const child of children) {
      add(placeKey("system", id, child.id), child);
      open.push(child);
    }
  }
  for (const list of [entry.services, entry.clients, entry.domains]) {
    for (const node of list) open.push(node);
  }
  for (let node = open.pop(); node !== undefined; node = open.pop()) {
    for (const child of node.children) {
      add(placeKey("below", "", child.id), child);
      open.push(child);
    }
  }
  return shown;
}
