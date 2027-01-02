import type { InfraLeafKind } from "@karasu-tools/core";
import type { DiagnosticRenderers } from "../translator.js";

/**
 * Messages about a `resource`: the infra leaf or client storage (#3794) it names,
 * the operations written on it, and how the detail panel shows a client's
 * storages.
 */

export type ResourceTranslations = {
  "diagnostic.infraPathTooLong.message": (params: { property: string }) => string;
  "diagnostic.unknownResourceOperation.message": (params: {
    operation: string;
    resourceId: string;
  }) => string;
  "diagnostic.duplicateResourceOperation.message": (params: {
    operation: string;
    resourceId: string;
  }) => string;
  "diagnostic.invalidCrudDecoration.message": (params: {
    operation: string;
    value: string;
    resourceId: string;
  }) => string;
  "diagnostic.emptyCrudDecoration.message": (params: {
    operation: string;
    resourceId: string;
  }) => string;
  "diagnostic.duplicateCrudDecorationTarget.message": (params: {
    operation: string;
    value: string;
    resourceId: string;
  }) => string;
  "diagnostic.unresolvedTableRef.message": (params: {
    entityId: string;
    infraId: string;
    subId: string;
    missing: "block" | "leaf";
  }) => string;
  "diagnostic.unresolvedResourceRef.message": (params: {
    infraId: string;
    subId: string;
    missing: "block" | "leaf";
    parentKind?: "infra" | "client";
  }) => string;
  "diagnostic.resourceTargetAmbiguous.infraAndClient": (params: {
    ref: string;
    parent: string;
  }) => string;
  "diagnostic.resourceTargetAmbiguous.multipleClients": (params: {
    ref: string;
    parent: string;
    child: string;
  }) => string;
  "nodeDetail.resources.usedBy": (params: { usecases: string }) => string;
  "nodeDetail.clientStorage.title": string;
  "nodeDetail.clientStorage.value": (params: {
    clientId: string;
    storageKind: string;
    name: string;
  }) => string;
  /** `kind`: absent when no leaf is found. */
  "nodeDetail.mappedTable.title": (params: { kind: InfraLeafKind | undefined }) => string;
  "nodeDetail.mappedTable.missing": string;
};

const mappedLeafEn: Record<InfraLeafKind, string> = {
  table: "Table",
  "queue-item": "Queue item",
  bucket: "Bucket",
};
const mappedLeafJa: Record<InfraLeafKind, string> = {
  table: "テーブル",
  "queue-item": "キューの項目",
  bucket: "バケット",
};

export const resourcesEn: ResourceTranslations = {
  "diagnostic.infraPathTooLong.message": ({ property }) =>
    `A "${property}" path names an infra block and one of its leaves (<Infra>.<Leaf>), so it has two segments`,
  "diagnostic.unknownResourceOperation.message": ({ operation, resourceId }) =>
    `Unknown resource operation "${operation}" on "${resourceId}". Recognized verbs: create, read, update, delete`,
  "diagnostic.duplicateResourceOperation.message": ({ operation, resourceId }) =>
    `Duplicate resource operation "${operation}" on "${resourceId}"`,
  "diagnostic.invalidCrudDecoration.message": ({ operation, value, resourceId }) =>
    `Invalid CRUD decoration "${value}" on operation "${operation}" of resource "${resourceId}". Right-hand side must be one of: create, read, update, delete`,
  "diagnostic.emptyCrudDecoration.message": ({ operation, resourceId }) =>
    `Empty CRUD decoration on operation "${operation}" of resource "${resourceId}". Use "${operation}:create,read,update,delete" or drop the colon`,
  "diagnostic.duplicateCrudDecorationTarget.message": ({ operation, value, resourceId }) =>
    `Duplicate CRUD verb "${value}" in decoration of "${operation}" on resource "${resourceId}"`,
  "diagnostic.unresolvedTableRef.message": ({ entityId, infraId, subId, missing }) =>
    missing === "block"
      ? `Entity "${entityId}" maps to "${infraId}.${subId}", but no database / queue / storage block declares "${infraId}"`
      : `Entity "${entityId}" maps to "${infraId}.${subId}", but "${infraId}" does not declare "${subId}"`,
  "diagnostic.unresolvedResourceRef.message": ({ infraId, subId, missing, parentKind }) =>
    missing === "block"
      ? `"resource ${infraId}.${subId}" references "${infraId}", which no database / queue / storage block or client declares`
      : parentKind === "client"
        ? `"resource ${infraId}.${subId}" references "${subId}", but client "${infraId}" declares no storage resource with that id`
        : `"resource ${infraId}.${subId}" references "${subId}", which "${infraId}" does not declare`,
  "diagnostic.resourceTargetAmbiguous.infraAndClient": ({ ref, parent }) =>
    `"resource ${ref}": "${parent}" is both an infra block and a client. Only the infra block's leaves can be referenced, not the client's storage resources; rename one of them`,
  "diagnostic.resourceTargetAmbiguous.multipleClients": ({ ref, parent, child }) =>
    `"resource ${ref}": more than one client "${parent}" declares a storage resource "${child}", so the reference does not resolve; give one of them another id`,
  "nodeDetail.resources.usedBy": ({ usecases }) => `used by ${usecases}`,
  "nodeDetail.clientStorage.title": "📦 Client storage",
  "nodeDetail.clientStorage.value": ({ clientId, storageKind, name }) =>
    `${storageKind} "${name}" of client ${clientId}`,
  "nodeDetail.mappedTable.title": ({ kind = "table" }) => `🗄 ${mappedLeafEn[kind]}`,
  "nodeDetail.mappedTable.missing": "not found in the model",
};

export const resourcesJa: ResourceTranslations = {
  "diagnostic.infraPathTooLong.message": ({ property }) =>
    `"${property}" のパスは infra block とその leaf の 2 段（<Infra>.<Leaf>）で書きます`,
  "diagnostic.unknownResourceOperation.message": ({ operation, resourceId }) =>
    `resource "${resourceId}" に未知の operation "${operation}" が指定されました。認識される verb: create, read, update, delete`,
  "diagnostic.duplicateResourceOperation.message": ({ operation, resourceId }) =>
    `resource "${resourceId}" の operation "${operation}" が重複しています`,
  "diagnostic.invalidCrudDecoration.message": ({ operation, value, resourceId }) =>
    `resource "${resourceId}" の operation "${operation}" の CRUD 装飾 "${value}" が無効です。右辺は create / read / update / delete のいずれかである必要があります`,
  "diagnostic.emptyCrudDecoration.message": ({ operation, resourceId }) =>
    `resource "${resourceId}" の operation "${operation}" の CRUD 装飾が空です。"${operation}:create,read,update,delete" 形式で指定するか、コロンを削除してください`,
  "diagnostic.duplicateCrudDecorationTarget.message": ({ operation, value, resourceId }) =>
    `resource "${resourceId}" の operation "${operation}" の装飾内に CRUD verb "${value}" が重複しています`,
  "diagnostic.unresolvedTableRef.message": ({ entityId, infraId, subId, missing }) =>
    missing === "block"
      ? `entity "${entityId}" は "${infraId}.${subId}" に対応付けられていますが、"${infraId}" を宣言する database / queue / storage ブロックがありません`
      : `entity "${entityId}" は "${infraId}.${subId}" に対応付けられていますが、"${infraId}" に "${subId}" は宣言されていません`,
  "diagnostic.unresolvedResourceRef.message": ({ infraId, subId, missing, parentKind }) =>
    missing === "block"
      ? `"resource ${infraId}.${subId}" が参照する "${infraId}" を宣言する database / queue / storage ブロックも client もありません`
      : parentKind === "client"
        ? `"resource ${infraId}.${subId}" が参照する "${subId}" を id に持つ storage resource は client "${infraId}" にありません`
        : `"resource ${infraId}.${subId}" が参照する "${subId}" は "${infraId}" に宣言されていません`,
  "diagnostic.resourceTargetAmbiguous.infraAndClient": ({ ref, parent }) =>
    `"resource ${ref}": "${parent}" は infra ブロックと client の両方の id です。参照できるのは infra ブロックの leaf だけで、client の storage resource は参照できません。どちらかの id を変えてください`,
  "diagnostic.resourceTargetAmbiguous.multipleClients": ({ ref, parent, child }) =>
    `"resource ${ref}": storage resource "${child}" を宣言する client "${parent}" が複数あるため、参照は解決しません。どちらかの id を変えてください`,
  "nodeDetail.resources.usedBy": ({ usecases }) => `参照する usecase: ${usecases}`,
  "nodeDetail.clientStorage.title": "📦 client の storage",
  "nodeDetail.clientStorage.value": ({ clientId, storageKind, name }) =>
    `client ${clientId} の ${storageKind} "${name}"`,
  "nodeDetail.mappedTable.title": ({ kind = "table" }) => `🗄 対応する${mappedLeafJa[kind]}`,
  "nodeDetail.mappedTable.missing": "モデルに見つからない",
};

export const resourcesDiagnostics = {
  "infra-path-too-long": (params, t) => t("diagnostic.infraPathTooLong.message", params),
  "unknown-resource-operation": (params, t) =>
    t("diagnostic.unknownResourceOperation.message", params),
  "duplicate-resource-operation": (params, t) =>
    t("diagnostic.duplicateResourceOperation.message", params),
  "invalid-crud-decoration": (params, t) => t("diagnostic.invalidCrudDecoration.message", params),
  "empty-crud-decoration": (params, t) => t("diagnostic.emptyCrudDecoration.message", params),
  "duplicate-crud-decoration-target": (params, t) =>
    t("diagnostic.duplicateCrudDecorationTarget.message", params),
  "unresolved-resource-ref": (params, t) => t("diagnostic.unresolvedResourceRef.message", params),
  "resource-target-ambiguous": (params, t) => {
    const { ref, reason, parent, child } = params;
    return reason === "infra-and-client"
      ? t("diagnostic.resourceTargetAmbiguous.infraAndClient", { ref, parent })
      : t("diagnostic.resourceTargetAmbiguous.multipleClients", { ref, parent, child });
  },
  "unresolved-table-ref": (params, t) => t("diagnostic.unresolvedTableRef.message", params),
} satisfies DiagnosticRenderers<ResourceTranslations>;
