import type { ImportDeclaration, ImportEntry } from "../types/ast.js";
import { resolvePath } from "./path-utils.js";

/**
 * The forms an `import` line takes, which decide what it brings across:
 *
 * - `wildcard`: `import "lib.krs"`, the whole file;
 * - `directory`: `import "lib/"`, every `.krs` file of a directory, each whole;
 * - `named`: `import { S, S.A.B } from "lib.krs"`, the listed nodes.
 *
 * The resolver switches on this union with {@link unhandledImportForm} as the
 * `default` wherever it walks imports, and a test table that must cover every
 * form is keyed by it, so a form added here does not typecheck until each of
 * them has a case (TPL-1381, TPL-1383, TPL-2032). Walks outside the resolver
 * (go to definition in `packages/lsp`, the app's example loader) read the
 * declaration themselves and are not reached by this.
 */
export type ImportForm = "wildcard" | "directory" | "named";

/** How one entry of a `named` import names its node: `S`, or `S.A.B` (#927). */
export type NamedEntryForm = "bare-id" | "path";

/**
 * The path decides before the list does: a path that ends in `/` is a directory
 * import, and names written in front of it are not read.
 */
export function importFormOf(nodeImport: ImportDeclaration): ImportForm {
  if (nodeImport.path.endsWith("/")) return "directory";
  return nodeImport.ids.length === 0 ? "wildcard" : "named";
}

export function namedEntryFormOf(entry: ImportEntry): NamedEntryForm {
  return entry.path.length === 1 ? "bare-id" : "path";
}

/** The files one import of `filePath` reaches, with a directory as Pass 1 expanded it. */
export function importTargets(
  filePath: string,
  nodeImport: ImportDeclaration,
  dirExpansions: ReadonlyMap<string, string[]>,
): string[] {
  const target = resolvePath(filePath, nodeImport.path);
  const form = importFormOf(nodeImport);
  switch (form) {
    case "directory":
      return dirExpansions.get(target) ?? [];
    case "wildcard":
    case "named":
      return [target];
    default:
      return unhandledImportForm(form);
  }
}

/** The `default` of a switch over a form: it typechecks only when every form has a case. */
export function unhandledImportForm(form: never): never {
  throw new Error(`Unhandled import form: ${String(form)}`);
}
