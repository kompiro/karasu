import { join } from "node:path";
import { defineConfig } from "vitest/config";
import { iconsForPort, PORT } from "./swap-icons.ts";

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

/**
 * Runs the core tests with the pipeline behind `compile()` replaced by the port (#4257):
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
        if (!(id.split("?")[0] ?? "").endsWith("/packages/core/src/compile/compile.ts")) return;
        if (code.split(HEAD).length !== 2) throw new Error(`${id} has no single "${HEAD}"`);
        return {
          code:
            `import { compile as ported, setIcons } from ${JSON.stringify(PORT)};\n` +
            code.replace(HEAD, "function _compileFromPreparedInput__original(") +
            swapped,
          map: null,
        };
      },
    },
  ],
  test: {
    include: ["packages/core/src/**/*.test.ts"],
    reporters: ["dot"],
    testTimeout: 120_000,
  },
});
