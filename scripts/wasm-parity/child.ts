// Runs one side over the inputs in a process of its own. Started by run.ts:
//   child.ts <side> <corpus.jsonl> <out.json> <shard>/<shards> <units>   digests
//   child.ts <side> <corpus.jsonl> <out.json> <index>,<index>    whole values
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { withFault } from "./faults.ts";
import { normalize, type Normal } from "./normalize.ts";
import { typescriptSide } from "./typescript-side.ts";
import type { Answer, Implementation, Input } from "./units.ts";

async function loadSide(spec: string): Promise<Implementation> {
  const [kind = "", where = "", fault] = spec.split("|");
  if (kind === "typescript") {
    const side = await typescriptSide(where);
    return fault === undefined ? side : withFault(side, fault);
  }
  // The port's own adapter, written with the port. It may not exist yet.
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
      if (units.split(",").includes(input.unit)) out[i] = answer(side, input, digest);
    }
  } else {
    for (const i of selection.split(",").filter(Boolean).map(Number)) {
      out[i] = answer(side, inputAt(i), (value) => ({ value }));
    }
  }
  writeFileSync(outFile, JSON.stringify(out));
}

void main();
