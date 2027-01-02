import type { OnTranslateWarning } from "./warnings.js";

/**
 * Common interface for all translate format implementations.
 *
 * Each translator reads an input string (file content) and emits a `.krs`
 * scaffold string. The translators are pure: they never touch the filesystem
 * or `process`, so they run unchanged in Node (the `karasu translate` CLI) and
 * in the browser (the App). Host-specific concerns — reading the input file,
 * locating `karasu.map.yaml`, surfacing warnings — stay in the caller.
 */
export interface TranslatorContext {
  /**
   * Base name of the input (without extension), used to derive a default
   * name when the input itself carries none: the compose environment name,
   * the OpenAPI service name, the DB database name. Hosts pass the file name;
   * the browser may pass a user-entered name.
   */
  inputName?: string;
  /**
   * Raw `karasu.map.yaml` content (already read). Undefined when no map file
   * is available. Replaces the CLI-only "look beside the input file" lookup.
   */
  mapFile?: string;
  /** Service name for openapi format. Falls back to info.title when omitted. */
  service?: string;
  /**
   * System wrapper name for formats that emit their own `system { ... }` block
   * (wrangler). Overrides the name derived from the input. openapi and db are
   * wrapped by `wrapInSystem` after they ran; db reads this field only to pick
   * ids that differ among the children of one system (#4432).
   */
  system?: string;
  /** Database name for db format. Falls back to inputName when omitted. */
  database?: string;
  /**
   * Emission granularity. Per-format legal values:
   * - openapi: "resource" (default) | "operation"
   * - db:      "aggregate" (default) | "table"
   * Other formats ignore this field.
   */
  granularity?: "resource" | "operation" | "aggregate" | "table";
  /**
   * Emit `usecase` → `resource` bindings (openapi: resource granularity, db: aggregate granularity only).
   * Off by default to keep existing translate output stable.
   */
  emitBindings?: boolean;
  /**
   * Annotate emitted operations with `<verb>:<crud>` decoration per ADR-1082.
   * Implies `emitBindings`.
   */
  emitCrudDecoration?: boolean;
  /**
   * Sink for non-fatal warnings (e.g. an unresolved `realizes`), reported as a
   * code and params. When omitted, warnings are dropped.
   */
  onWarning?: OnTranslateWarning;
}

export interface Translator {
  translate(input: string, context: TranslatorContext): Promise<string>;
}
