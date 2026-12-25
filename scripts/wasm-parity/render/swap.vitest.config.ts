import { join } from "node:path";
import { defineConfig } from "vitest/config";
import { RENDER_UNITS, type RenderUnit } from "./units.ts";

const ROOT = join(import.meta.dirname, "../../..");
const PORT = join(ROOT, "packages/core-wasm/src/index.js");
const ICONS = join(ROOT, "packages/core/src/shapes/shape-registry.ts");
/** The units a host calls; the others are inside `render()`. */
const ENTRIES: RenderUnit[] = [
  "render",
  "deploy",
  "org",
  "org-tree",
  "team-graph",
  "matrix",
];

/**
 * Runs the core tests with the renderers replaced by the port (#4257):
 *
 *   pnpm wasm-parity:render-swap
 *
 * Only the tests that look inside the TypeScript placement are left out: they
 * count or intercept calls the port does not make.
 */
export default defineConfig({
  root: ROOT,
  plugins: [
    {
      name: "swap-renderers",
      enforce: "pre",
      transform(code, id) {
        const file = id.split("?")[0] ?? "";
        const unit = ENTRIES.find((entry) =>
          file.endsWith(`/packages/core/src/${RENDER_UNITS[entry].module}`),
        );
        if (unit === undefined) return undefined;
        const { name } = RENDER_UNITS[unit];
        const head = `export function ${name}(`;
        if (code.split(head).length !== 2)
          throw new Error(`${file} has no single "${head}"`);
        return {
          code:
            `import { ${name} as ported, setIcons } from ${JSON.stringify(PORT)};\n` +
            `import * as registry from ${JSON.stringify(ICONS)};\n` +
            code.replace(head, `function ${name}__original(`) +
            // The port has the icons of core. It is given those a test registers.
            `\nconst iconsNow = () =>
  registry.getRegisteredShapeNames().flatMap((name) => registry.getIconDef(name) ?? []);
const iconsOfCore = new Set(iconsNow());
export function ${name}(...args: any[]): string {
  setIcons(iconsNow().filter((icon) => !iconsOfCore.has(icon)));
  return (ported as any)(...args);
}\n`,
          map: null,
        };
      },
    },
  ],
  test: {
    include: ["packages/core/src/**/*.test.ts"],
    exclude: [
      "**/node_modules/**",
      "**/aspect-search-corpus.test.ts",
      "**/collapse-corpus.test.ts",
      "**/routing-corpus.test.ts",
    ],
    reporters: ["dot"],
    testTimeout: 120_000,
  },
});
