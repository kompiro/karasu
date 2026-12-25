// Runs one side over the recorded calls in a process of its own. Started by run.ts:
//   child.ts <side> <corpus.jsonl> <out.jsonl> <shard>/<shards> <units>
// where a unit may be `<unit>/<kind>`, for one kind of its inputs.
// Writes one line per input, `[index, answer]`; no arguments are left out.
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { corePartsOf, diffAtOnce, keepLayouts } from "./core-parts.ts";
import { decode, encode } from "./encode.ts";
import { withRenderFault } from "./faults.ts";
import { headOf, readLines, writeLines } from "./lines.ts";
import { MODEL_MODULES, type ModelModules } from "./model-calls.ts";
import { RENDER_UNITS, type Answer, type RenderInput, type RenderSide } from "./units.ts";

export async function loadSide(spec: string): Promise<RenderSide> {
  const [kind = "", where = "", fault] = spec.split("|");
  if (kind === "typescript") {
    const side: RenderSide = {};
    registerHooks({
      load(url, context, next) {
        const loaded = next(url, context);
        const file = url.split("?")[0] ?? "";
        if (file.endsWith("/renderer/layout.ts")) {
          return { ...loaded, source: keepLayouts(String(loaded.source)) };
        }
        if (file.endsWith("/compile/compile-diff.ts")) {
          return { ...loaded, source: diffAtOnce(String(loaded.source)) };
        }
        const own = Object.values(RENDER_UNITS).find(
          ({ module, isPrivate }) => isPrivate && file.endsWith(`/${module}`),
        );
        if (own === undefined) return loaded;
        return {
          ...loaded,
          source: `${String(loaded.source)}\nexport { ${own.name} };\n`,
        };
      },
    });
    const load = (path: string) => import(pathToFileURL(join(where, path)).href);
    await load("renderer/shapes.ts");
    const core = corePartsOf(
      await load("renderer/port-frame.ts"),
      await load("shapes/shape-registry.ts"),
      (await load("resolver/style-resolver.ts")).resolveStyles,
    );
    core.model = Object.fromEntries(
      await Promise.all(
        Object.entries(MODEL_MODULES).map(async ([name, path]) => [name, await load(path)]),
      ),
    ) as ModelModules;
    for (const [unit, { module, name, run }] of Object.entries(RENDER_UNITS)) {
      const entry = module && name ? (await load(module))[name] : undefined;
      side[unit as keyof RenderSide] = (args) => run(entry, args, core);
    }
    return fault === undefined ? side : withRenderFault(side, fault);
  }
  // The port must not answer with the TypeScript core.
  registerHooks({
    resolve(specifier, context, next) {
      const resolved = next(specifier, context);
      if (/\/core\/(src|dist)\/(?!parser\/link-url\.)/.test(resolved.url)) {
        throw new Error(`the port loads the TypeScript core: ${resolved.url}`);
      }
      return resolved;
    },
  });
  const { renderSide } = await import(pathToFileURL(join(where, "parity/render-side.ts")).href);
  return renderSide() as RenderSide;
}

function answer(side: RenderSide, input: RenderInput): Answer {
  const run = side[input.unit];
  if (run === undefined) return { missing: true };
  try {
    return { value: encode(run(decode(input.args) as unknown[])) };
  } catch (error) {
    return { error: String(error) };
  }
}

async function main(): Promise<void> {
  const [spec = "", corpusFile = "", outFile = "", selection = "", units = ""] =
    process.argv.slice(2);
  const side = await loadSide(spec);
  const [shard = 0, shards = 1] = selection.split("/").map(Number);
  const wanted = new Set(units.split(","));
  const out: [number, Answer][] = [];
  let i = 0;
  for (const line of readLines(corpusFile)) {
    if (i % shards === shard) {
      const { unit, kind } = headOf(line);
      if (wanted.has(unit) || wanted.has(`${unit}/${kind}`)) {
        out.push([i, answer(side, JSON.parse(line) as RenderInput)]);
      }
    }
    i++;
  }
  writeLines(outFile, out);
}

if (process.argv[1] === import.meta.filename) void main();
