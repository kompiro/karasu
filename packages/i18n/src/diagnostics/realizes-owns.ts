import type { DiagnosticRenderers, WarningRenderers } from "../translator.js";

/**
 * Messages about the links from a deploy unit (`realizes`) and a team (`owns`) to
 * the logical model.
 */

export type RealizesOwnsTranslations = {
  "warning.missingRuntime.message": (params: { nodeId: string }) => string;
  "warning.missingRealizes.message": (params: { nodeId: string }) => string;
  "warning.unresolvedRealizes.message": (params: {
    deployNodeId: string;
    target: string;
  }) => string;
  "warning.invalidOwns.message": (params: {
    teamId: string;
    ownedId: string;
    ownedKind: string;
  }) => string;
  "diagnostic.teamPropertyRemoved.message": string;
  "diagnostic.duplicateOwnerAssignment.message": (params: {
    nodeId: string;
    existingTeam: string;
  }) => string;
  "diagnostic.duplicateTeamId.message": (params: { teamId: string }) => string;
  "diagnostic.ownsTargetNotFound.message": (params: { ownedId: string }) => string;
  "diagnostic.ownsTargetAmbiguous.message": (params: {
    path: string;
    candidates: Array<{ kind: string; path: string }>;
  }) => string;
  "diagnostic.realizesTargetAmbiguous.message": (params: {
    path: string;
    candidates: Array<{ kind: string; path: string }>;
  }) => string;
};

export const realizesOwnsEn: RealizesOwnsTranslations = {
  "warning.missingRuntime.message": ({ nodeId }) =>
    `Deploy node "${nodeId}" has no runtime specified`,
  "warning.missingRealizes.message": ({ nodeId }) =>
    `Deploy node "${nodeId}" has no realizes specified`,
  "warning.unresolvedRealizes.message": ({ deployNodeId, target }) =>
    `Deploy node "${deployNodeId}" realizes "${target}" but no service or domain with that id exists`,
  "warning.invalidOwns.message": ({ teamId, ownedId, ownedKind }) =>
    `Team "${teamId}" owns "${ownedId}", but kind "${ownedKind}" cannot be owned. A team owns a service, a domain, a client or an infra block`,
  "diagnostic.teamPropertyRemoved.message": `"team" property has been removed; declare ownership with an organization block and "owns"`,
  "diagnostic.duplicateOwnerAssignment.message": ({ nodeId, existingTeam }) =>
    `"${nodeId}" is owned by more than one team; "${existingTeam}" is kept as its primary owner`,
  "diagnostic.duplicateTeamId.message": ({ teamId }) => `Duplicate team id "${teamId}"`,
  "diagnostic.ownsTargetNotFound.message": ({ ownedId }) =>
    `"${ownedId}" referenced in "owns" was not found in the system hierarchy`,
  "diagnostic.ownsTargetAmbiguous.message": ({ path, candidates }) =>
    `"${path}" referenced in "owns" matches multiple nodes of different kind or depth: ${candidates
      .map((c) => `${c.path} (${c.kind})`)
      .join(", ")}. Qualify with a longer path to name one`,
  "diagnostic.realizesTargetAmbiguous.message": ({ path, candidates }) =>
    `"${path}" referenced in "realizes" matches multiple nodes of different kind or depth: ${candidates
      .map((c) => `${c.path} (${c.kind})`)
      .join(", ")}. Qualify with a longer path to name one`,
};

export const realizesOwnsJa: RealizesOwnsTranslations = {
  "warning.missingRuntime.message": ({ nodeId }) =>
    `デプロイノード "${nodeId}" に runtime が指定されていません`,
  "warning.missingRealizes.message": ({ nodeId }) =>
    `デプロイノード "${nodeId}" に realizes が指定されていません`,
  "warning.unresolvedRealizes.message": ({ deployNodeId, target }) =>
    `デプロイノード "${deployNodeId}" の realizes "${target}" を解決できる service / domain が見つかりません`,
  "warning.invalidOwns.message": ({ teamId, ownedId, ownedKind }) =>
    `team "${teamId}" が "${ownedId}" を owns していますが、kind "${ownedKind}" は所有の対象になりません。team が owns できるのは service / domain / client と infra ブロックです`,
  "diagnostic.teamPropertyRemoved.message": `"team" プロパティは削除されました。organization ブロックと "owns" で所有を宣言してください`,
  "diagnostic.duplicateOwnerAssignment.message": ({ nodeId, existingTeam }) =>
    `"${nodeId}" は複数の team が owns しています。主オーナーとして "${existingTeam}" を採用します`,
  "diagnostic.duplicateTeamId.message": ({ teamId }) => `team id "${teamId}" が重複しています`,
  "diagnostic.ownsTargetNotFound.message": ({ ownedId }) =>
    `"owns" で参照されている "${ownedId}" が system 階層内に見つかりません`,
  "diagnostic.ownsTargetAmbiguous.message": ({ path, candidates }) =>
    `"owns" で参照されている "${path}" は kind または深さの異なる複数のノードに一致します: ${candidates
      .map((c) => `${c.path} (${c.kind})`)
      .join(", ")}。より長い path で修飾して 1 つに絞ってください`,
  "diagnostic.realizesTargetAmbiguous.message": ({ path, candidates }) =>
    `"realizes" で参照されている "${path}" は kind または深さの異なる複数のノードに一致します: ${candidates
      .map((c) => `${c.path} (${c.kind})`)
      .join(", ")}。より長い path で修飾して 1 つに絞ってください`,
};

export const realizesOwnsWarnings = {
  "missing-runtime": (params, t) => ({
    message: t("warning.missingRuntime.message", { nodeId: params.nodeId }),
    details: [],
  }),
  "missing-realizes": (params, t) => ({
    message: t("warning.missingRealizes.message", { nodeId: params.nodeId }),
    details: [],
  }),
  "unresolved-realizes": (params, t) => ({
    message: t("warning.unresolvedRealizes.message", {
      deployNodeId: params.deployNodeId,
      target: params.target,
    }),
    details: [],
  }),
  "invalid-owns": (params, t) => ({
    message: t("warning.invalidOwns.message", {
      teamId: params.teamId,
      ownedId: params.ownedId,
      ownedKind: params.ownedKind,
    }),
    details: [],
  }),
} satisfies WarningRenderers<RealizesOwnsTranslations>;

export const realizesOwnsDiagnostics = {
  "team-property-removed": (params, t) => t("diagnostic.teamPropertyRemoved.message"),
  "duplicate-owner-assignment": (params, t) =>
    t("diagnostic.duplicateOwnerAssignment.message", params),
  "duplicate-team-id": (params, t) => t("diagnostic.duplicateTeamId.message", params),
  "owns-target-not-found": (params, t) => t("diagnostic.ownsTargetNotFound.message", params),
  "owns-target-ambiguous": (params, t) => t("diagnostic.ownsTargetAmbiguous.message", params),
  "realizes-target-ambiguous": (params, t) =>
    t("diagnostic.realizesTargetAmbiguous.message", params),
} satisfies DiagnosticRenderers<RealizesOwnsTranslations>;
