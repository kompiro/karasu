import type { WarningRenderers } from "../translator.js";

/**
 * Messages about a domain or a store that more than one owner shares. These state
 * a fact about the model, not a defect (ADR-1386).
 */

export type SharingTranslations = {
  "warning.domainDispersal.message": (params: { domainId: string }) => string;
  "warning.domainDispersal.checkCohesion": string;
  "warning.sharedInfraFanIn.message": (params: {
    infraKind: string;
    infraId: string;
    count: number;
  }) => string;
  "warning.sharedInfraFanIn.checkDatabasePerService": string;
  "warning.crossDomainStoreAccess.message": (params: {
    accessingDomain: string;
    infraKind: string;
    infraId: string;
    tableId: string;
    mode: string;
    ownerCount: number;
  }) => string;
  "warning.crossDomainStoreAccess.checkBoundary": string;
};

export const sharingEn: SharingTranslations = {
  "warning.domainDispersal.message": ({ domainId }) =>
    `Domain "${domainId}" appears under multiple services`,
  "warning.domainDispersal.checkCohesion":
    "DDD sometimes calls cross-service domain reuse a cohesion smell",
  "warning.sharedInfraFanIn.message": ({ infraKind, infraId, count }) =>
    `${infraKind} "${infraId}" is shared by ${count} services`,
  "warning.sharedInfraFanIn.checkDatabasePerService":
    "Microservices Database-per-Service sometimes calls a shared store a smell",
  "warning.crossDomainStoreAccess.message": ({
    accessingDomain,
    infraKind,
    infraId,
    tableId,
    mode,
    ownerCount,
  }) => {
    const verb = mode === "write" ? "writes" : mode === "readwrite" ? "reads/writes" : "reads";
    const owner = ownerCount > 1 ? `${ownerCount} other domains` : "another domain";
    return `Domain "${accessingDomain}" ${verb} ${infraKind} leaf "${infraId}.${tableId}" owned by ${owner}`;
  },
  "warning.crossDomainStoreAccess.checkBoundary":
    "Reaching into another domain's store is sometimes called a boundary smell (legitimate under a shared kernel or during migration)",
};

export const sharingJa: SharingTranslations = {
  "warning.domainDispersal.message": ({ domainId }) =>
    `domain "${domainId}" は複数の service の配下に登場します`,
  "warning.domainDispersal.checkCohesion":
    "DDD では同じドメインが複数 service にまたがる状態を凝集性のシグナルとみなすことがあります",
  "warning.sharedInfraFanIn.message": ({ infraKind, infraId, count }) =>
    `${infraKind} "${infraId}" は ${count} 個の service から参照されています`,
  "warning.sharedInfraFanIn.checkDatabasePerService":
    "マイクロサービスの Database-per-Service は共有された store を smell とみなすことがあります",
  "warning.crossDomainStoreAccess.message": ({
    accessingDomain,
    infraKind,
    infraId,
    tableId,
    mode,
    ownerCount,
  }) => {
    const verb = mode === "write" ? "書き込み" : mode === "readwrite" ? "読み書き" : "読み取り";
    const owner = ownerCount > 1 ? `他の ${ownerCount} ドメイン` : "別ドメイン";
    return `domain "${accessingDomain}" が${owner}所有の ${infraKind} leaf "${infraId}.${tableId}" を${verb}しています`;
  },
  "warning.crossDomainStoreAccess.checkBoundary":
    "他ドメインの store に踏み込むことを境界の smell とみなす流派があります（shared kernel や移行期には正当なこともあります）",
};

export const sharingWarnings = {
  "domain-dispersal": (params, t) => ({
    message: t("warning.domainDispersal.message", { domainId: params.domainId }),
    details: [...params.services, t("warning.domainDispersal.checkCohesion")],
  }),
  "shared-infra-fan-in": (params, t) => ({
    message: t("warning.sharedInfraFanIn.message", {
      infraKind: params.infraKind,
      infraId: params.infraId,
      count: params.services.length,
    }),
    details: [...params.services, t("warning.sharedInfraFanIn.checkDatabasePerService")],
  }),
  "cross-domain-store-access": (params, t) => ({
    message: t("warning.crossDomainStoreAccess.message", {
      accessingDomain: params.accessingDomain,
      infraKind: params.infraKind,
      infraId: params.infraId,
      tableId: params.tableId,
      mode: params.mode,
      ownerCount: params.owningDomains.length,
    }),
    details: [...params.owningDomains, t("warning.crossDomainStoreAccess.checkBoundary")],
  }),
} satisfies WarningRenderers<SharingTranslations>;
