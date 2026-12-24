/**
 * Every place that shows a catalog diagnostic has to show its ID (#3712,
 * TPL-3654).
 *
 * A `Diagnostic` or `Warning` carries no text, so a surface that shows one has
 * to turn it into a message with one of the FORMATTERS below. This scan pairs
 * each use of a formatter with an ID in the same file: `<DiagnosticIdLink>` in
 * the app, `toLspDiagnostic()` in the language server. The files are found, not
 * listed, so a new component or a new package is held to it from the start.
 *
 * It counts names and does not follow values: one formatter whose messages are
 * shown twice in the same file, once without the ID, still passes.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../..");

const FORMATTERS =
  /\b(renderDiagnostic|renderWarning|useFormattedDiagnostic|useFormattedWarning)\b/g;
const IDS = /<DiagnosticIdLink\b|(?<!function )\btoLspDiagnostic\(/g;

/** Files that define or wrap a formatter and show nothing themselves. */
const EXEMPT = [
  "packages/i18n/src/index.ts",
  "packages/i18n/src/render-diagnostic.ts",
  "packages/i18n/src/render-warning.ts",
  "packages/app/src/i18n/format-diagnostic.ts",
  "packages/app/src/i18n/format-warning.ts",
];
/** Scanned by `packages/cli/src/diagnostic-output.test.ts`. */
const CLI = "packages/cli/";

/** Comments name the formatters, and so does an import, but a renaming one hides the uses. */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")
    .replace(/^import\s[^;]*;/gm, (line) => (/\sas\s/.test(line) ? line : ""));
}

function count(source: string): { messages: number; ids: number } {
  const text = code(source);
  return {
    messages: text.match(FORMATTERS)?.length ?? 0,
    ids: text.match(IDS)?.length ?? 0,
  };
}

const surfaces = readdirSync(join(ROOT, "packages"))
  .flatMap((name) => sourceFiles(join(ROOT, "packages", name)))
  .map((path) => relative(ROOT, path))
  .filter((file) => !file.startsWith(CLI) && !EXEMPT.includes(file))
  .map((file) => ({ file, ...count(readFileSync(join(ROOT, file), "utf8")) }))
  .filter(({ messages }) => messages > 0);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (/^(node_modules|dist|out|build|coverage|\..*)$/.test(entry.name)) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.[cm]?[jt]sx?$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name) ? [path] : [];
  });
}

describe("every surface shows a diagnostic with its ID", () => {
  it("finds the surfaces there are", () => {
    expect(surfaces.map((s) => s.file)).toEqual(
      expect.arrayContaining([
        "packages/app/src/components/DiagnosticBanner.tsx",
        "packages/app/src/components/WarningPanel.tsx",
        "packages/lsp/src/diagnostics.ts",
      ]),
    );
  });

  it("pairs every formatted message with an ID", () => {
    expect(surfaces.filter(({ messages, ids }) => ids < messages)).toEqual([]);
  });
});

describe("count", () => {
  it.each([
    ["a formatter without an ID", "const f = useFormattedWarning();", 1, 0],
    ["a formatter passed by name", "items.map(renderDiagnostic)", 1, 0],
    ["a renamed import", 'import { renderWarning as r } from "@karasu-tools/i18n";', 1, 0],
    ["a plain import", 'import {\n  renderWarning,\n} from "@karasu-tools/i18n";', 0, 0],
    ["a comment", "// renderWarning(w, t)\n/* renderDiagnostic */", 0, 0],
    ["the builder's own declaration", "function toLspDiagnostic(code) {}", 0, 0],
    ["a row with its ID", "useFormattedDiagnostic(); <DiagnosticIdLink code={c} />", 1, 1],
    ["a message handed to the builder", "toLspDiagnostic(c, renderWarning(w, t))", 1, 1],
  ])("reads %s", (_, source, messages, ids) => {
    expect(count(source)).toEqual({ messages, ids });
  });
});
