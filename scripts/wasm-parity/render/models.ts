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
import {
  buildAllViewsSvg,
  buildDrillDownSvg,
  buildDrillDownSvgOrg,
  renderEntityView,
} from "../../../packages/core/src/renderer/drill-down-svg.ts";
import { generateLargeModel } from "../../../packages/core/src/renderer/fixtures/large-model.ts";
import type { KrsFile } from "../../../packages/core/src/types/ast.ts";
import type { StyleSheet } from "../../../packages/core/src/types/style.ts";
import { StyleParser } from "../../../packages/core/src/parser/style-parser.ts";
import { compile } from "../../../packages/core/src/compile/compile.ts";
import {
  buildAllLayersSvg,
  buildAllLayersSvgOrg,
} from "../../../packages/core/src/renderer/all-layers-svg.ts";
import { randomFrom } from "../corpus.ts";
import { drawDiffCases } from "./diff-cases.ts";
import { drawDiffs, edited } from "./random-diffs.ts";
import { randomModel } from "./random-model.ts";
import { drawOtherViews, randomViews } from "./random-views.ts";
import { randomWhole } from "./random-whole.ts";
import { WHOLE } from "./reviewed-now.ts";
import { drawWholeCases } from "./whole-cases.ts";
import { buildManifest, mergeInputs, type Entry } from "../../render-equivalence/inputs.ts";

const ROOT = join(import.meta.dirname, "../../..");

/** How many models `randomModel` adds. */
const RANDOM_MODELS = 60;
/** How many `randomViews` adds, for the views beside the system view. */
const RANDOM_VIEWS = 160;
/** How many `randomWhole` adds, for the units of the whole model. */
const RANDOM_WHOLE = 240;
/** How many pairs of `randomWhole` and an edit of it. */
const RANDOM_DIFFS = 400;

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

/** A made-up model, which must be one without errors. */
function parsed({ krs, style }: { krs: string; style: string }) {
  const { value: krsFile, diagnostics } = Parser.parse(krs);
  const sheet = StyleParser.parse(style, "random.krs.style");
  const errors = [...diagnostics, ...sheet.diagnostics].filter((d) => d.severity === "error");
  expect({ krs, errors }).toEqual({ krs, errors: [] });
  return { krsFile, sheet: sheet.value };
}

const EMPTY_LABELS = {
  systemNoDiagram: "Nothing & nobody",
  orgPlaceholder: "No <organization>",
  orgNoTeams: "No teams",
};

/** Asks for a page of every kind and for every bundle of a made-up model, all by chance. */
function drawWhole(seed: string): void {
  const { krs, style } = randomWhole(seed);
  const below = randomFrom(`settings ${seed}`);
  const of = <T>(items: readonly T[]): T => items[below(items.length)]!;
  const display = of(["shape", "icon", undefined] as const);
  const theme = of(["light", "dark", undefined] as const);
  const groupBy = of(["team", "boundary", undefined] as const);
  const facets = of([undefined, ["pii"], ["pii", "pci"]]);
  const labels = of([undefined, EMPTY_LABELS]);
  const badges = of([undefined, { deprecated: "Alt" }]);
  const krsFile = Parser.parse(krs).value;
  const sheet = StyleParser.parse(style, "random.krs.style").value;

  const { systems, services, organizations } = krsFile;
  // What stands outside every system is asked for by its own path.
  const { clients, domains: loose, databases, queues, storages } = krsFile;
  const roots = [systems, services, clients, loose, databases, queues, storages].flat();
  const paths: string[][] = [[]];
  const walk = (node: { id: string; children?: readonly unknown[] }, parent: string[]): void => {
    const path = [...parent, node.id];
    paths.push(path);
    for (const child of node.children ?? []) walk(child as typeof node, path);
  };
  for (const root of roots) walk(root, []);
  const teams: string[][] = [[]];
  for (const { id, teams: own } of organizations) {
    for (const team of own) teams.push([id, team.id], [team.id]);
  }
  const common = {
    styleSource: style,
    displayMode: display,
    theme,
    groupBy,
    selectedFacets: facets,
    emptyStateLabels: labels,
    annotationBadgeLabels: badges,
  };
  const domains = [...paths.filter((path) => path.length > 2), ...loose.map(({ id }) => [id])];
  const cards = new Set(paths.flatMap((path) => path.slice(1, 2)).filter(() => below(2) === 0));
  compile(krs, { ...common, viewPath: of(paths), nodeControls: true });
  compile(krs, { ...common, expandedContainers: cards, interactive: true });
  compile(krs, {
    ...common,
    groupBy: groupBy ?? "team",
    collapsedGroups: new Set([of(["Org.Core", "Core", "B1", "S0"]), of(["Web", "B2"])]),
    collapsedCategories: new Set(of([["infra"], ["external"], ["infra", "external"]] as const)),
  });
  compile(krs, {
    ...common,
    diagramType: "deploy",
    selectedDeployId: of([undefined, "Dep1"]),
  });
  compile(krs, { ...common, diagramType: "org", viewPath: of(teams) });

  const own = [style, display, labels, theme, badges] as const;
  buildAllViewsSvg(krsFile, undefined, display, labels, theme, badges, groupBy, facets, [sheet]);
  if (below(3) === 0) buildDrillDownSvg(krsFile, ...own, groupBy, facets);
  if (below(3) === 0) buildAllLayersSvg(krsFile, ...own, groupBy, facets);
  if (below(3) === 0) buildDrillDownSvgOrg(krsFile, ...own);
  if (below(3) === 0) buildAllLayersSvgOrg(krsFile, ...own);
  if (domains.length > 0) renderEntityView(krsFile, of(domains), ...own, groupBy, facets);
}

/** A made-up model against an edit of it, and another edit of it now and then. */
async function drawPair(seed: string): Promise<void> {
  const { krs, style } = randomWhole(seed);
  const below = randomFrom(`pair ${seed}`);
  const sheetOf = (text: string) => [StyleParser.parse(text, "random.krs.style").value];
  const sideOf = (text: string, styleSheets: StyleSheet[]) => ({
    krsFile: Parser.parse(text).value,
    styleSheets,
  });
  const first = sideOf(below(3) === 0 ? edited(krs, `${seed} first`) : krs, sheetOf(style));
  const own = below(3) === 0 ? sheetOf(randomWhole(`${seed} style`).style) : first.styleSheets;
  const second = sideOf(edited(krs, seed), own);
  await drawDiffs(first, second, seed, ["system", "system", "deploy", "org"]);
  // Nothing on one side: a new model, or one that is given up.
  if (below(10) === 0) await drawDiffs(sideOf("", []), second, seed, ["all", "system"]);
  if (below(10) === 0) await drawDiffs(first, sideOf("", []), seed, ["all", "system"]);
  if (below(3) === 0) await drawDiffs(first, second, seed, ["all"]);
}

export function recordModels(part: number, parts: number): void {
  it(`draws part ${part + 1} of ${parts}`, async () => {
    const work = mkdtempSync(join(tmpdir(), "wasm-parity-models-"));
    try {
      const { entries } = buildManifest(work, mergeInputs(ROOT, ROOT, work));
      const large: Entry = {
        kind: "fence",
        name: "large",
        source: generateLargeModel(),
      };
      const own = [...entries, large].filter((_, i) => i % parts === part);
      expect(own.length).toBeGreaterThan(0);
      for (const entry of own) {
        const loaded = await load(entry);
        drawEverySetting(loaded);
        drawOtherViews(loaded.krsFile, loaded.styleSheets);
        if (entry.kind === "fence" && entry.name !== "large") {
          const after = {
            ...loaded,
            krsFile: Parser.parse(edited(entry.source, entry.name)).value,
          };
          await drawDiffs(loaded, after, entry.name, ["system", "all"]);
        }
      }
      for (let i = part; i < RANDOM_VIEWS; i += parts) {
        const { krsFile, sheet } = parsed(randomViews(`views ${i}`));
        drawOtherViews(krsFile, [sheet]);
      }
      for (let i = part; i < RANDOM_MODELS; i += parts) {
        const { krsFile, sheet } = parsed(randomModel(`model ${i}`));
        drawEverySetting({ krsFile, styleSheets: [sheet] });
      }
      WHOLE.only = true;
      if (part === 0) drawWholeCases();
      if (part === 1) await drawDiffCases();
      for (let i = part; i < RANDOM_WHOLE; i += parts) drawWhole(`whole ${i}`);
      for (let i = part; i < RANDOM_DIFFS; i += parts) await drawPair(`diff ${i}`);
    } finally {
      WHOLE.only = false;
      rmSync(work, { recursive: true, force: true });
    }
  });
}
