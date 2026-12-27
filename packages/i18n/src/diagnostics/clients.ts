import type { DiagnosticRenderers, WarningRenderers } from "../translator.js";

/**
 * Messages about a `client`: what it declares, and the services that deliver it.
 */

export type ClientTranslations = {
  "warning.deliversTargetNotClient.message": (params: {
    serviceId: string;
    targetId: string;
  }) => string;
  "warning.clientCapabilityDuplicate.message": (params: {
    clientId: string;
    name: string;
  }) => string;
  "diagnostic.clientResourceInvalidKind.message": (params: {
    kind: string;
    name: string;
  }) => string;
  "warning.clientResourceDuplicateId.message": (params: { clientId: string; id: string }) => string;
};

export const clientsEn: ClientTranslations = {
  "warning.deliversTargetNotClient.message": ({ serviceId, targetId }) =>
    `service "${serviceId}" delivers target "${targetId}" is not a client node`,
  "warning.clientCapabilityDuplicate.message": ({ clientId, name }) =>
    `client "${clientId}" declares capability "${name}" more than once`,
  "diagnostic.clientResourceInvalidKind.message": ({ kind, name }) =>
    `Invalid client resource kind "${kind}" for resource "${name}". Allowed kinds: localStorage, sessionStorage, indexedDB, opfs, file, keychain`,
  "warning.clientResourceDuplicateId.message": ({ clientId, id }) =>
    `client "${clientId}" declares more than one storage resource with id "${id}"; "resource ${clientId}.${id}" resolves to the first`,
};

export const clientsJa: ClientTranslations = {
  "warning.deliversTargetNotClient.message": ({ serviceId, targetId }) =>
    `service "${serviceId}" の delivers 先 "${targetId}" は client ノードではありません`,
  "warning.clientCapabilityDuplicate.message": ({ clientId, name }) =>
    `client "${clientId}" は capability "${name}" を複数回宣言しています`,
  "diagnostic.clientResourceInvalidKind.message": ({ kind, name }) =>
    `client の resource "${name}" の種別 "${kind}" は無効です。利用可能な種別: localStorage, sessionStorage, indexedDB, opfs, file, keychain`,
  "warning.clientResourceDuplicateId.message": ({ clientId, id }) =>
    `client "${clientId}" に id "${id}" の storage resource が複数あります。"resource ${clientId}.${id}" は最初のものに解決します`,
};

export const clientsWarnings = {
  "delivers-target-not-client": (params, t) => ({
    message: t("warning.deliversTargetNotClient.message", {
      serviceId: params.serviceId,
      targetId: params.targetId,
    }),
    details: [],
  }),
  "client-resource-duplicate-id": (params, t) => ({
    message: t("warning.clientResourceDuplicateId.message", {
      clientId: params.clientId,
      id: params.id,
    }),
    details: [],
  }),
  "client-capability-duplicate": (params, t) => ({
    message: t("warning.clientCapabilityDuplicate.message", {
      clientId: params.clientId,
      name: params.name,
    }),
    details: [],
  }),
} satisfies WarningRenderers<ClientTranslations>;

export const clientsDiagnostics = {
  "client-resource-invalid-kind": (params, t) =>
    t("diagnostic.clientResourceInvalidKind.message", params),
} satisfies DiagnosticRenderers<ClientTranslations>;
