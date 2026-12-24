/* eslint-disable no-console -- CLI entry point; the outcome is the job */
// Runs core's own tests and the render comparison with the parsers replaced by
// the port (#4257): what `pnpm wasm-parity` leaves out of the comparison
// (shared references, key order) shows here if anything reads it.
//
//   pnpm exec tsx scripts/wasm-parity/swap.ts            both must pass
//   pnpm exec tsx scripts/wasm-parity/swap.ts --faulty   both must fail: the
//                                                        port really is in use
//
// Only the bodies of `Parser.parse` and `StyleParser.parse` change, in a
// checkout of HEAD that is removed afterwards. The port is the working tree's.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { headSha, withBaseWorktree } from "../pr-shots/base-worktree.ts";

const ROOT = join(import.meta.dirname, "../..");

const PARSERS = [
  {
    file: "packages/core/src/parser/parser.ts",
    body: /(static parse\(source: string, filePath\?: string\): ParseResult<KrsFile> \{)[\s\S]*?\n {2}\}/,
    call: "krsParser(source, filePath) as ParseResult<KrsFile>",
  },
  {
    file: "packages/core/src/parser/style-parser.ts",
    body: /(static parse\([^)]*\): ParseResult<StyleSheet> \{)[\s\S]*?\n {2}\}/,
    call: "styleParser(source, sheetId, filePath) as ParseResult<StyleSheet>",
  },
];

/** The module both parsers are redirected to. */
const swapped = (port: string, faulty: boolean) => `
import { rustSide } from ${JSON.stringify(pathToFileURL(join(resolve(port), "parity/side.ts")).href)};
import { withFault } from ${JSON.stringify(join(import.meta.dirname, "faults.ts"))};
const side = ${faulty ? 'withFault(rustSide(), "a dropped tag")' : "rustSide()"};
function need(name) {
  const entry = side[name];
  if (entry === undefined) throw new Error("the port does not have " + name);
  return entry;
}
export const krsParser = need("krs-parser");
export const styleParser = need("style-parser");
`;

type Outcome = "passed" | "differs" | "could not run";

/**
 * `differs` tells a run that found the port wrong from one that never reached
 * it: a port that cannot be loaded must not count as a fault that was seen.
 */
function run(
  name: string,
  args: string[],
  cwd: string,
  differs: (code: number | null, output: string) => boolean,
): Promise<Outcome> {
  return new Promise((done, reject) => {
    const child = spawn("pnpm", ["exec", ...args], { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (data) => (output += String(data)));
    child.stderr.on("data", (data) => (output += String(data)));
    child.on("error", reject);
    child.on("exit", (code) => {
      const outcome = code === 0 ? "passed" : differs(code, output) ? "differs" : "could not run";
      console.log(`${outcome}: ${name}\n${output.trimEnd().slice(-3000)}\n`);
      done(outcome);
    });
  });
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      faulty: { type: "boolean", default: false },
      port: { type: "string", default: join(ROOT, "packages/core-wasm") },
    },
  });
  return withBaseWorktree(ROOT, headSha(ROOT), async (checkout) => {
    writeFileSync(
      join(checkout, "packages/core/src/parser/swapped.js"),
      swapped(values.port, values.faulty),
    );
    for (const { file, body, call } of PARSERS) {
      const path = join(checkout, file);
      const source = readFileSync(path, "utf8");
      if (!body.test(source)) throw new Error(`${file}: no parse() to replace`);
      const name = call.slice(0, call.indexOf("("));
      writeFileSync(
        path,
        `import { ${name} } from "./swapped.js";\n${source.replace(body, `$1\n    return ${call};\n  }`)}`,
      );
    }
    const passed = await Promise.all([
      run(
        "core tests",
        ["vitest", "run", "--reporter=dot"],
        join(checkout, "packages/core"),
        // Most tests still pass with one tag dropped; none do without a port.
        (_, output) => /Tests\s+\d+ failed \| [1-9]\d{3,} passed/.test(output),
      ),
      run(
        "render comparison",
        ["tsx", "scripts/render-equivalence/run.ts", "--base-dir", ROOT, "--head-dir", checkout],
        ROOT,
        (code, output) => code === 1 && /^[1-9]\d* of \d+ outputs differ\.$/m.test(output),
      ),
    ]);
    const wanted: Outcome = values.faulty ? "differs" : "passed";
    const ok = passed.every((outcome) => outcome === wanted);
    console.log(ok ? "As expected." : "NOT as expected.");
    return ok ? 0 : 1;
  });
}

void main().then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
