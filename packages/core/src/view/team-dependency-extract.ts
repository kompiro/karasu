// ---------------------------------------------------------------------------
// Team dependency derivation (#2597 slice A / #2635).
//
// The Conway join karasu could already answer but made the reader perform by
// hand: `owns` says which team holds which node, the logical edges say which
// nodes depend on which, so `edge(from, to) × ownership` says which pairs of
// teams have to talk. Nothing new is written in `.krs` to make this appear —
// the same stance ADR-1062 took for the CRUD matrix.
//
// Three choices carry the weight, and each is here because the naive version
// of it is wrong:
//
//   1. **Ownership is read 1:N** (`buildTeamOwnership`, not `ownerIndex`).
//      A 1:1 index resolves co-ownership to a migration primary, which drops
//      the team being handed *away from* — the one an inverse-Conway handoff
//      most needs to coordinate with (TPL-2161).
//   2. **Ownership is inherited** up to the nearest owned ancestor. Dependencies
//      are recorded at domain granularity while `owns` is usually written at
//      service granularity, so without the walk nearly every interesting edge
//      resolves to nothing. Specified in `docs/spec/syntax.md` § team node.
//   3. **Endpoints resolve through the shared resolver** (`resolveEdgeEndpoint`),
//      never through a local re-derivation of the suffix rule. Re-spelling how
//      a reference reaches a node is the drift TPL-2032 / TPL-2577 name; see
//      `endpointNodes` for the one place this reads past `peers(C)` and why.
//
// What the derivation does *not* do is judge. It reports that two teams are
// coupled and how many edges say so; it does not rank, threshold, or advise —
// the same "observe, do not decide" position `docs/concepts.md` takes on cycles.
// ---------------------------------------------------------------------------

import type { EdgeKind, KrsEdge, KrsFile, KrsNode, NodeIdPath } from "../types/ast.js";
import { displayGroupId, forEachTeam, teamPathOf } from "../types/group-key.js";
import { buildTeamOwnership, type DeclaredNodePath } from "../parser/reference-validation.js";
import { nodePathRefId, parseNodePathRefId } from "../parser/node-path.js";
import { OWNS_TARGET_KIND_SET } from "../types/ast.js";
import {
  buildEdgeEndpointIndex,
  edgeEndpointRef,
  resolveEdgeEndpoint,
  type EdgeEndpointIndex,
} from "../resolver/edge-endpoint.js";
import { childEnd, targetReadings } from "../resolver/edge-target.js";
import { isSourceRejected } from "./anchored-edges.js";

/**
 * How two teams stand to each other in the org tree.
 *
 * `nested` is not a weaker `cross-team`, it is a different fact: a working
 * group inside its parent team already shares a reporting line, so counting
 * the pair as a cross-team path inflates the graph with coordination that
 * the org structure already provides.
 */
export type TeamDependencyRelation = "cross-team" | "nested";

/** One logical edge that induced a derived dependency. */
export interface TeamDependencyEdge {
  /** Endpoint references as the author wrote them. */
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string;
  /** Full path (`nodePathRefId`) each endpoint resolved to. */
  fromPath: string;
  toPath: string;
  /** True when the endpoint's team came from an ancestor rather than its own `owns`. */
  fromInherited: boolean;
  toInherited: boolean;
}

/** One derived dependency between two teams, for one edge kind. */
export interface TeamDependency {
  fromTeam: string;
  toTeam: string;
  /**
   * Each team's full path (`nodePathRefId`), organization first. The ids alone do
   * not tell two teams apart: two organizations can each have a team `T` (#4250).
   */
  fromTeamPath: string;
  toTeamPath: string;
  /**
   * `sync` and `async` are never folded together: an async edge is deliberate
   * loose coupling and therefore a weaker coordination requirement, the same
   * reason cycle detection excludes it (`docs/concepts.md`). One team pair
   * coupled both ways yields two dependencies.
   */
  kind: EdgeKind;
  relation: TeamDependencyRelation;
  /** Every edge that induced this pair, in declaration order. */
  via: TeamDependencyEdge[];
}

/**
 * A node whose declared owner differs from the team owning the node it sits
 * **inside** — ownership crossing containment rather than crossing a call.
 *
 * The edge join cannot see containment at all, so this is invisible to it
 * whether or not an edge also happens to cross the same boundary — the two
 * signals are independent, and a team pair can produce both. Either way the
 * two teams have to agree on the enclosing structure: the ownership split and
 * the structural split disagree. That makes it arguably the stronger
 * inverse-Conway smell of the two signals this module derives.
 */
export interface StructuralOverlap {
  /** Full path (`nodePathRefId`) of the node whose ownership crosses in. */
  path: string;
  kind: string;
  /**
   * The teams whose ownership actually crosses — those that declared `owns` on
   * this node and **not** on the enclosing one.
   *
   * A team on both sides owns something inside its own holdings, which is not
   * an overlap at all (it is the case AT-C pins as unreported). Listing it here
   * would put it in the markdown row and emit a `A,A` csv pair, naming a team
   * as part of a breach it is not part of.
   */
  teams: string[];
  /** The full path of each of `teams`, in the same order. */
  teamPaths: string[];
  /** Full path of the nearest ancestor that is itself declared-owned. */
  insidePath: string;
  insideKind: string;
  /** Teams that declared `owns` on that ancestor. */
  insideTeams: string[];
  /** The full path of each of `insideTeams`, in the same order. */
  insideTeamPaths: string[];
  /**
   * Whether the two sides sit in one team's subtree in the org tree, exactly as
   * on {@link TeamDependency}.
   *
   * A working group owning something inside its parent team's node is a
   * different fact from two unrelated teams interleaving, and for the same
   * reason it is on the dependency side: the nested case is already covered by
   * a reporting line, and counting it as a cross-org breach inflates the
   * signal. `nested` when *every* pairing of an inner and an outer team is an
   * ancestor pair — one genuinely foreign owner is enough to make the whole
   * overlap cross-team.
   */
  relation: TeamDependencyRelation;
}

/** An endpoint that names a real node which no team owns, directly or by inheritance. */
export interface UnownedEndpoint {
  /** Full path (`nodePathRefId`) of the node. */
  path: string;
  kind: string;
  /** The edges that reached it, in declaration order. */
  via: { from: string; to: string; kind: EdgeKind }[];
}

/** A declared team. `path` is its full path (`nodePathRefId`), and what identifies it. */
export interface TeamDependencyTeam {
  id: string;
  label?: string;
  path: string;
}

export interface TeamDependencyReport {
  /** Every declared team, in declaration order — the axis order of any projection. */
  teams: TeamDependencyTeam[];
  dependencies: TeamDependency[];
  /**
   * Endpoints that resolved to a node with no owning team.
   *
   * Surfaced rather than silently dropped: the derivation is only as complete
   * as `owns`, and a sparse graph presented without its remainder reads as
   * "this is the whole model" (TPL-2075 / TPL-2170). `user` endpoints are
   * deliberately absent — an actor is not a team's property
   * (`OWNABLE_LOGICAL_KINDS`), so `user -> client` cannot produce a team
   * dependency. That is the specification, not a gap in the model.
   */
  unowned: UnownedEndpoint[];
  /**
   * Ownership that crosses containment (#2637).
   *
   * A separate list rather than another kind of `dependencies` entry, because
   * it is a different kind of fact: a dependency says one team's node calls
   * another's, an overlap says one team's node *lives inside* another's. Folding
   * them into one channel would make the count of "team pairs that must
   * coordinate" answer two questions at once.
   */
  overlaps: StructuralOverlap[];
}

/**
 * Whether a node could carry an owner at all — itself, or through the ancestor
 * walk `resolveOwners` performs.
 *
 * An endpoint that fails this is not an ownership gap, it is a kind the spec
 * places outside ownership: `owns` accepts service / domain / client and the
 * infra blocks (`OWNS_TARGET_KINDS`), so an actor and a `system` can never be
 * owned and neither has an ownable ancestor to inherit from. Reporting them as
 * unowned would ask the reader to write an `owns` line that `invalid-owns`
 * then refuses — an entry that can never be closed. An infra *leaf* fails on
 * its own kind but passes on its enclosing block, which is exactly right: the
 * block is the ownership unit.
 */
function couldBeOwned(path: NodeIdPath, index: EdgeEndpointIndex): boolean {
  const declared = index.declared;
  for (let length = path.length; length > 0; length--) {
    const id = path[length - 1];
    const prefix = path.slice(0, length);
    const node = (declared.get(id) ?? []).find(
      (d) => nodePathRefId(d.path) === nodePathRefId(prefix),
    );
    if (node !== undefined && OWNS_TARGET_KIND_SET.has(node.kind)) return true;
  }
  return false;
}

/**
 * Every declared team, in declaration order. A team declared twice at one path is
 * one team, so the first declaration fixes its place.
 */
function listTeams(file: KrsFile): TeamDependencyTeam[] {
  const teams = new Map<string, TeamDependencyTeam>();
  forEachTeam(file.organizations, ({ id, label }, fullPath) => {
    const path = nodePathRefId(fullPath);
    if (!teams.has(path)) teams.set(path, { id, ...(label === undefined ? {} : { label }), path });
  });
  return [...teams.values()];
}

/** The path of a `teamKey`, in the form the report gives it. */
function teamRef(key: string): string {
  return nodePathRefId(teamPathOf(key) ?? [key]);
}

/** Whether one of two teams (`teamKey`) contains the other. */
function isAncestorPair(a: string, b: string): boolean {
  const [outer, inner] = [teamPathOf(a) ?? [a], teamPathOf(b) ?? [b]].sort(
    (x, y) => x.length - y.length,
  );
  return outer.length < inner.length && outer.every((id, i) => id === inner[i]);
}

/** What a node's path resolved to on the ownership relation. */
interface OwnerResolution {
  /** Each as its `teamKey`. */
  teams: string[];
  /** True when the owners came from an ancestor's `owns`, not the node's own. */
  inherited: boolean;
}

/**
 * Resolve a node's owning teams, walking up to the nearest owned ancestor.
 *
 * The walk is the whole point (決定 2 of the design, now
 * `docs/spec/syntax.md` § team node): `owns` is written at service
 * granularity while edges are recorded at domain granularity, so a resolver
 * that only reads the node's own entry answers "no owner" for nearly every
 * edge worth deriving. The nearest owned ancestor wins outright — a closer
 * declaration is a more specific statement about that subtree, not something
 * to union with what encloses it.
 */
function resolveOwners(
  path: NodeIdPath,
  ownership: ReadonlyMap<string, string[]>,
): OwnerResolution | undefined {
  for (let length = path.length; length > 0; length--) {
    const owners = ownership.get(nodePathRefId(path.slice(0, length)));
    if (owners !== undefined && owners.length > 0) {
      return { teams: owners, inherited: length !== path.length };
    }
  }
  return undefined;
}

/** Every node that can declare edges, paired with the container the edges belong to. */
function collectEdgeContainers(file: KrsFile): KrsNode[] {
  const containers: KrsNode[] = [];
  const walk = (node: KrsNode): void => {
    containers.push(node);
    for (const child of node.children) walk(child);
  };
  for (const system of file.systems) walk(system);
  for (const node of topLevelRoots(file)) walk(node);
  return containers;
}

/**
 * The nodes declared outside any `system`, in one place.
 *
 * Every walk over the model needs this list, and it was spelled out per walk.
 * A seventh ownable top-level collection added to `KrsFile` would then reach
 * some walks and not others — no type error, no failing test, just a kind that
 * derives dependencies but never reports an overlap.
 */
function topLevelRoots(file: KrsFile): KrsNode[] {
  return [
    ...file.services,
    ...file.clients,
    ...file.domains,
    ...file.databases,
    ...file.queues,
    ...file.storages,
  ];
}

/**
 * The declared nodes one endpoint reference names.
 *
 * `peers(C)` narrows a reference to what the declaring block can reach, which
 * is the precise answer whenever it applies — it is what tells two same-named
 * nodes in two systems apart. But it deliberately does **not** cover every
 * placement that renders: `docs/spec/syntax.md` § Endpoint scope exempts two,
 * of which `domain` -> `domain` at any distance is the one that matters here.
 * A cross-service domain edge is exactly where a dependency is usually
 * recorded, and it is outside `peers(C)` by construction (the peer set is the
 * declaring service's children), so reading `inScope` alone would derive almost
 * nothing on a real model.
 *
 * So: the scope-narrowed set when it accepts the reference, otherwise the
 * suffix match **confined to the top-level root the edge was declared under**.
 *
 * That confinement keeps the fallback from becoming a second, laxer reach
 * rule. A bare id broadcasts to every node with that id, so an unbounded
 * fallback pairs `Da -> Db` in one system with a same-named `Db` in another
 * and derives a coordination partner no view draws — the checker/view drift
 * TPL-2032 / TPL-2577 name — while inflating the provenance count of a single
 * authored edge on the way. Every placement the scope rule exempts (a
 * `domain` -> `domain` edge, a service-anchored one) lives under one root by
 * construction, so nothing that legitimately renders is lost, and reaching
 * into another system still takes the anchored spelling the branch above
 * already accepts.
 *
 * Whether an out-of-scope edge *draws* is a separate question, owned by
 * `edge-endpoint-not-at-scope`. A dependency the author declared is a fact
 * about the model whether or not a view has somewhere to put it.
 */
function endpointNodes(
  index: EdgeEndpointIndex,
  container: KrsNode,
  ref: NodeIdPath,
): readonly DeclaredNodePath[] {
  const resolution = resolveEdgeEndpoint(index, container, ref);
  if (resolution.inScope.length > 0) return resolution.inScope;
  const root = index.pathOf(container)[0];
  return resolution.matches.filter((m) => m.path[0] === root);
}
/**
 * A team id may contain spaces, dots and most punctuation (`team "Team A"`
 * parses), so no printable separator is safe to join on: `"Team" + sep + "A B"`
 * and `"Team A" + sep + "B"` would collide, and the second pair's edges would
 * be appended to the first pair's row while the pair itself vanished. JSON is
 * a total encoding, which is what a composite key needs — the same reason
 * `nodePathIdentityKey` exists for paths.
 */
function dependencyKey(fromTeam: string, toTeam: string, kind: EdgeKind): string {
  return JSON.stringify([fromTeam, toTeam, kind]);
}

/**
 * Derive the team-to-team dependencies a model already implies.
 *
 * Takes the **merged** `KrsFile` rather than a compiled system view, for the
 * same reason every reference check does: path keys must come from the tree
 * the ownership index was built against. A compile result's `systems` carries
 * the synthetic `__unassigned__` wrapper, which is a rendering frame and not
 * part of any node's path — reading it here would key the join one segment
 * away from `owns` (TPL-1352). Cross-file `organization` blocks are unioned by
 * the import resolver before this sees them (§S4), so a team declared in one
 * file and the nodes it owns in another join normally.
 */
export function extractTeamDependencies(file: KrsFile): TeamDependencyReport {
  const ownership = buildTeamOwnership(file);
  const teams = listTeams(file);
  const endpointIndex = buildEdgeEndpointIndex(file);

  const dependencies = new Map<string, TeamDependency>();
  const unowned = new Map<string, UnownedEndpoint>();

  const noteUnowned = (match: DeclaredNodePath, edge: KrsEdge): void => {
    if (!couldBeOwned(match.path, endpointIndex)) return;
    const key = nodePathRefId(match.path);
    const entry = unowned.get(key);
    const via = { from: edge.from, to: edge.to, kind: edge.kind };
    if (entry === undefined) {
      unowned.set(key, { path: key, kind: match.kind, via: [via] });
    } else {
      entry.via.push(via);
    }
  };

  for (const container of collectEdgeContainers(file)) {
    // Relations inside an `entity` block are associations between conceptual
    // entities, not calls — the same reason cycle detection skips them
    // (`resolver/warnings.ts`). They are also the one endpoint kind
    // `resolveEdgeEndpoint` deliberately declines to scope (ADR-1911 hands
    // that to the entity view), so deriving from them would resolve some
    // relations and silently drop others.
    if (container.kind === "entity") continue;

    for (const edge of container.edges) {
      // A rejected edge is no dependency on any view outside its block (#4142).
      if (isSourceRejected(container, edge)) continue;
      const fromMatches = endpointNodes(endpointIndex, container, edgeEndpointRef(edge.from));
      // An edge between two children of this block ends on that sibling. Any other
      // is read here and not from `edge.target`: an id that names several nodes
      // stands for all of them, and not only for the one a view draws.
      const inside = edge.target && childEnd(edge, endpointIndex.pathOf(container));
      const toMatches =
        (inside && edge.target ? [edge.target] : targetReadings(edge))
          .map((ref) => endpointNodes(endpointIndex, container, ref))
          .find((matches) => matches.length > 0) ?? [];
      const resolve = (matches: readonly DeclaredNodePath[]) =>
        matches.map((match) => ({ match, owners: resolveOwners(match.path, ownership) }));
      const fromResolved = resolve(fromMatches);
      const toResolved = resolve(toMatches);

      // Gaps are recorded per (endpoint, edge), not per pairing, so a co-owned
      // counterpart on the other end cannot multiply one gap into several. This
      // runs *before* the pairing bails below: an endpoint that named no
      // declared node is `unresolved-edge-endpoint`'s business, but that says
      // nothing about the endpoint on the other end, whose ownership gap is
      // real either way.
      const noted = new Set<string>();
      for (const { match, owners } of [...fromResolved, ...toResolved]) {
        if (owners !== undefined) continue;
        const key = nodePathRefId(match.path);
        if (noted.has(key)) continue;
        noted.add(key);
        noteUnowned(match, edge);
      }

      // No pair can be derived when one side names nothing declared. An
      // unresolved *reference* is not an ownership gap, so it adds no entry
      // above either — `unresolved-edge-endpoint` is its surface.
      if (fromMatches.length === 0 || toMatches.length === 0) continue;

      for (const { match: fromMatch, owners: fromOwners } of fromResolved) {
        if (fromOwners === undefined) continue;
        for (const { match: toMatch, owners: toOwners } of toResolved) {
          if (toOwners === undefined) continue;

          for (const fromTeam of fromOwners.teams) {
            for (const toTeam of toOwners.teams) {
              // An edge inside one team's holdings is internal work, not a
              // dependency between teams.
              if (fromTeam === toTeam) continue;
              const key = dependencyKey(fromTeam, toTeam, edge.kind);
              const via: TeamDependencyEdge = {
                from: edge.from,
                to: edge.to,
                kind: edge.kind,
                ...(edge.label === undefined ? {} : { label: edge.label }),
                fromPath: nodePathRefId(fromMatch.path),
                toPath: nodePathRefId(toMatch.path),
                fromInherited: fromOwners.inherited,
                toInherited: toOwners.inherited,
              };
              const existing = dependencies.get(key);
              if (existing === undefined) {
                dependencies.set(key, {
                  fromTeam: displayGroupId(fromTeam),
                  toTeam: displayGroupId(toTeam),
                  fromTeamPath: teamRef(fromTeam),
                  toTeamPath: teamRef(toTeam),
                  kind: edge.kind,
                  relation: isAncestorPair(fromTeam, toTeam) ? "nested" : "cross-team",
                  via: [via],
                });
              } else {
                existing.via.push(via);
              }
            }
          }
        }
      }
    }
  }

  const rankByPath = new Map(teams.map((team, i) => [team.path, i]));
  const rankOf = (path: string): number => rankByPath.get(path) ?? teams.length;
  const ordered = [...dependencies.values()].sort(
    (a, b) =>
      rankOf(a.fromTeamPath) - rankOf(b.fromTeamPath) ||
      rankOf(a.toTeamPath) - rankOf(b.toTeamPath) ||
      a.kind.localeCompare(b.kind),
  );

  return {
    teams,
    dependencies: ordered,
    unowned: [...unowned.values()].sort((a, b) => a.path.localeCompare(b.path)),
    overlaps: findStructuralOverlaps(file, ownership),
  };
}

/**
 * Find ownership that crosses containment: a node whose own `owns` names a
 * different team than the nearest enclosing node that also has its own `owns`.
 *
 * Both ends must be **declared**, never inherited. An inherited owner is by
 * definition the enclosing node's team, so admitting it would report every
 * node under an owned service as overlapping with the service that owns it —
 * which is the normal shape of a model, not a signal.
 *
 * The comparison is "some inner team is absent from the outer set" rather than
 * set inequality. A handover mid-flight — `oldPay` and `newPay` both owning the
 * outer node, `oldPay` alone owning something inside — therefore reports
 * **nothing**: `oldPay` is already one of the enclosing owners, so nothing
 * crosses. Set inequality would report it, and would be wrong to: the inner
 * owner has a claim on the boundary it sits in.
 *
 * A bare `owns` broadcasts to every node with that id (spec, § team node), so
 * a same-named node in another system inherits that claim and can surface here
 * as an overlap the author never wrote by hand. That is a faithful consequence
 * of the ownership they declared rather than a fault in this walk — the fix is
 * to qualify the `owns` — but it is surprising enough to be pinned by a test.
 */
function findStructuralOverlaps(
  file: KrsFile,
  ownership: ReadonlyMap<string, string[]>,
): StructuralOverlap[] {
  const overlaps: StructuralOverlap[] = [];

  const walk = (node: KrsNode, prefix: NodeIdPath, enclosing: EnclosingOwner | undefined): void => {
    const path = [...prefix, node.id];
    const declared = ownership.get(nodePathRefId(path));
    let next = enclosing;
    if (declared !== undefined && declared.length > 0) {
      const outer = enclosing?.teams ?? [];
      const crossing = enclosing === undefined ? [] : declared.filter((t) => !outer.includes(t));
      if (crossing.length > 0) {
        overlaps.push({
          path: nodePathRefId(path),
          kind: node.kind,
          teams: crossing.map(displayGroupId),
          teamPaths: crossing.map(teamRef),
          insidePath: nodePathRefId(enclosing!.path),
          insideKind: enclosing!.kind,
          insideTeams: outer.map(displayGroupId),
          insideTeamPaths: outer.map(teamRef),
          // `nested` when every crossing/enclosing pairing sits in one team's
          // subtree. Filtering above is what makes this read cleanly: a team
          // owning on both sides is gone by now, so the only question left is
          // whether the teams that really cross are ancestors of the ones they
          // crossed into.
          relation: crossing.every((inner) => outer.every((o) => isAncestorPair(inner, o)))
            ? "nested"
            : "cross-team",
        });
      }
      next = { path, kind: node.kind, teams: declared };
    }
    for (const child of node.children) walk(child, path, next);
  };

  for (const system of file.systems) walk(system, [], undefined);
  for (const node of topLevelRoots(file)) walk(node, [], undefined);
  // Sorted like `unowned`, so the projections are stable. Walk order follows
  // the merge order of `KrsFile`'s top-level lists, which import order decides
  // — an unsorted list would reshuffle a report on an import reorder that
  // changed nothing about the model.
  return overlaps.sort((a, b) => a.path.localeCompare(b.path));
}

/** The nearest ancestor carrying its own `owns`, as the walk descends. */
interface EnclosingOwner {
  path: NodeIdPath;
  kind: string;
  teams: readonly string[];
}

/** What a projection calls one team. */
export interface TeamDisplayName {
  full: string;
  /** The label or id alone. */
  name: string;
  /** Set when `full` carries the path to tell the team apart. */
  organization?: string;
}

/**
 * What a projection calls each team, by its path: the label, or the id. The path is
 * written too when another team has the same id and name (#4250), or when the name
 * reads like a team written with its path. A model without such teams reads as it
 * did before.
 */
export function teamDisplayNames(report: TeamDependencyReport): Map<string, TeamDisplayName> {
  const nameOf = (team: TeamDependencyTeam): string => team.label ?? team.id;
  const shared = (team: TeamDependencyTeam): string => JSON.stringify([team.id, nameOf(team)]);
  const seen = new Map<string, number>();
  for (const team of report.teams) seen.set(shared(team), (seen.get(shared(team)) ?? 0) + 1);
  const withPath = ({ label, path }: TeamDependencyTeam): string =>
    label === undefined ? path : `${label} (${path})`;
  // Every form a path can appear in, so that no name written alone equals one of them.
  const reserved = new Set(report.teams.flatMap((team) => [team.path, withPath(team)]));
  return new Map(
    report.teams.map((team): [string, TeamDisplayName] => {
      const { path } = team;
      const name = nameOf(team);
      if (seen.get(shared(team)) === 1 && !reserved.has(name)) {
        return [path, { full: name, name }];
      }
      return [path, { full: withPath(team), name, organization: parseNodePathRefId(path)[0] }];
    }),
  );
}
