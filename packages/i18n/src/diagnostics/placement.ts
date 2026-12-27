import type { WarningRenderers } from "../translator.js";

/**
 * Messages about a node that no block of the level above holds, and a `handles`
 * whose domain is not placed where the declaring node reaches it.
 */

export type PlacementTranslations = {
  "warning.unassignedDomain.message": (params: { display: string }) => string;
  "warning.unassignedResource.message": (params: { resourceId: string }) => string;
  "warning.unassignedService.message": (params: { display: string }) => string;
  "warning.unassignedClient.message": (params: { display: string }) => string;
  "warning.unresolvedHandles.message": (params: {
    nodeKind: "client" | "service";
    nodeId: string;
    domainId: string;
  }) => string;
  "warning.unassignedDatabase.message": (params: { display: string }) => string;
  "warning.unassignedQueue.message": (params: { display: string }) => string;
  "warning.unassignedStorage.message": (params: { display: string }) => string;
};

export const placementEn: PlacementTranslations = {
  "warning.unassignedDomain.message": ({ display }) =>
    `Domain "${display}" is not assigned to any service`,
  "warning.unassignedResource.message": ({ resourceId }) =>
    `resource "${resourceId}" is not assigned to any database or entity`,
  "warning.unassignedService.message": ({ display }) =>
    `Service "${display}" is not assigned to any system`,
  "warning.unassignedClient.message": ({ display }) =>
    `Client "${display}" is not assigned to any system`,
  "warning.unresolvedHandles.message": ({ nodeKind, nodeId, domainId }) =>
    `${nodeKind} "${nodeId}" declares handles "${domainId}" but no outgoing edge target exposes that domain`,
  "warning.unassignedDatabase.message": ({ display }) =>
    `Database "${display}" is not assigned to any system`,
  "warning.unassignedQueue.message": ({ display }) =>
    `Queue "${display}" is not assigned to any system`,
  "warning.unassignedStorage.message": ({ display }) =>
    `Storage "${display}" is not assigned to any system`,
};

export const placementJa: PlacementTranslations = {
  "warning.unassignedDomain.message": ({ display }) =>
    `domain "${display}" はどの service にも割り当てられていません`,
  "warning.unassignedResource.message": ({ resourceId }) =>
    `resource "${resourceId}" はどの database にも entity にも解決されていません`,
  "warning.unassignedService.message": ({ display }) =>
    `service "${display}" はどの system にも割り当てられていません`,
  "warning.unassignedClient.message": ({ display }) =>
    `client "${display}" はどの system にも割り当てられていません`,
  "warning.unresolvedHandles.message": ({ nodeKind, nodeId, domainId }) =>
    `${nodeKind} "${nodeId}" の handles "${domainId}" を expose する送信先エッジが見つかりません`,
  "warning.unassignedDatabase.message": ({ display }) =>
    `database "${display}" はどの system にも割り当てられていません`,
  "warning.unassignedQueue.message": ({ display }) =>
    `queue "${display}" はどの system にも割り当てられていません`,
  "warning.unassignedStorage.message": ({ display }) =>
    `storage "${display}" はどの system にも割り当てられていません`,
};

export const placementWarnings = {
  "unassigned-domain": (params, t) => {
    const display = params.label ?? params.domainId;
    return {
      message: t("warning.unassignedDomain.message", { display }),
      details: [],
    };
  },
  "unassigned-resource": (params, t) => ({
    message: t("warning.unassignedResource.message", { resourceId: params.resourceId }),
    details: [],
  }),
  "unassigned-service": (params, t) => {
    const display = params.label ?? params.serviceId;
    return {
      message: t("warning.unassignedService.message", { display }),
      details: [],
    };
  },
  "unassigned-client": (params, t) => {
    const display = params.label ?? params.clientId;
    return {
      message: t("warning.unassignedClient.message", { display }),
      details: [],
    };
  },
  "unresolved-handles": (params, t) => ({
    message: t("warning.unresolvedHandles.message", {
      nodeKind: params.nodeKind,
      nodeId: params.nodeId,
      domainId: params.domainId,
    }),
    details: [],
  }),
  "unassigned-database": (params, t) => {
    const display = params.label ?? params.databaseId;
    return {
      message: t("warning.unassignedDatabase.message", { display }),
      details: [],
    };
  },
  "unassigned-queue": (params, t) => {
    const display = params.label ?? params.queueId;
    return {
      message: t("warning.unassignedQueue.message", { display }),
      details: [],
    };
  },
  "unassigned-storage": (params, t) => {
    const display = params.label ?? params.storageId;
    return {
      message: t("warning.unassignedStorage.message", { display }),
      details: [],
    };
  },
} satisfies WarningRenderers<PlacementTranslations>;
