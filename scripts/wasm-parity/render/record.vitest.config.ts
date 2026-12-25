import { join } from "node:path";
import { defineConfig } from "vitest/config";
import { DIFFS } from "./diff-functions.ts";
import { RENDER_UNITS } from "./units.ts";

const ROOT = join(import.meta.dirname, "../../..");

/**
 * `compile/compile-diff.ts` with its functions recorded: the files are read once more for
 * it. A model that is there already comes as `fs.resolved`.
 */
function recordDiffs(code: string): string {
  const files = "new ImportResolver(fs)";
  if (code.split(files).length !== 3) throw new Error("compile-diff.ts reads its files otherwise");
  let out = code.replaceAll(files, `((fs as any).resolved ?? ${files})`);
  for (const [diagramType, name] of Object.entries(DIFFS)) {
    const head = `export async function ${name}(`;
    if (out.split(head).length !== 2) throw new Error(`compile-diff.ts has no single "${head}"`);
    out =
      out.replace(head, `async function ${name}__original(`) +
      `
export async function ${name}(options: any): ReturnType<typeof ${name}__original> {
  const { fs, beforeEntryPath, afterEntryPath } = options;
  const { beforeResolved, afterResolved } = await resolveBeforeAfter(fs, beforeEntryPath, afterEntryPath);
  const args = [${JSON.stringify(diagramType)}, beforeResolved, afterResolved, options];
  const done = (globalThis as any).__karasuRecord?.("diff", args, ${JSON.stringify(name)});
  const value = await ${name}__original(options);
  done?.();
  return value;
}
`;
  }
  return out;
}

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
        if (file.endsWith("/packages/core/src/compile/compile-diff.ts")) {
          return { code: recordDiffs(code), map: null };
        }
        let out = code;
        const sources = Object.entries(RENDER_UNITS).flatMap(([unit, { also, ...own }]) =>
          [own, ...(also ?? [])].map((source) => ({ unit, ...source })),
        );
        for (const { unit, module, name, isPrivate } of sources) {
          if (module === undefined || name === undefined) continue;
          if (!file.endsWith(`/packages/core/src/${module}`)) continue;
          const head = `${isPrivate ? "" : "export "}function ${name}(`;
          if (out.split(head).length !== 2) throw new Error(`${module} has no single "${head}"`);
          out =
            out.replace(head, `function ${name}__original(`) +
            `\n${isPrivate ? "" : "export "}function ${name}(...args: Parameters<typeof ${name}__original>): ReturnType<typeof ${name}__original> {` +
            `\n  const done = (globalThis as any).__karasuRecord?.(${JSON.stringify(unit)}, args, ${JSON.stringify(name)});` +
            `\n  const value = ${name}__original(...args);\n  done?.();\n  return value;\n}\n`;
        }
        return out === code ? undefined : { code: out, map: null };
      },
    },
  ],
  test: {
    include: ["packages/core/src/**/*.test.ts", "scripts/wasm-parity/render/models-*.record.ts"],
    // Draws the same small views thousands of times over, each edge spelled another
    // way: most of the recording's time, and past its own time limits on a busy machine.
    exclude: ["**/node_modules/**", "**/edge-target-render-or-warn.test.ts"],
    setupFiles: [join(import.meta.dirname, "record.setup.ts")],
    reporters: ["dot"],
    testTimeout: 120_000,
  },
});
