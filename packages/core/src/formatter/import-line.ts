import type { ImportDeclaration } from "../types/ast.js";
import { quoteString } from "./quote-string.js";

/** An `import "x.krs"` or `import { A, B.C } from "x.krs"` line. */
export function importLine(imp: ImportDeclaration): string {
  if (imp.ids.length === 0) return `import ${quoteString(imp.path)}`;
  // Bare ids are stored as `["Foo"]`; multi-segment paths as `["A", "B", "C"]`.
  // The parser takes only bare names here, so they are printed as read:
  // `quoteId` would quote `store`, and `import { "store" }` does not parse.
  const names = imp.ids.map((entry) => entry.path.join(".")).join(", ");
  return `import { ${names} } from ${quoteString(imp.path)}`;
}
