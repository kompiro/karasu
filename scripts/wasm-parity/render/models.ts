// Draws every example, every acceptance-test fence and the large model with each
// viewer setting, so that what reaches the ported functions is recorded (#4257).
// `models-<n>.record.ts` runs one part each: vitest gives a file its own worker.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { NodeFileSystemProvider } from "../../../packages/cli/src/node-fs.ts";
import { ImportResolver } from "../../../packages/core/src/fs/import-resolver.ts";
import { Parser } from "../../../packages/core/src/parser/parser.ts";
import { buildAllViewsSvg } from "../../../packages/core/src/renderer/drill-down-svg.ts";
import { generateLargeModel } from "../../../packages/core/src/renderer/fixtures/large-model.ts";
import type { KrsFile } from "../../../packages/core/src/types/ast.ts";
import type { StyleSheet } from "../../../packages/core/src/types/style.ts";
import { StyleParser } from "../../../packages/core/src/parser/style-parser.ts";
import { randomModel } from "./random-model.ts";
import { buildManifest, mergeInputs, type Entry } from "../../render-equivalence/inputs.ts";

const ROOT = join(import.meta.dirname, "../../..");

/** How many models `randomModel` adds. */
const RANDOM_MODELS = 60;

interface Loaded {
  krsFile: KrsFile;
  styleSheets: readonly StyleSheet[];
}

async function load(entry: Entry): Promise<Loaded> {
  if (entry.kind === "fence") {
    return { krsFile: Parser.parse(entry.source).value, styleSheets: [] };
  }
  return new ImportResolver(new NodeFileSystemProvider()).resolve(entry.path);
}

function drawEverySetting({ krsFile, styleSheets }: Loaded): void {
  const facets = (krsFile.facets ?? []).map((f) => f.id);
  for (const groupBy of [undefined, "team", "boundary"] as const) {
    for (const [display, theme] of [
      ["shape", "light"],
      ["icon", "dark"],
    ] as const) {
      buildAllViewsSvg(
        krsFile,
        undefined,
        display,
        undefined,
        theme,
        undefined,
        groupBy,
        facets,
        styleSheets,
      );
    }
  }
}

export function recordModels(part: number, parts: number): void {
  it(`draws part ${part + 1} of ${parts}`, async () => {
    const work = mkdtempSync(join(tmpdir(), "wasm-parity-models-"));
    try {
      const { entries } = buildManifest(work, mergeInputs(ROOT, ROOT, work));
      const large: Entry = { kind: "fence", name: "large", source: generateLargeModel() };
      const own = [...entries, large].filter((_, i) => i % parts === part);
      expect(own.length).toBeGreaterThan(0);
      for (const entry of own) drawEverySetting(await load(entry));
      for (let i = part; i < RANDOM_MODELS; i += parts) {
        const { krs, style } = randomModel(`model ${i}`);
        const { value: krsFile, diagnostics } = Parser.parse(krs);
        const sheet = StyleParser.parse(style, "random.krs.style");
        const errors = [...diagnostics, ...sheet.diagnostics].filter((d) => d.severity === "error");
        expect({ krs, errors }).toEqual({ krs, errors: [] });
        drawEverySetting({ krsFile, styleSheets: [sheet.value] });
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
}
