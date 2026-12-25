// Checks about the links from a deploy unit (`realizes`) and a team (`owns`) to
// the logical model.

import type { LogicalNodeKind, KrsFile, NodeIdPath, TeamNode } from "../types/ast.js";
import { OWNS_TARGET_KIND_SET, REALIZES_TARGET_KIND_SET } from "../types/ast.js";
import { collectDeclaredNodePaths, resolveDeclaredRef } from "../parser/reference-validation.js";
import { nodePathKey } from "../parser/node-path.js";
import type { Warning } from "../types/warnings.js";
import { targetsMayBeImported } from "./import-coupled.js";

/** Links from the deploy and organization sides. */
export function realizesOwnsWarnings(file: KrsFile): Warning[] {
  return [
    ...detectMissingProperties(file),
    ...detectUnresolvedRealizes(file),
    ...detectInvalidOwns(file),
  ];
}

function detectMissingProperties(file: KrsFile): Warning[] {
  const warnings: Warning[] = [];

  for (const deploy of file.deploys) {
    for (const node of deploy.nodes) {
      // `store` is a managed data store with no runtime form (its concrete
      // tech is the free-text `type`), so it is exempt from the runtime nudge.
      if (node.kind !== "store" && !node.properties.runtime) {
        warnings.push({
          kind: "missing-runtime",
          params: { nodeId: node.id },
          loc: node.loc,
        });
      }
      if (!node.properties.realizes?.length) {
        warnings.push({
          kind: "missing-realizes",
          params: { nodeId: node.id },
          loc: node.loc,
        });
      }
    }
  }

  return warnings;
}

/**
 * Validate that every `realizes <target>` on a deploy node points to a
 * known logical-side service or domain id.
 *
 * Closes the validation gap reported in Issue #907: previously the parser
 * accepted any identifier after `realizes` and silently disconnected the
 * physical node from the logical layer when the target was a typo. Mirrors
 * the pattern used by `detectInvalidOwns`.
 *
 * Notes:
 * - Skips deploy nodes with empty `realizes` — those are already covered
 *   by `missing-realizes`.
 * - Cross-file imports work transparently because `compileProject` merges
 *   imported files into a single `KrsFile` before analysis runs.
 * - The valid-id set covers `service` and `domain` ids reachable through
 *   `file.systems` plus the top-level `file.services` / `file.domains`
 *   buckets, matching how `realizes` is consumed by `extractDeployView`.
 */
function detectUnresolvedRealizes(file: KrsFile): Warning[] {
  if (targetsMayBeImported(file)) return [];
  const warnings: Warning[] = [];

  // A target is a node reference path (#2088), resolved by the suffix rule
  // over every declared node of a realizable kind: services / domains /
  // clients and infra blocks (database / queue / storage) at any depth. A
  // deploy unit may realize a shared store to record its physical form (e.g.
  // a `store` unit realizing a `database`); see ADR-1632. A client is also a
  // deployable logical node (a `war` / `assets` bundle realizes a `client`
  // SPA), so it is a valid target too; see ADR-1720. Leaf sub-resources
  // (table / queue-item / bucket) are NOT valid targets, and a ref whose
  // every match is such a kind keeps drawing this warning, exactly as the
  // old flat id set did.
  const declared = collectDeclaredNodePaths(file);
  // The shared enumeration, not a second copy of it: the ambiguity check in
  // parser/reference-validation.ts is the other reader (TPL-1720).
  const realizable = (ref: NodeIdPath): boolean =>
    resolveDeclaredRef(declared, ref).some((m) => REALIZES_TARGET_KIND_SET.has(m.kind));

  for (const deploy of file.deploys) {
    for (const node of deploy.nodes) {
      const realizes = node.properties.realizes;
      if (!realizes || realizes.length === 0) continue;
      for (const target of realizes) {
        if (!realizable(target.path)) {
          warnings.push({
            kind: "unresolved-realizes",
            params: {
              deployNodeId: node.id,
              deployBlockId: deploy.id,
              target: nodePathKey(target.path),
            },
            // The identifier's own range, not the node's: a unit realizing
            // several targets — whether written as repeated lines or one comma
            // list (#2167) — must point at the target that failed to resolve.
            loc: target.loc,
          });
        }
      }
    }
  }

  return warnings;
}

function detectInvalidOwns(file: KrsFile): Warning[] {
  const warnings: Warning[] = [];

  // Resolution goes through the shared declared-node multimap and suffix rule
  // (#2088), so this check and the existence check cannot drift apart on what
  // an `owns` ref names. `invalid-owns` reports a *kind*, so it may only speak
  // about a ref that resolves to at least one node: "declared nowhere" is
  // `owns-target-not-found`'s verdict, and reporting both for a plain typo
  // contradicted this diagnostic's own definition (#2410). Systems are in the
  // pool so `owns <systemId>` reads as the kind refusal it is (#2442).
  //
  // The fire condition is "no resolved target is ownable" (OWNS_TARGET_KIND_SET,
  // the one enumeration — TPL-1720): when one of the resolved nodes IS ownable,
  // nothing fires at all. The silence is the intent: some node this ref names
  // can be owned, so there is no refusal to report. Only a ref whose every
  // target is unownable reaches the message, and the first target's kind
  // labels it — with several unownable kinds either label makes the same point.
  const declared = collectDeclaredNodePaths(file);

  function checkTeams(teams: TeamNode[]): void {
    for (const team of teams) {
      for (const ref of team.properties.owns) {
        const matches = resolveDeclaredRef(declared, ref);
        if (matches.length === 0) continue;
        if (matches.some((m) => m.kind !== "system" && OWNS_TARGET_KIND_SET.has(m.kind))) {
          continue;
        }
        warnings.push({
          kind: "invalid-owns",
          params: {
            teamId: team.id,
            ownedId: nodePathKey(ref),
            ownedKind: matches[0].kind as LogicalNodeKind,
          },
          loc: team.loc,
        });
      }
      checkTeams(team.children.filter((c): c is TeamNode => c.kind === "team"));
    }
  }

  for (const org of file.organizations) {
    checkTeams(org.teams);
  }

  return warnings;
}
