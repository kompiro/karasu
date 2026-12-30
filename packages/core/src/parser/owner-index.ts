import type { Diagnostic, KrsFile } from "../types/ast.js";
import { displayGroupId, forEachTeam, teamKey } from "../types/group-key.js";
import {
  collectDeclaredNodePaths,
  resolveDeclaredRef,
  unresolvedRefKeys,
} from "./declared-node-paths.js";
import { nodePathKey } from "./node-path.js";
import { migrationPriority, type MembershipResult } from "./reference-validation.js";

/** Set both ownership indexes of `file` from its declarations; the bare one is derived. */
export function indexOwners(file: KrsFile): Diagnostic[] {
  const { membership, diagnostics } = buildOwnerIndex(file);
  file.ownerTeamKeys = membership;
  file.ownerIndex = new Map([...membership].map(([node, key]) => [node, displayGroupId(key)]));
  return diagnostics;
}

/**
 * Build the 1:1 ownership index (node → team), keyed by each owned node's **full path**
 * (`nodePathRefId`) since #2548 — a path-accepting reference needs a
 * path-keyed index (TPL-1352). The encoding must be injective too (#2819): a
 * dotted join gave `Shop.Api` (a service in `Shop`) and `"Shop.Api"` (a
 * top-level service) one key, so one team's claim overwrote the other's and
 * `duplicate-owner-assignment` reported a co-ownership nobody declared.
 *
 * Every `owns` ref is expanded through the suffix rule at build time: a bare
 * id claims every node with that id
 * (broadcast, structurally identical to the old bare-id keying), a longer
 * path narrows to exactly the nodes it suffixes. Refs that resolve to
 * nothing add no entry — `owns-target-not-found` is the surface for those.
 *
 * Co-ownership is a structural fact, not an integrity error: an
 * inverse-Conway handoff legitimately has two teams own a node
 * mid-migration. Surface it in the fact-vs-style register (info), like
 * domain-dispersal (ADR-1566). ownerIndex is 1:1, so a single primary owner
 * must be chosen per node: the @migration_target team wins, mirroring
 * buildNodePathIndex's candidate rule; ties keep the first declaration
 * (#1583). The info fires once per conflicting *ref* (not per expanded
 * node) and names the resolved primary after any swap; a team re-claiming a
 * node it already owns (bare + qualified forms of the same node) is
 * idempotent and silent.
 *
 * The value is the owning team's {@link teamKey}, not its id: teams of one id in
 * two organizations are two teams, so each gets its own frame and two of them
 * claiming one node is co-ownership like any other (#4237).
 */
function buildOwnerIndex(file: KrsFile): MembershipResult<Map<string, string>> {
  const diagnostics: Diagnostic[] = [];
  const index = new Map<string, string>();
  // Priority of the team currently stored as the primary owner of each node,
  // so a later @migration_target team can take over the 1:1 ownerIndex slot.
  const priority = new Map<string, number>();
  const declared = collectDeclaredNodePaths(file);

  forEachTeam(file.organizations, (team, path) => {
    const owner = teamKey(path);
    const teamPriority = migrationPriority(team.annotations);
    for (const ref of team.properties.owns) {
      const matches = resolveDeclaredRef(declared, ref);
      // An unresolved ref still records its claim (`unresolvedRefKeys`), keyed
      // by the ref as written: an org-only file (or a pre-merge parse) has no tree to
      // resolve against, and a declared fact must not vanish from the
      // derived index (TPL-2161) — co-ownership and migration-priority
      // resolution stay observable there. `owns-target-not-found` is the
      // surface that reports it in files that can decide existence.
      const keys = matches.length > 0 ? matches.map((m) => m.key) : unresolvedRefKeys(ref);
      let existingTeam: string | undefined;
      for (const key of keys) {
        const current = index.get(key);
        if (current === undefined) {
          index.set(key, owner);
          priority.set(key, teamPriority);
          continue;
        }
        if (current === owner) continue;
        if (teamPriority > priority.get(key)!) {
          index.set(key, owner);
          priority.set(key, teamPriority);
        }
        existingTeam ??= index.get(key)!;
      }
      if (existingTeam !== undefined) {
        diagnostics.push({
          severity: "info",
          code: "duplicate-owner-assignment",
          params: { nodeId: nodePathKey(ref), existingTeam: displayGroupId(existingTeam) },
          loc: team.loc,
        });
      }
    }
  });
  return { membership: index, diagnostics };
}
