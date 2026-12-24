import { join } from "node:path";
import { defineConfig } from "vitest/config";
import { RENDER_UNITS } from "./units.ts";

const ROOT = join(import.meta.dirname, "../../..");

/**
 * Runs the core tests, and every model of `models.ts`, only to record
 * what reaches the ported functions (#4257). A module's exports cannot be
 * replaced from outside, so the source is changed on its way in: the function
 * keeps its body under another name, and its old name records and calls it.
 */
export default defineConfig({
  root: ROOT,
  plugins: [
    {
      name: "record-calls",
      enforce: "pre",
      transform(code, id) {
        const file = id.split("?")[0] ?? "";
        let out = code;
        for (const [unit, { module, name }] of Object.entries(RENDER_UNITS)) {
          if (!file.endsWith(`/packages/core/src/${module}`)) continue;
          const head = `export function ${name}(`;
          if (out.split(head).length !== 2) throw new Error(`${module} has no single "${head}"`);
          out =
            out.replace(head, `function ${name}__original(`) +
            `\nexport function ${name}(...args: Parameters<typeof ${name}__original>): ReturnType<typeof ${name}__original> {` +
            `\n  const done = (globalThis as any).__karasuRecord?.(${JSON.stringify(unit)}, args);` +
            `\n  const value = ${name}__original(...args);\n  done?.();\n  return value;\n}\n`;
        }
        return out === code ? undefined : { code: out, map: null };
      },
    },
  ],
  test: {
    include: ["packages/core/src/**/*.test.ts", "scripts/wasm-parity/render/models-*.record.ts"],
    setupFiles: [join(import.meta.dirname, "record.setup.ts")],
    reporters: ["dot"],
    testTimeout: 120_000,
  },
});
