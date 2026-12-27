import type { DiagnosticRenderers, WarningRenderers } from "../translator.js";

/**
 * Messages about ids that more than one node uses, and the links they break.
 */

export type IdentityTranslations = {
  "warning.entityAnchorCollision.message": (params: { id: string }) => string;
  "diagnostic.drillAnchorShared.message": (params: {
    nodeId: string;
    anchor: string;
    ownerId?: string;
  }) => string;
  "diagnostic.nodeIdMultipleLocations.message": (params: { nodeId: string }) => string;
  "diagnostic.duplicateNodeIdParent.message": (params: { nodeId: string }) => string;
};

export const identityEn: IdentityTranslations = {
  "warning.entityAnchorCollision.message": ({ id }) =>
    `Entity anchor id "${id}" is claimed by more than one domain or entity; #krs-entity-${id} deep-links are ambiguous`,
  "diagnostic.drillAnchorShared.message": ({ nodeId, anchor, ownerId }) =>
    `The exported diagram has no level for "${nodeId}" at #${anchor}: the anchor ${
      ownerId === undefined ? "opens the top level of the view" : `already opens "${ownerId}"`
    }`,
  "diagnostic.nodeIdMultipleLocations.message": ({ nodeId }) =>
    `Node id "${nodeId}" appears in multiple locations; navigation resolves to the @migration_target declaration if any, else the first one`,
  "diagnostic.duplicateNodeIdParent.message": ({ nodeId }) =>
    `Duplicate node id "${nodeId}" under the same parent`,
};

export const identityJa: IdentityTranslations = {
  "warning.entityAnchorCollision.message": ({ id }) =>
    `entity anchor id "${id}" が複数の domain / entity に使われています。#krs-entity-${id} の deep-link が曖昧になります`,
  "diagnostic.drillAnchorShared.message": ({ nodeId, anchor, ownerId }) =>
    `書き出した図には #${anchor} の "${nodeId}" の階層がありません。このアンカーは${
      ownerId === undefined ? " view の最上位を開きます" : `すでに "${ownerId}" を開きます`
    }`,
  "diagnostic.nodeIdMultipleLocations.message": ({ nodeId }) =>
    `ノード id "${nodeId}" が複数箇所に出現しています。ナビゲーションは @migration_target の宣言、なければ最初の宣言に解決されます`,
  "diagnostic.duplicateNodeIdParent.message": ({ nodeId }) =>
    `同じ親の下でノード id "${nodeId}" が重複しています`,
};

export const identityWarnings = {
  "entity-anchor-collision": (params, t) => ({
    message: t("warning.entityAnchorCollision.message", { id: params.id }),
    details: [],
  }),
} satisfies WarningRenderers<IdentityTranslations>;

export const identityDiagnostics = {
  "drill-anchor-shared": (params, t) => t("diagnostic.drillAnchorShared.message", params),
  "node-id-multiple-locations": (params, t) =>
    t("diagnostic.nodeIdMultipleLocations.message", params),
  "duplicate-node-id-parent": (params, t) => t("diagnostic.duplicateNodeIdParent.message", params),
} satisfies DiagnosticRenderers<IdentityTranslations>;
