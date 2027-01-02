/**
 * Every file that puts a catalog diagnostic into words has to attach its ID
 * (#3712, TPL-3654).
 *
 * A `Diagnostic` or `Warning` carries no text. Its words come from one of the
 * formatters below or, if someone goes around them, straight from the
 * `diagnostic.*` / `warning.*` messages. This scan pairs each such use with an
 * ID in the same file: `<DiagnosticIdLink>` in the app, `toLspDiagnostic()` in
 * the language server, `diagnosticIdOf()` in the MCP server, which answers in
 * text (#4331; its own test holds each line to its ID). The files are found,
 * not listed, so a new component or a new package is held to it from the start.
 * The first two are also the only places that may link to the catalog, so their
 * own tests cover every link and ID.
 *
 * It counts names and does not follow values. It cannot see messages shown a
 * second time without the ID, in the same file or in a component they are
 * handed to, or a row that shows another diagnostic's ID. And it wants one ID
 * per use: a list that merges diagnostics and warnings needs an ID element for
 * each formatter, not one shared by both.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../..");

const FORMATTERS =
  /\b(?:renderDiagnostic|renderWarning|useFormattedDiagnostic|useFormattedWarning)\b/g;
/** A message key in use. One followed by a colon is where the message is defined. */
const MESSAGE_KEYS = /(["'`])(?:diagnostic|warning)\.(?![\w.]*\1\??:)/g;
const IDS = /<DiagnosticIdLink\b|(?<!function )\btoLspDiagnostic\(/g;
const TEXT_IDS = /\bdiagnosticIdOf\(/g;

const RENAMED = /\b(?:(?:render|useFormatted)(?:Diagnostic|Warning)|diagnosticsCatalogUrl)\s+as\s/;

/** Files that define or wrap a formatter, with the one name each may export. */
const FORMATTER_FILES: Record<string, string> = {
  "packages/i18n/src/render-diagnostic.ts": "renderDiagnostic",
  "packages/i18n/src/render-warning.ts": "renderWarning",
  "packages/app/src/i18n/format-diagnostic.ts": "useFormattedDiagnostic",
  "packages/app/src/i18n/format-warning.ts": "useFormattedWarning",
};
/**
 * Each rule family's messages and its share of the two renderers (#3929). A file
 * here uses message keys but shows nothing: only `FAMILY_IMPORTERS` may import it.
 */
const FAMILY_DIR = "packages/i18n/src/diagnostics/";
/** Join the families: the text in `catalog-parts.ts`, the renderers in the other two. */
const FAMILY_IMPORTERS = [
  "packages/i18n/src/catalog-parts.ts",
  "packages/i18n/src/render-diagnostic.ts",
  "packages/i18n/src/render-warning.ts",
];
/** Re-exports the formatters, and is held to that below. */
const I18N_INDEX = "packages/i18n/src/index.ts";
/** The two that attach an ID, and so the only users of the catalog's URL. */
const ID_OWNERS = [
  "packages/app/src/components/DiagnosticIdLink.tsx",
  "packages/lsp/src/diagnostics.ts",
];
const CATALOG_LINK =
  /\bdiagnosticsCatalogUrl\b|\bDOCS_SITE_ROUTES\.diagnostics\b|spec\/diagnostics\b(?!\.)/g;
/** Answers in text, so its IDs are neither a link nor an LSP code. */
const MCP = "packages/mcp/";
/** Scanned by `packages/cli/src/diagnostic-output.test.ts`. */
const CLI = "packages/cli/";

/** Comments name the formatters, and so does an import, but a renaming one hides the uses. */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, "")
    .replace(/^import\s[^;]*;/gm, (line) => (RENAMED.test(line) ? line : ""));
}

function count(source: string, idUses = IDS): { messages: number; ids: number } {
  const text = code(source);
  return {
    messages: (text.match(FORMATTERS)?.length ?? 0) + (text.match(MESSAGE_KEYS)?.length ?? 0),
    ids: text.match(idUses)?.length ?? 0,
  };
}

const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

const files = ["packages", "functions"]
  .flatMap((dir) => sourceFiles(join(ROOT, dir)))
  .map((path) => relative(ROOT, path).split(sep).join("/"));

const surfaces = files
  .filter(
    (file) =>
      !file.startsWith(CLI) &&
      !file.startsWith(FAMILY_DIR) &&
      !(file in FORMATTER_FILES) &&
      file !== I18N_INDEX,
  )
  .map((file) => ({ file, ...count(read(file), file.startsWith(MCP) ? TEXT_IDS : IDS) }))
  .filter(({ messages }) => messages > 0);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (/^(node_modules|dist|out|build|coverage|\..*)$/.test(entry.name)) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.([cm]?[jt]sx?|astro)$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name)
      ? [path]
      : [];
  });
}

describe("every surface shows a diagnostic with its ID", () => {
  it("finds the surfaces there are", () => {
    expect(surfaces.map((s) => s.file)).toEqual(
      expect.arrayContaining([
        "packages/app/src/components/DiagnosticsPanel.tsx",
        "packages/lsp/src/diagnostics.ts",
      ]),
    );
  });

  it("pairs every formatted message with an ID", () => {
    expect(surfaces.filter(({ messages, ids }) => ids < messages)).toEqual([]);
  });

  it.each(Object.entries(FORMATTER_FILES))("lets %s export only %s", (file, name) => {
    // The file is not counted above, so another export could carry messages out unseen.
    const exported = code(read(file)).match(/^export\s.*/gm) ?? [];
    expect(exported).toEqual([expect.stringContaining(`export function ${name}(`)]);
  });

  it("lets only the catalog and the two formatters import a family's messages", () => {
    // The family files are not counted above, so another importer could carry messages out unseen.
    const importers = files.filter((file) =>
      (file.startsWith("packages/i18n/")
        ? /["'](?:[^"']*\/)?diagnostics\/[\w-]+(?:\.js)?["']/
        : /["'][^"'\n]*\bi18n\/(?:src|dist)\/diagnostics\//
      ).test(read(file)),
    );
    expect(importers.sort()).toEqual(FAMILY_IMPORTERS);
  });

  it("re-exports the formatters and the catalog's URL from i18n and nothing made of them", () => {
    const lines = read(I18N_INDEX).match(
      /^.*(?:\brender(?:Diagnostic|Warning)\b|docs-site-links).*$/gm,
    );
    expect(lines?.sort()).toEqual([
      'export { DOCS_SITE_ROUTES, docsSiteUrl, diagnosticsCatalogUrl } from "./docs-site-links.js";',
      'export { renderDiagnostic } from "./render-diagnostic.js";',
      'export { renderWarning } from "./render-warning.js";',
    ]);
    // Nothing else in the index uses a formatter or a message.
    expect(count(read(I18N_INDEX)).messages).toBe(2);
  });

  it("links to the catalog only once in each of the two that attach an ID", () => {
    const links = files
      .filter((file) => !file.startsWith("packages/i18n/src/"))
      .flatMap((file) => (code(read(file)).match(CATALOG_LINK) ?? []).map(() => file));
    expect(links.sort()).toEqual(ID_OWNERS);
  });
});

describe("count", () => {
  it.each([
    ["a formatter without an ID", "const f = useFormattedWarning();", 1, 0],
    ["a formatter passed by name", "items.map(renderDiagnostic)", 1, 0],
    ["a renamed import", 'import { renderWarning as r } from "@karasu-tools/i18n";', 1, 0],
    [
      "an import that renames something else",
      'import { renderWarning, type T as U } from "@karasu-tools/i18n";',
      0,
      0,
    ],
    ["a plain import", 'import {\n  renderWarning,\n} from "@karasu-tools/i18n";', 0, 0],
    ["a message key", 't("warning.cyclicDependency.message", params)', 1, 0],
    ["a message definition", '"warning.cyclicDependency.message": "Cycle",', 0, 0],
    ["a comment", "// renderWarning(w, t)\nf(); // renderWarning\n/* renderDiagnostic */", 0, 0],
    ["the builder's own declaration", "function toLspDiagnostic(code) {}", 0, 0],
    ["a row with its ID", "useFormattedDiagnostic(); <DiagnosticIdLink code={c} />", 1, 1],
    ["a message handed to the builder", "toLspDiagnostic(c, renderWarning(w, t))", 1, 1],
  ])("reads %s", (_, source, messages, ids) => {
    expect(count(source)).toEqual({ messages, ids });
  });
});
