import type { SourceRange } from "./tokens.js";

// Shapes that both `ast.ts` and the modules split out of it need. Re-exported
// from `ast.ts`, so importers keep reading them from there.

export interface LinkEntry {
  url: string;
  label?: string;
  loc: SourceRange;
  /** Set where `url` names a Markdown file of the project, read beside the diagram (#4447). */
  document?: LinkedDocument;
}

/**
 * What a host answers about a document a model links to: whether opening it there
 * would work. `outside` is a path that leaves the project.
 */
export type DocumentStatus = "found" | "missing" | "outside";

export interface LinkedDocument {
  /** `url` against the `.krs` that declares the link. */
  path: string;
  /** Absent where the host cannot tell, as for a share link, which carries no documents. */
  status?: DocumentStatus;
}

/**
 * A node reference written as an array of dotted path segments (#2088).
 *
 * - Bare id `Foo` parses to `["Foo"]` — the length-1 case.
 * - Path id `A.B.C` parses to `["A", "B", "C"]`.
 *
 * First introduced for `import` entries (Issue #927), which walked the path
 * one segment at a time through each parent's `children`. Since #2088 the
 * accepting sites share both the lexical shape and the resolution rule —
 * `parser/node-path.ts`'s suffix rule — with `import` moving onto it in
 * slice D2 (#2576). What stays each site's own is the *pool* a reference
 * resolves against and the recovery a malformed reference gets.
 *
 * Note: path resolution and validation (file existence, segment lookup,
 * ambiguity, cycles) stay with each site's resolver — the parser only
 * records the path structurally.
 */
export type NodeIdPath = string[];
