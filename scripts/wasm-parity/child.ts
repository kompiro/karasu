// Runs one side over the inputs in a process of its own. Started by run.ts:
//   child.ts <side> <corpus.jsonl> <out.json> <shard>/<shards> <units>   digests
//   child.ts <side> <corpus.jsonl> <out.json> <index>,<index>    whole values
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { withFault } from "./faults.ts";
import { normalize, type Normal } from "./normalize.ts";
import { typescriptSide } from "./typescript-side.ts";
import type { Answer, Implementation, Input, Unit } from "./units.ts";

async function loadSide(spec: string): Promise<Implementation> {
  const [kind = "", where = "", fault] = spec.split("|");
  if (kind === "typescript") {
    const side = await typescriptSide(where);
    return fault === undefined ? side : withFault(side, fault);
  }
  // The port's own adapter, written with the port. It must not answer with the
  // TypeScript parser; only the URL check is TypeScript by design.
  registerHooks({
    resolve(specifier, context, next) {
      const resolved = next(specifier, context);
      if (/\/core\/(src|dist)\/(?!parser\/link-url\.)/.test(resolved.url)) {
        throw new Error(`the port loads the TypeScript core: ${resolved.url}`);
      }
      return resolved;
    },
  });
  const { rustSide } = await import(pathToFileURL(join(where, "parity/side.ts")).href);
  return rustSide() as Implementation;
}

/** `use` runs inside the `try`: serializing a very deep value can overflow the stack too. */
function answer<T>(side: Implementation, input: Input, use: (value: Normal) => T): T | Answer {
  const entry = side[input.unit];
  if (entry === undefined) return { missing: true };
  try {
    const [source, ...rest] = input.args;
    return use(normalize(entry(source, ...rest.map((a) => a ?? undefined))));
  } catch (error) {
    return { error: String(error) };
  }
}

/** Parsed after an input that may break the instance, to see that it did not. */
const AFTER: Record<Unit, string> = {
  "char-classes": "service",
  "krs-lexer": 'system S { service A { label "決済" } }',
  "style-lexer": "service#A { color: red; }",
  "krs-parser": 'system S { service A { label "決済" } A -> B }',
  "style-parser": "service#A { color: red; opacity: 0.5; }",
};

/** The digest `run.ts` compares, or why there is none. */
function digestOf(side: Implementation, input: Input): string | Answer {
  const own = answer(side, input, digest);
  if (input.requirement === "equal") return own;
  if (typeof own === "object" && ("missing" in own || input.requirement === "no-error")) return own;
  return answer(side, { ...input, args: [AFTER[input.unit]] }, digest);
}

const digest = (value: Normal) => createHash("md5").update(JSON.stringify(value)).digest("base64");

async function main(): Promise<void> {
  const [spec = "", corpusFile = "", outFile = "", selection = "", units = ""] =
    process.argv.slice(2);
  const side = await loadSide(spec);
  const inputs = readFileSync(corpusFile, "utf8").split("\n").filter(Boolean);
  const inputAt = (index: number) => JSON.parse(inputs[index] ?? "") as Input;
  const out: Record<number, string | Answer> = {};
  if (selection.includes("/")) {
    const [shard = 0, shards = 1] = selection.split("/").map(Number);
    for (let i = shard; i < inputs.length; i += shards) {
      const input = inputAt(i);
      if (units.split(",").includes(input.unit)) out[i] = digestOf(side, input);
    }
  } else {
    for (const i of selection.split(",").filter(Boolean).map(Number)) {
      out[i] = answer(side, inputAt(i), (value) => ({ value }));
    }
  }
  writeFileSync(outFile, JSON.stringify(out));
}

void main();
