import type { DiagnosticRenderers } from "../translator.js";

/**
 * Messages about loading and merging files: an import that finds nothing, and
 * declarations that clash once the files are joined.
 */

export type ImportTranslations = {
  "diagnostic.importTargetAmbiguous.message": (params: {
    path: string;
    candidates: Array<{ kind: string; path: string }>;
  }) => string;
  "diagnostic.circularImport.message": (params: { filePath: string }) => string;
  "diagnostic.fileNotFound.message": (params: { filePath: string }) => string;
  "diagnostic.directoryNotFound.message": (params: { dirPath: string }) => string;
  "diagnostic.serviceOutsideSystem.message": (params: { serviceId: string }) => string;
  "diagnostic.duplicateNodeInSystem.message": (params: {
    nodeId: string;
    systemId: string;
  }) => string;
  "diagnostic.duplicateNodeInDeploy.message": (params: {
    nodeId: string;
    deployId: string;
  }) => string;
  "diagnostic.duplicateTeamInOrganization.message": (params: {
    teamId: string;
    orgId: string;
  }) => string;
  "diagnostic.systemPropertyConflict.message": (params: {
    blockId: string;
    blockKind: "system" | "deploy" | "organization";
    property: "label" | "description";
    chosen: string;
    ignored: string;
  }) => string;
  "diagnostic.infraRedeclaredAcrossFiles.message": (params: {
    blockId: string;
    blockKind: "database" | "queue" | "storage";
  }) => string;
  "diagnostic.infraLeafRedeclaredSilently.message": (params: {
    leafId: string;
    leafKind: "table" | "queue-item" | "bucket";
    infraId: string;
    infraKind: "database" | "queue" | "storage";
  }) => string;
  "diagnostic.importIdNotFound.message": (params: { id: string; path: string }) => string;
  "diagnostic.importTargetNotPlaced.message": (params: {
    id: string;
    path: string;
    systemId: string;
    target?: string;
  }) => string;
  "diagnostic.importPathNotFound.message": (params: {
    path: string;
    failedAt: number;
    failedSegment: string;
    importPath: string;
    lastResolvedId: string;
  }) => string;
  "diagnostic.styleFileNotFound.message": (params: { filePath: string }) => string;
  "diagnostic.linkFileNotFound.message": (params: {
    url: string;
    reason: "missing" | "outside";
  }) => string;
};

export const importsEn: ImportTranslations = {
  "diagnostic.importTargetAmbiguous.message": ({ path, candidates }) =>
    `Import "${path}" matches multiple nodes of different kind or depth: ${candidates
      .map((c) => `${c.path} (${c.kind})`)
      .join(", ")}. All of them are imported; qualify with a longer path to name one`,
  "diagnostic.circularImport.message": ({ filePath }) => `Circular import detected: ${filePath}`,
  "diagnostic.fileNotFound.message": ({ filePath }) => `File not found: ${filePath}`,
  "diagnostic.directoryNotFound.message": ({ dirPath }) => `Directory not found: ${dirPath}`,
  "diagnostic.serviceOutsideSystem.message": ({ serviceId }) =>
    `"${serviceId}" is declared outside any system block — system membership is ambiguous`,
  "diagnostic.duplicateNodeInSystem.message": ({ nodeId, systemId }) =>
    `Duplicate node ID "${nodeId}" in system "${systemId}"`,
  "diagnostic.duplicateNodeInDeploy.message": ({ nodeId, deployId }) =>
    `Duplicate node ID "${nodeId}" in deploy block "${deployId}"`,
  "diagnostic.duplicateTeamInOrganization.message": ({ teamId, orgId }) =>
    `Duplicate team ID "${teamId}" in organization "${orgId}"`,
  "diagnostic.systemPropertyConflict.message": ({
    blockKind,
    blockId,
    property,
    chosen,
    ignored,
  }) => `${blockKind} "${blockId}" ${property} conflict — using "${chosen}", ignoring "${ignored}"`,
  "diagnostic.infraLeafRedeclaredSilently.message": ({ leafKind, leafId, infraKind, infraId }) =>
    `${leafKind} "${leafId}" is declared more than once inside ${infraKind} "${infraId}"; karasu kept the first declaration.`,
  "diagnostic.infraRedeclaredAcrossFiles.message": ({ blockKind, blockId }) =>
    `${blockKind} "${blockId}" is declared in multiple files; karasu merged them.`,
  "diagnostic.importIdNotFound.message": ({ id, path }) =>
    `Imported identifier "${id}" not found in ${path}`,
  "diagnostic.importTargetNotPlaced.message": ({ id, path, systemId, target }) =>
    `Importing "${id}" from ${path} brings nothing in: it is inside system "${systemId}" there, and this file has no system "${systemId}". ${
      target === undefined
        ? `Import the whole file, or declare system "${systemId}" here`
        : `Write { ${target} } to import it with its system`
    }`,
  "diagnostic.importPathNotFound.message": ({
    path,
    failedAt,
    failedSegment,
    importPath,
    lastResolvedId,
  }) =>
    lastResolvedId
      ? `Import path "${path}" failed at segment "${failedSegment}" (#${failedAt}): no ancestor with that id above "${lastResolvedId}"`
      : `Import path "${path}" failed at segment "${failedSegment}" (#${failedAt}): no node with that id in ${importPath}`,
  "diagnostic.styleFileNotFound.message": ({ filePath }) => `Style file not found: ${filePath}`,
  "diagnostic.linkFileNotFound.message": ({ url, reason }) =>
    reason === "outside"
      ? `link "${url}" leads outside the project, so the document cannot be opened`
      : `link "${url}": no such document (the path is relative to the file that declares the link)`,
};

export const importsJa: ImportTranslations = {
  "diagnostic.importTargetAmbiguous.message": ({ path, candidates }) =>
    `import "${path}" は kind または深さの異なる複数のノードに一致します: ${candidates
      .map((c) => `${c.path} (${c.kind})`)
      .join(", ")}。すべて import されます。1 つに絞るにはより長い path で修飾してください`,
  "diagnostic.circularImport.message": ({ filePath }) =>
    `循環インポートを検出しました: ${filePath}`,
  "diagnostic.fileNotFound.message": ({ filePath }) => `ファイルが見つかりません: ${filePath}`,
  "diagnostic.directoryNotFound.message": ({ dirPath }) =>
    `ディレクトリが見つかりません: ${dirPath}`,
  "diagnostic.serviceOutsideSystem.message": ({ serviceId }) =>
    `"${serviceId}" は system ブロックの外で宣言されています — system への所属が曖昧です`,
  "diagnostic.duplicateNodeInSystem.message": ({ nodeId, systemId }) =>
    `system "${systemId}" 内でノード ID "${nodeId}" が重複しています`,
  "diagnostic.duplicateNodeInDeploy.message": ({ nodeId, deployId }) =>
    `deploy ブロック "${deployId}" 内でノード ID "${nodeId}" が重複しています`,
  "diagnostic.duplicateTeamInOrganization.message": ({ teamId, orgId }) =>
    `organization "${orgId}" 内で team ID "${teamId}" が重複しています`,
  "diagnostic.systemPropertyConflict.message": ({
    blockKind,
    blockId,
    property,
    chosen,
    ignored,
  }) =>
    `${blockKind} "${blockId}" の ${property} が衝突しています — "${chosen}" を採用、"${ignored}" を無視`,
  "diagnostic.infraLeafRedeclaredSilently.message": ({ leafKind, leafId, infraKind, infraId }) =>
    `${leafKind} "${leafId}" は ${infraKind} "${infraId}" 内で複数回宣言されています（最初の宣言を採用）`,
  "diagnostic.infraRedeclaredAcrossFiles.message": ({ blockKind, blockId }) =>
    `${blockKind} "${blockId}" は複数のファイルで宣言されています（merge 済み）`,
  "diagnostic.importIdNotFound.message": ({ id, path }) =>
    `インポートされた識別子 "${id}" が ${path} に見つかりません`,
  "diagnostic.importTargetNotPlaced.message": ({ id, path, systemId, target }) =>
    `${path} からの "${id}" の import では何も読み込まれません。"${id}" は system "${systemId}" の中にありますが、このファイルには system "${systemId}" がありません。${
      target === undefined
        ? `ファイル全体を import するか、このファイルに system "${systemId}" を宣言してください`
        : `system ごと import するには { ${target} } と書いてください`
    }`,
  "diagnostic.importPathNotFound.message": ({
    path,
    failedAt,
    failedSegment,
    importPath,
    lastResolvedId,
  }) =>
    lastResolvedId
      ? `import path "${path}" のセグメント "${failedSegment}" (#${failedAt}) を解決できません: "${lastResolvedId}" の上にその id の祖先は存在しません`
      : `import path "${path}" のセグメント "${failedSegment}" (#${failedAt}) を解決できません: ${importPath} に該当 id を持つノードはありません`,
  "diagnostic.styleFileNotFound.message": ({ filePath }) =>
    `スタイルファイルが見つかりません: ${filePath}`,
  "diagnostic.linkFileNotFound.message": ({ url, reason }) =>
    reason === "outside"
      ? `link "${url}" はプロジェクトの外を指しているため、文書を開けません`
      : `link "${url}" の文書が見つかりません（パスは link を書いたファイルからの相対パスです）`,
};

export const importsDiagnostics = {
  "import-target-ambiguous": (params, t) => t("diagnostic.importTargetAmbiguous.message", params),
  "circular-import": (params, t) => t("diagnostic.circularImport.message", params),
  "file-not-found": (params, t) => t("diagnostic.fileNotFound.message", params),
  "directory-not-found": (params, t) => t("diagnostic.directoryNotFound.message", params),
  "service-outside-system": (params, t) => t("diagnostic.serviceOutsideSystem.message", params),
  "duplicate-node-in-system": (params, t) => t("diagnostic.duplicateNodeInSystem.message", params),
  "duplicate-node-in-deploy": (params, t) => t("diagnostic.duplicateNodeInDeploy.message", params),
  "duplicate-team-in-organization": (params, t) =>
    t("diagnostic.duplicateTeamInOrganization.message", params),
  "system-property-conflict": (params, t) => t("diagnostic.systemPropertyConflict.message", params),
  "infra-redeclared-across-files": (params, t) =>
    t("diagnostic.infraRedeclaredAcrossFiles.message", params),
  "infra-leaf-redeclared-silently": (params, t) =>
    t("diagnostic.infraLeafRedeclaredSilently.message", params),
  "import-id-not-found": (params, t) => t("diagnostic.importIdNotFound.message", params),
  "import-target-not-placed": (params, t) => t("diagnostic.importTargetNotPlaced.message", params),
  "import-path-not-found": (params, t) =>
    t("diagnostic.importPathNotFound.message", {
      path: params.path.join("."),
      failedAt: params.failedAt,
      failedSegment: params.path[params.failedAt] ?? "",
      importPath: params.importPath,
      lastResolvedId: params.lastResolvedId ?? "",
    }),
  "style-file-not-found": (params, t) => t("diagnostic.styleFileNotFound.message", params),
  "link-file-not-found": (params, t) => t("diagnostic.linkFileNotFound.message", params),
} satisfies DiagnosticRenderers<ImportTranslations>;
