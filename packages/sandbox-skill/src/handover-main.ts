/* eslint-disable no-console -- a command: what it prints is its answer */
// `scripts/handover.mjs` of the skill (#4569).
import { join } from "node:path";
import { parseArgs } from "node:util";
import { CollectError } from "./collect.ts";
import { handover } from "./handover.ts";

const USAGE = "usage: handover <index.krs> --name <repository> [--out <folder>]";

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { name: { type: "string" }, out: { type: "string", default: "." } },
  });
  if (positionals.length !== 1 || !values.name) throw new Error(USAGE);
  const { written, paths, errors } = await handover({
    entry: positionals[0],
    repository: values.name,
    outDir: values.out,
    viewer: join(import.meta.dirname, "../assets/view.html"),
  });
  console.log(`Wrote ${written.join(" and ")} with ${paths.length} file(s):`);
  for (const path of paths) console.log(`  ${path}`);
  if (errors > 0)
    console.log(`The model has ${errors} error(s). Run ./karasu check, and fix them.`);
} catch (error) {
  if (error instanceof CollectError) {
    console.error("Nothing was written. The model uses files that cannot be handed over:");
    for (const problem of error.problems) console.error(`  ${problem}`);
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exitCode = 1;
}
