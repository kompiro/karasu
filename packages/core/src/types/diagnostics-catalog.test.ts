import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_IDS, RETIRED_DIAGNOSTIC_IDS } from "./diagnostic-ids.js";
import type { DiagnosticCode, DiagnosticSeverity } from "./ast.js";
import { DIAGNOSTIC_SEVERITY } from "./diagnostic-severity.js";
import { warningSeverity, type WarningKind } from "./warnings.js";

// Guards docs/spec/diagnostics.md against drift from the emitted code surface
// (TPL-1623). Every member of DiagnosticParamsByCode and WarningKind
// must appear as a `code` in the catalog, in both en and ja. The code-side
// source-of-truth is the type declarations in this directory; we extract the
// string-literal keys / members from the source text (they are erased at
// runtime, so we cannot enumerate them by importing).

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../..");

function read(relative: string): string {
  return readFileSync(resolve(repoRoot, relative), "utf8");
}

/** The interface that holds the params of every code, and the parts it extends. */
const PARAMS_INTERFACES = [
  ["packages/core/src/types/ast.ts", "DiagnosticParamsByCode"],
  ["packages/core/src/types/edge-diagnostic-params.ts", "EdgeDiagnosticParams"],
  ["packages/core/src/types/import-diagnostic-params.ts", "ImportDiagnosticParams"],
  ["packages/core/src/types/render-diagnostic-params.ts", "RenderDiagnosticParams"],
  ["packages/core/src/types/style-value-diagnostic-params.ts", "StyleValueDiagnosticParams"],
] as const;

/** Member keys of `DiagnosticParamsByCode`. A part missing above fails "has a severity for exactly the diagnostic codes". */
function diagnosticCodes(): string[] {
  return PARAMS_INTERFACES.flatMap(([file, name]) => {
    const block = new RegExp(`export interface ${name}\\b[^{]*{([\\s\\S]*?)\\n}`).exec(read(file));
    if (!block) throw new Error(`${name} interface not found`);
    // Member keys are quoted strings at the start of a line followed by `:`.
    // Nested param objects use bare identifier keys, and string union *values*
    // sit on the right of a colon, so neither matches this anchored pattern.
    return [...block[1].matchAll(/^\s*"([a-z][a-z0-9-]+)":/gm)].map((m) => m[1]);
  });
}

/** Members of the `export type WarningKind = | "a" | "b" ...` union. */
function warningKinds(): string[] {
  const src = read("packages/core/src/types/warnings.ts");
  const block = /export type WarningKind\s*=([\s\S]*?);/.exec(src);
  if (!block) throw new Error("WarningKind union not found");
  return [...block[1].matchAll(/"([a-z][a-z0-9-]+)"/g)].map((m) => m[1]);
}

const CATALOGS = ["docs/spec/diagnostics.md", "docs/spec/diagnostics.ja.md"] as const;

describe("diagnostics catalog completeness (TPL-1623)", () => {
  const codes = diagnosticCodes();
  const kinds = warningKinds();

  it("extracts a non-trivial code surface", () => {
    // Sanity: the regexes found the real lists, not an empty match.
    expect(codes.length).toBeGreaterThan(40);
    expect(kinds.length).toBeGreaterThan(20);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(kinds).size).toBe(kinds.length);
  });

  for (const catalog of CATALOGS) {
    it(`documents every diagnostic code and warning kind in ${catalog}`, () => {
      const text = read(catalog);
      const documented = new Set([...text.matchAll(/`([a-z][a-z0-9-]+)`/g)].map((m) => m[1]));
      // Test title names the catalog; a non-empty array lists the offenders.
      const missing = [...new Set([...codes, ...kinds])].filter((c) => !documented.has(c)).sort();
      expect(missing).toEqual([]);
    });

    // The other direction of TPL-1623's "双方向完全性", which the check above
    // does not give: retiring a code left its catalog row behind, still telling
    // readers about a diagnostic nothing emits (#2208 removed
    // `positional-label-deprecated`). Rows are read from the first column of a
    // table rather than from every backtick, so prose naming a keyword or a
    // property is not mistaken for a code.
    it(`names no retired code in ${catalog}`, () => {
      const rows = [...read(catalog).matchAll(/^\|\s*`([a-z][a-z0-9-]+)`\s*\|/gm)].map((m) => m[1]);
      expect(rows.length).toBeGreaterThan(40);
      const emitted = new Set([...codes, ...kinds]);
      const retired = [...new Set(rows)].filter((c) => !emitted.has(c)).sort();
      expect(retired).toEqual([]);
    });

    // The `ID` column is how a person gets from a diagnostic line
    // (`Warning[KRS041]: ...`) to its row, so it must match the registry the
    // CLI prints from (#3654, TPL-3654).
    it(`gives every row the registry's ID in ${catalog}`, () => {
      const rows = [...read(catalog).matchAll(/^\|\s*`([a-z][a-z0-9-]+)`\s*\|\s*(\S*)\s*\|/gm)].map(
        (m) => [m[1], m[2]] as const,
      );
      // Every code needs a row, not only a mention in prose: the row is where
      // its ID is listed.
      const rowCodes = new Set(rows.map(([code]) => code));
      expect(Object.keys(DIAGNOSTIC_IDS).filter((c) => !rowCodes.has(c))).toEqual([]);
      const ids: Record<string, string> = DIAGNOSTIC_IDS;
      const wrong = rows
        .filter(([code, id]) => ids[code] !== id)
        .map(([code, id]) => `${code}=${id}`);
      expect(wrong).toEqual([]);
    });

    it(`lists every retired ID in ${catalog}`, () => {
      // A retired ID's row puts the ID first, so its old code (in backticks in
      // a later column) is not read as a live row by the check above.
      const text = read(catalog);
      const missing = RETIRED_DIAGNOSTIC_IDS.filter(
        ({ id, code }) => !new RegExp(`^\\|\\s*${id}\\s*\\|\\s*\`${code}\`\\s*\\|`, "m").test(text),
      ).map((r) => r.id);
      expect(missing).toEqual([]);
    });
  }
});

// TPL-2171: the register the spec promises for a code is the register the code
// is emitted at. `Diagnostic` types its `severity` from DIAGNOSTIC_SEVERITY per
// code, so tsc holds every emission site to the table; this compares the table
// (and `warningSeverity()` for warning kinds) with the Severity column of both
// catalogs. A code that is both a Diagnostic and a Warning (the style value
// checks) lists the Diagnostic severity first and the Warning severity second,
// or one severity when the two are the same.
describe("diagnostics catalog severity (TPL-2171)", () => {
  const codes = diagnosticCodes();
  const kinds = new Set(warningKinds());
  const severities: Record<string, string> = DIAGNOSTIC_SEVERITY;

  // The type check names a missing code; `Diagnostic` fails at its own
  // definition without saying which. An extra code is caught below.
  const exhaustive: Record<DiagnosticCode, DiagnosticSeverity> = DIAGNOSTIC_SEVERITY;

  it("has a severity for exactly the diagnostic codes", () => {
    expect(Object.keys(exhaustive).sort()).toEqual([...codes].sort());
  });

  function expected(code: string): string[] {
    const fromDiagnostic = code in severities ? [severities[code]] : [];
    const fromWarning = kinds.has(code) ? [warningSeverity(code as WarningKind)] : [];
    return [...new Set([...fromDiagnostic, ...fromWarning])];
  }

  for (const catalog of CATALOGS) {
    it(`states each code's severity as emitted in ${catalog}`, () => {
      const rows = [
        ...read(catalog).matchAll(/^\|\s*`([a-z][a-z0-9-]+)`\s*\|\s*KRS[0-9]{3}\s*\|([^|]*)\|/gm),
      ];
      expect(rows.length).toBeGreaterThan(40);
      const wrong = rows.flatMap(([, code, cell]) => {
        const stated = [...cell.matchAll(/\b(error|warning|info)\b/g)].map((m) => m[1]);
        const want = expected(code);
        return stated.join("/") === want.join("/")
          ? []
          : [`${code}: catalog says ${stated.join("/")}, code emits ${want.join("/")}`];
      });
      expect(wrong).toEqual([]);
    });
  }
});
