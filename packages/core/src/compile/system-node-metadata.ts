import type { KrsNode } from "../types/ast.js";
import { DEPLOY_AFFORDANCE_KIND_SET, OWNABLE_KIND_SET } from "../types/ast.js";
import { displayGroupId, teamPathOf } from "../types/group-key.js";
import { getDraftState } from "../annotations/draft-confidence.js";
import { getMigrationIntent } from "../annotations/migration-intent.js";
import { frameCardsOf, type ViewSlice } from "../view/view-slice.js";
import { cardPathIn, modelPathIn } from "../view/unassigned-system.js";
import { bareIdView, nodePathRefId } from "../parser/node-path.js";
import { summarizeDescription } from "../renderer/description-summary.js";
import * as storageMeta from "./client-storage-metadata.js";
import type { NodeMetadata } from "./compile-types.js";

/** What the detail panel of each card of a logical canvas says, by bare id and by path. */
export interface SystemNodeMetadata {
  byId: Map<string, NodeMetadata>;
  byPath: Map<string, NodeMetadata>;
}

export function buildNodeMetadata(
  viewSlice: ViewSlice,
  serviceIdsWithDeploy?: Set<string>,
  ownerIndex?: Map<string, string>,
  teamLabels?: ReadonlyMap<string, string>,
  nodePathIndex?: Map<string, string[]>,
  nodePathRanking?: ReadonlyMap<string, readonly (readonly string[])[]>,
  clientStorage?: storageMeta.ClientStorageContext,
): SystemNodeMetadata {
  const byPath = new Map<string, NodeMetadata>();

  // ownerIndex is keyed by full path (#2548); each add-site below passes the
  // node's path prefix (canvas scope, owning system, or ghost system).
  function addNode(node: KrsNode, pathPrefix: readonly string[]): void {
    const id = node.id;
    const description = node.properties.description;
    // Resolve owner team from the organization graph (org.team.owns). Every
    // kind a team can `owns` reports it — the panel row went missing on
    // `client` while the org view drew the same ownership (Issue #2157).
    const teamKey = OWNABLE_KIND_SET.has(node.kind)
      ? ownerIndex?.get(nodePathRefId([...pathPrefix, id]))
      : undefined;
    const fullPath = [...pathPrefix, id];
    const meta: NodeMetadata = {
      kind: node.kind,
      label: node.label ?? node.id,
      description,
      descriptionSummary: description ? summarizeDescription(description) : undefined,
      links: node.properties.links,
      ...(teamKey !== undefined
        ? {
            team: displayGroupId(teamKey),
            teamPath: teamPathOf(teamKey),
            teamLabel: teamLabels?.get(teamKey),
          }
        : {}),
      role: node.kind === "user" ? node.properties.role : undefined,
      tags: [...node.tags],
      annotations: [...node.annotations],
      migrationIntent: getMigrationIntent(node.annotationParams),
      draft: getDraftState(node.annotations, node.annotationParams),
      hasChildren: node.children.length > 0,
      ...storageMeta.clientStorageMetadata(node, clientStorage),
      mappedTable: viewSlice.mappedTables?.get(node),
      capabilities:
        node.kind === "client" && node.properties.capabilities.length > 0
          ? [...node.properties.capabilities]
          : undefined,
      hasDeployContainer: DEPLOY_AFFORDANCE_KIND_SET.has(node.kind)
        ? (serviceIdsWithDeploy?.has(id) ?? false)
        : undefined,
      // Keyed by the path this very node sits at, so a click that carries
      // `data-node-path` lands on this node's metadata and drills to it, not to
      // the `nodePathIndex` winner of a shared bare id (#2917).
      viewPath: fullPath,
    };
    byPath.set(nodePathRefId(fullPath), meta);
  }

  for (const node of viewSlice.childNodes) {
    if (viewSlice.splicedCards?.has(node.id)) continue;
    addNode(node, cardPathIn(viewSlice, [node.id]).slice(0, -1));
  }
  // Root view (multi-system): add services from each system so drill-down has viewPath metadata
  for (const [i, sys] of viewSlice.systems.entries()) {
    for (const child of sys.children) {
      addNode(child, modelPathIn(sys, [sys.id, child.id]).slice(0, -1));
    }
    // A domain spliced onto the canvas by in-place expansion (#1921) belongs to
    // its expanded service: key it (and resolve its owner) under that path, the
    // same path the layout stamps on its card (#2917). Its card's id may be a key
    // (#4383); the metadata names the domain.
    const cards = frameCardsOf(viewSlice, i);
    for (const node of cards.childNodes) {
      const spliced = cards.splicedCards.get(node.id);
      if (spliced === undefined) continue;
      addNode({ ...node, id: spliced.domainId }, modelPathIn(sys, [sys.id, spliced.serviceId]));
    }
  }
  // Service view: add the users and the visible services of ghost systems, both
  // ways. The prefix is the resolved path's ancestors, so a deep ghost
  // (`Shop.Checkout.Payment`, #2577) gets the viewPath that actually drills to
  // it rather than one anchored at the system.
  const ghostSystems = [...viewSlice.ghostSystems, ...viewSlice.callerGhostSystems];
  for (const ghost of [
    ...viewSlice.ghostUsers,
    ...ghostSystems.flatMap((gs) => gs.visibleServices),
  ]) {
    addNode(ghost.node, ghost.path.slice(0, -1));
  }

  // The bare-id view is derived, not built beside `byPath`: a shared id gets the
  // ranking's winner (#2934), where it used to get whichever system was added
  // last, mixed with the winner's `viewPath`. Its `viewPath` stays the bare-id
  // drill target `nodePathIndex` names, as it always was, so a model without a
  // shared id reads exactly as before (a kind the index does not cover has no
  // `viewPath`, and a root-view orphan drills to its own top-level path).
  const byId = new Map<string, NodeMetadata>();
  for (const [id, meta] of bareIdView(byPath, nodePathRanking ?? new Map())) {
    byId.set(id, { ...meta, viewPath: nodePathIndex?.get(id) });
  }
  // A user beside the frame goes by its key (#4345), which may be the bare id of
  // another node. The outline still drills by that id.
  for (const { key, path } of viewSlice.ghostUsers) {
    byId.set(key, { ...byPath.get(nodePathRefId(path))!, viewPath: nodePathIndex?.get(key) });
  }
  // The domains of other services and the entities of other domains, for the details
  // of a click (#2935, #4532). By path only, as a bare id never found them.
  for (const { node, path } of [...viewSlice.ghostDomains, ...viewSlice.ghostEntities]) {
    addNode(node, path.slice(0, -1));
  }
  return { byId, byPath };
}
