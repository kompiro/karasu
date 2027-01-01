import type {
  Diagnostic,
  EntityViewCompileResult,
  NodeMetadata,
  PhysicalTargetIndex,
  Warning,
} from "@karasu-tools/core";

/**
 * Compute a compact fingerprint over the user-visible parts of a compile
 * result (rendered SVG + warnings + diagnostics, and what the view publishes
 * beside them). Used by view hooks to decide whether to publish a fresh state
 * into React.
 *
 * The earlier optimization compared only `result.svg`, which incorrectly
 * skipped state updates when warnings or diagnostics changed but the
 * graph layout did not — for example, fixing a `handles` typo where the
 * resolved domain produces the same SVG topology. Folding warnings and
 * diagnostics into the fingerprint preserves the "nothing changed → no
 * re-render" optimization while making both directions of warning
 * refresh (clear + appear) reliable. See Issue #891.
 *
 * Implementation note: this is a **plain string concatenation**, not a
 * hash. It allocates roughly the size of the SVG plus the JSON encoding
 * of the other parts on every successful compile, and takes a small fraction
 * of the compile's own time. In a large model the `model` part outgrows the
 * SVG, which draws only the open level. A cryptographic hash is unnecessary:
 * the only consumer is `===`
 * inside the same JS realm.
 *
 * Failure-path semantics: the shared `useDebouncedCompile` does **not** reset
 * the stored fingerprint on the error path. That is safe because it gates the
 * success-branch fingerprint check on `!hadErrors.current` for every view, so
 * an error that recovers to byte-identical pre-error content still re-publishes
 * (#1540 unified this guard across system / deploy / org — previously
 * `useDeployView` lacked it).
 */
export function computeViewResultFingerprint(args: {
  svg: string;
  warnings: readonly Warning[];
  diagnostics: readonly Diagnostic[];
  /**
   * Optional. When provided, folds the metadata map into the fingerprint so
   * that edits which change *only* metadata (e.g. a `description` body, a
   * `link` URL, a `capability`'s `label` / `description`) — and therefore
   * produce identical SVG + warnings + diagnostics — still cause a state
   * publish, keeping consumers like `NodeDetailPanel` in sync. Hooks that
   * don't carry `nodeMetadata` (e.g. `useOrgView`) can omit this. See
   * Issue #1032.
   */
  nodeMetadata?: ReadonlyMap<string, NodeMetadata>;
  /**
   * Optional. The path-keyed twin of `nodeMetadata` (#2917). Two same-named
   * nodes share one bare-id entry, so an edit to the other node's description
   * or link changes only this map; folding it in keeps the path-resolved
   * detail panel publishing.
   */
  nodeMetadataByPath?: ReadonlyMap<string, NodeMetadata>;
  /**
   * Optional. The model-wide `<Parent>.<Child>` targets the CRUD matrix reads
   * (#3794). Adding a client storage id while a view that does not show the
   * client is open changes neither the SVG nor the metadata, so it is folded
   * in for the matrix to see it.
   */
  physicalTargets?: PhysicalTargetIndex;
  /**
   * Optional. The other drawing of the level (#4533). An entity is on no usecase
   * canvas, so an edit of one changes only this.
   */
  entityView?: EntityViewCompileResult;
  /**
   * Optional. The other state the view publishes beside its drawing. An edit
   * can change it alone: an empty model and an org-only one both draw "No
   * nodes to render" in the system view, and a usecase added below the open
   * level draws nothing. Without it the tab switch, the Group-by menu, the
   * outline and the CRUD matrix keep the previous model's values (#4314).
   */
  model?: object;
}): string {
  // U+001F (Unit Separator) cannot appear in JSON-encoded strings —
  // JSON.stringify escapes control characters — and karasu's SVG output
  // is plain printable text, so this separator is unambiguous.
  const SEP = "\x1f";
  const metadataSegment = args.nodeMetadata
    ? JSON.stringify(Array.from(args.nodeMetadata.entries()))
    : "";
  const byPathSegment = args.nodeMetadataByPath
    ? JSON.stringify(Array.from(args.nodeMetadataByPath.entries()))
    : "";
  const targetsSegment = args.physicalTargets ? physicalTargetsSignature(args.physicalTargets) : "";
  const entitySegment = args.entityView
    ? computeViewResultFingerprint({ ...args.entityView, warnings: [] })
    : "";
  const modelSegment = args.model ? modelSignature(args.model) : "";
  return `${args.svg}${SEP}${JSON.stringify(args.warnings)}${SEP}${JSON.stringify(args.diagnostics)}${SEP}${metadataSegment}${SEP}${byPathSegment}${SEP}${targetsSegment}${SEP}${entitySegment}${SEP}${modelSegment}`;
}

/**
 * JSON with maps spelled out, and without source positions: moving a block down
 * a line changes nothing the views show, and must not cost a re-render.
 */
function modelSignature(model: object): string {
  return JSON.stringify(model, (key, value: unknown) => {
    if (key === "loc") return undefined;
    return value instanceof Map ? Array.from(value.entries()) : value;
  });
}

/** What the matrix shows of the target index: keys, kinds and labels, without source positions. */
function physicalTargetsSignature(targets: PhysicalTargetIndex): string {
  const infra = Array.from(targets.infra.values(), (b) => [
    b.infraId,
    b.kind,
    Array.from(b.leafLabels.entries()),
  ]);
  const clients = Array.from(targets.clients.values(), (c) => [
    c.clientId,
    Array.from(c.storages.entries(), ([id, list]) => [
      id,
      list.map((s) => [s.storageKind, s.name]),
    ]),
  ]);
  return JSON.stringify([infra, clients, Array.from(targets.shadowedClients)]);
}
