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

interface Declaration {
  loc: SourceRange;
}

/** What collided at one place: the declarations, each with those it collided with. */
interface Place {
  diagnostic: CollisionDiagnostic;
  declarations: Map<SourceRange, Declaration>;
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
  private places = new Map<string, Place>();

  /**
   * `isPartOf` tells whether a declaration is in the model through `shown`, a node
   * with another `loc`: it was merged in, or could be, and so is not left out.
   */
  constructor(
    private readonly report: (diagnostic: Diagnostic) => void,
    private readonly isPartOf: (declaration: T, shown: T) => boolean = () => false,
  ) {}

  /** `diagnostic` says where the two met; its location is decided in {@link flush}. */
  add(diagnostic: CollisionDiagnostic, kept: T, leftOut: T): void {
    const key = placeOf(diagnostic);
    const place = this.places.get(key) ?? {
      diagnostic,
      declarations: new Map(),
      against: new Map(),
    };
    this.places.set(key, place);
    for (const [one, other] of [
      [kept, leftOut],
      [leftOut, kept],
    ]) {
      if (!place.declarations.has(one.loc)) place.declarations.set(one.loc, one);
      const against = place.against.get(one.loc) ?? new Set();
      place.against.set(one.loc, against.add(other.loc));
    }
  }

  /** Reports what was added, against `entry`, the finished model of the file asked for. */
  flush(entry: KrsFile): void {
    if (this.places.size === 0) return;
    const shown = shownIn(entry);
    for (const [key, place] of this.places) {
      const reported = new Set<SourceRange>();
      const shownHere = (shown.get(key) ?? []) as T[];
      const isShown = (loc: SourceRange) => {
        const declaration = place.declarations.get(loc) as T;
        return shownHere.some((s) => s.loc === loc || this.isPartOf(declaration, s));
      };
      const report = (loc: SourceRange) => {
        reported.add(loc);
        this.report({ ...place.diagnostic, loc });
      };
      for (const group of groupsOf(place)) {
        const leftOut = group.filter((loc) => !isShown(loc));
        // Where the entry shows none of them, the one that was kept first stands.
        for (const loc of leftOut.length < group.length ? leftOut : group.slice(1)) report(loc);
        // No collision goes without an error, also where the entry's node could
        // be one with both sides.
        for (const loc of group) {
          for (const other of place.against.get(loc) ?? []) {
            if (!reported.has(loc) && !reported.has(other)) report(other);
          }
        }
      }
    }
    this.places.clear();
  }
}

/** The declarations of `place` that collided with each other, directly or through others. */
function groupsOf({ against }: Place): SourceRange[][] {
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
function shownIn(entry: KrsFile): Map<string, Declaration[]> {
  const shown = new Map<string, Declaration[]>();
  const add = (place: string, declaration: Declaration) => {
    const here = shown.get(place);
    if (here) here.push(declaration);
    else shown.set(place, [declaration]);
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
