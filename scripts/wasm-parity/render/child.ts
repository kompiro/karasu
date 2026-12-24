// Runs one side over the recorded calls in a process of its own. Started by run.ts:
//   child.ts <side> <corpus.jsonl> <out.jsonl> <shard>/<shards> <units>
// where a unit may be `<unit>/<kind>`, for one kind of its inputs.
// Writes one line per input, `[index, answer]`; no arguments are left out.
import { readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { corePartsOf } from "./core-parts.ts";
import { decode, encode } from "./encode.ts";
import { withRenderFault } from "./faults.ts";
import { RENDER_UNITS, type Answer, type RenderInput, type RenderSide } from "./units.ts";

async function loadSide(spec: string): Promise<RenderSide> {
  const [kind = "", where = "", fault] = spec.split("|");
  if (kind === "typescript") {
    const side: RenderSide = {};
    const load = (path: string) => import(pathToFileURL(join(where, path)).href);
    await load("renderer/shapes.ts");
    const core = corePartsOf(
      await load("renderer/port-frame.ts"),
      await load("shapes/shape-registry.ts"),
    );
    for (const [unit, { module, name, run }] of Object.entries(RENDER_UNITS)) {
      const loaded = await load(module);
      side[unit as keyof RenderSide] = (args) => run(loaded[name], args, core);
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
  const out: string[] = [];
  readFileSync(corpusFile, "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (line === "" || i % shards !== shard) return;
      const input = JSON.parse(line) as RenderInput;
      const wanted = units.split(",");
      if (!wanted.includes(input.unit) && !wanted.includes(`${input.unit}/${input.kind}`)) return;
      out.push(JSON.stringify([i, answer(side, input)]));
    });
  writeFileSync(outFile, out.join("\n"));
}

void main();
