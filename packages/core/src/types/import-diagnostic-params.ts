/** The params of the codes the import resolver reports, a part of `DiagnosticParamsByCode`. */
export interface ImportDiagnosticParams {
  "circular-import": { filePath: string };
  "file-not-found": { filePath: string };
  "directory-not-found": { dirPath: string };
  "service-outside-system": { serviceId: string };
  "duplicate-node-in-system": { nodeId: string; systemId: string };
  "duplicate-node-in-deploy": { nodeId: string; deployId: string };
  "duplicate-team-in-organization": { teamId: string; orgId: string };
  "system-property-conflict": {
    /** Block id (`system` / `deploy` / `organization` block). */
    blockId: string;
    /** Discriminator so the formatter can phrase the warning correctly. */
    blockKind: "system" | "deploy" | "organization";
    /** Property name (`label` or `description`). */
    property: "label" | "description";
    /** Value that the resolver kept (closer to the import-graph root). */
    chosen: string;
    /** Value that was ignored (declared in a deeper imported file). */
    ignored: string;
  };
  "infra-redeclared-across-files": {
    /** Infra node id (database / queue / storage). */
    blockId: string;
    /** Discriminator so the formatter can phrase the message correctly. */
    blockKind: "database" | "queue" | "storage";
  };
  "infra-leaf-redeclared-silently": {
    /** Leaf id (table / queue-item / bucket). */
    leafId: string;
    /** Leaf kind. */
    leafKind: "table" | "queue-item" | "bucket";
    /** Parent infra block id that contains the leaf. */
    infraId: string;
    /** Parent infra kind. */
    infraKind: "database" | "queue" | "storage";
  };
  "import-id-not-found": { id: string; path: string };
  // #4047: the id is there, inside a `system` the importing file does not have.
  "import-target-not-placed": {
    id: string;
    /** The imported file path (`from "..."`). */
    path: string;
    /** The first `system` of the imported file that has the id. */
    systemId: string;
    /** The entry that brings the node with that system; absent where the system's id needs quotes. */
    target?: string;
  };
  "import-path-not-found": {
    /** Path segments as written in the import block. */
    path: string[];
    /**
     * 0-based index of the segment that failed to resolve — under suffix
     * resolution (#2088), the leftmost segment that eliminated every
     * candidate when narrowing right-to-left.
     */
    failedAt: number;
    /** The imported file path (`from "..."`). */
    importPath: string;
    /**
     * The neighboring segment that still had candidates (omitted when the
     * last segment already matches nothing).
     */
    lastResolvedId?: string;
  };
  // #2088 slice D2: a suffix import matching nodes not uniform in
  // (kind, depth). The import still broadcasts (bare-id parity); the
  // warning narrates, listing candidate full paths.
  "import-target-ambiguous": { path: string; candidates: Array<{ kind: string; path: string }> };
  "style-file-not-found": { filePath: string };
  "link-file-not-found": { url: string; reason: "missing" | "outside" };
}
