import type { KrsFile } from "../types/ast.js";

/**
 * Whether the file still has node imports to resolve. A detector that reports
 * a reference whose target may be declared in another file does not decide it
 * here: the target may sit in an imported file, so firing would only be a false
 * positive (#3726, ADR-2410). The LSP analyzes a single document, so it stays
 * silent there. The merged model the App and the CLI analyze has no
 * `nodeImports`, so they decide every such reference, and a document with no
 * imports is decided as before. `SINGLE_DOCUMENT_CONTEXT` in the LSP records the
 * kinds that read this as `declines-with-imports`. `cyclic-dependency` reads it for
 * the edges between domains only, which an edge in another file can replace (#4417).
 */
export function targetsMayBeImported(file: KrsFile): boolean {
  return file.nodeImports.length > 0;
}
