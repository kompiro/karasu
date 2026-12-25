import { iconsForPort, PORT } from "./swap-parts.ts";

const HEAD = "function _compileFromPreparedInput(";

/** What `compile()` still does itself: the import, the check of the model, and what it hands on. */
const ported = `
${iconsForPort}
function _compileFromPreparedInput__ported(input: PreparedCompileInput, opts: CompileOptions): CompileResult {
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
const portedBundle = (name: string) => {
  const isWhole = name === "buildAllViewsSvg";
  return `
function ${name}__ported(krsFile: KrsFile, ...args: any[]): any {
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
 * The function `name`, which takes the place of the original. With `isSwitch`, the page says
 * at each call which of the two draws, and is told what was drawn and how long it took.
 */
function chooser(name: string, isExported: boolean, isSwitch: boolean): string {
  const head = `${isExported ? "export " : ""}function ${name}(...args: any[]): any {`;
  if (!isSwitch) return `\n${head}\n  return (${name}__ported as any)(...args);\n}\n`;
  return `
${head}
  const page = globalThis as any;
  const engine = page.__karasuEngine === "rust" ? "rust" : "typescript";
  const start = performance.now();
  let failed = true;
  try {
    const result = (engine === "rust" ? ${name}__ported : ${name}__original as any)(...args);
    failed = false;
    return result;
  } finally {
    page.__karasuEngineDrew?.({ engine, name: "${name}", ms: performance.now() - start, failed });
  }
}
`;
}

/** Puts the port behind `compile()` and the bundles of core, or a switch between the two (#4257). */
export function swapCompile({ isSwitch }: { isSwitch: boolean }) {
  return {
    name: "swap-compile",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      const file = (id.split("?")[0] ?? "").split("/packages/core/src/")[1] ?? "";
      if (file === "compile/compile.ts") {
        const rest = without(code, HEAD, "function _compileFromPreparedInput__original(");
        const choice = chooser("_compileFromPreparedInput", false, isSwitch);
        return { code: imported("compile") + rest + ported + choice, map: null };
      }
      const names = BUNDLES[file];
      if (names === undefined) return;
      const rest = names.reduce(
        (own, name) => without(own, `export function ${name}(`, `function ${name}__original(`),
        code,
      );
      const bundles = names.map((name) => portedBundle(name) + chooser(name, true, isSwitch));
      return { code: imported("bundle") + rest + iconsForPort + bundles.join(""), map: null };
    },
  };
}
