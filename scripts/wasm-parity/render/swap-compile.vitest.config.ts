import { join } from "node:path";
import { defineConfig } from "vitest/config";
import { iconsForPort, LOOK_INSIDE, PORT } from "./swap-parts.ts";

const HEAD = "function _compileFromPreparedInput(";

/** What `compile()` still does itself: the import, the check of the model, and what it hands on. */
const swapped = `
${iconsForPort}
function _compileFromPreparedInput(input: PreparedCompileInput, opts: CompileOptions): CompileResult {
  const { krsFile, diagnostics, sheets, nodeFileIndex } = input;
  const warnings = collectModelWarnings(krsFile, sheets);
  giveIcons();
  const { diagnostics: own, styleWarnings, ...drawn } = (ported as any)(krsFile, sheets.slice(1), opts);
  diagnostics.push(...own);
  warnings.push(...styleWarnings);
  const { diagramType = "system" } = opts;
  const result: any = { ...drawn, diagramType, diagnostics, warnings };
  if (diagramType === "deploy") return { ...result, deployTree: krsFile.deploys };
  if (diagramType === "system") return { ...result, nodeFileIndex };
  const { nodePathIndex, organizations, ownerIndex, orgFileIndexByPath } = krsFile;
  const kept = { nodePathIndex, organizations, ownerIndex, orgFileIndexByPath };
  return withLazyTeamDependencies({ ...result, ...modelAnchors(krsFile), ...kept }, krsFile);
}
`;

/** The bundles of each module. The check of the model stays with the caller here, too. */
const BUNDLES: Record<string, string[]> = {
  "renderer/drill-down-svg.ts": [
    ...["buildDrillDownSvg", "buildDrillDownSvgOrg", "buildAllViewsSvg", "renderEntityView"],
  ],
  "renderer/all-layers-svg.ts": ["buildAllLayersSvg", "buildAllLayersSvgOrg"],
};
const swappedBundle = (name: string) => {
  const isWhole = name === "buildAllViewsSvg";
  return `
export function ${name}(krsFile: KrsFile, ...args: any[]): any {
  giveIcons();
  const viewPath = ${name === "renderEntityView" ? "args.shift()" : "undefined"};
  const [styleSource, displayMode, emptyStateLabels, theme, annotationBadgeLabels, ...rest] = args;
  const [groupBy, selectedFacets, sheets = []] = rest;
  const settings = { styleSource, displayMode, emptyStateLabels, theme, annotationBadgeLabels };
  const options = { bundle: "${name}", ...settings, groupBy, selectedFacets, viewPath };
  const { styleWarnings, ...result } = (ported as any)(krsFile, sheets, options);
  ${
    isWhole
      ? `const own = buildStyles(displayMode, styleSource, theme, annotationBadgeLabels, sheets);
  const warnings = [...collectModelWarnings(krsFile, own.modelSheets), ...styleWarnings];
  return { ...result, warnings };`
      : "return result;"
  }
}
`;
};

/** `code` with the function that starts with `head` out of the way. */
function without(code: string, head: string, rest: string): string {
  if (code.split(head).length !== 2) throw new Error(`there is no single "${head}"`);
  return code.replace(head, rest);
}
const imported = (name: string) =>
  `import { ${name} as ported, setIcons } from ${JSON.stringify(PORT)};\n`;

/**
 * Runs the core tests with the pipeline behind `compile()` and the bundles replaced by the port (#4257):
 *
 *   pnpm wasm-parity:compile-swap
 */
export default defineConfig({
  root: join(import.meta.dirname, "../../.."),
  plugins: [
    {
      name: "swap-compile",
      enforce: "pre",
      transform(code, id) {
        const file = (id.split("?")[0] ?? "").split("/packages/core/src/")[1] ?? "";
        if (file === "compile/compile.ts") {
          const rest = without(code, HEAD, "function _compileFromPreparedInput__original(");
          return { code: imported("compile") + rest + swapped, map: null };
        }
        const names = BUNDLES[file];
        if (names === undefined) return;
        const rest = names.reduce(
          (own, name) => without(own, `export function ${name}(`, `function ${name}__original(`),
          code,
        );
        const bundles = names.map(swappedBundle).join("");
        return { code: imported("bundle") + rest + iconsForPort + bundles, map: null };
      },
    },
  ],
  test: {
    include: ["packages/core/src/**/*.test.ts"],
    exclude: ["**/node_modules/**", ...LOOK_INSIDE],
    reporters: ["dot"],
    testTimeout: 120_000,
  },
});
