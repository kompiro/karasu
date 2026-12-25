/* eslint-disable no-console -- CLI entry point; the comparison's report is the job */
// Compares the Rust port of the rendering with the TypeScript one, unit by unit (#4257).
//
//   pnpm wasm-parity:render                         every unit the port has to have
//   pnpm wasm-parity:render --unit crossing-marks   one unit
//   pnpm wasm-parity:render --show 123              arguments and both values of one public input
//   pnpm wasm-parity:render --self-test             the check itself
//   pnpm wasm-parity:model ...                      the same for the units of the whole model
//
// Numbers may differ by one rounding step (compare.ts); everything else is equal,
// but for a few near ties (`nearTies`).
// The expected values come from the commit in ../reference.txt.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fieldOf } from "../normalize.ts";
import {
  CACHE,
  cached,
  hashOf,
  hiddenKey,
  must,
  REFERENCE,
  referenceCore,
  ROOT,
  inTurn,
} from "../shared.ts";
import { differences } from "./compare.ts";
import { buildRenderCorpus, nudged } from "./corpus.ts";
import { RENDER_FAULTS } from "./faults.ts";
import { headOf, inputLine, readLines, writeLines, writeText, type Head } from "./lines.ts";
import { plantRule, RULES, widerText } from "./rules.ts";
import { FAMILIES, RENDER_UNITS, type Answer, type RenderInput, type RenderUnit } from "./units.ts";

const FAMILY = ["model", "diff"].find((name) => process.argv.includes(`--${name}`)) ?? "drawing";
const UNITS = FAMILIES[FAMILY]!;
/** How often a near tie may be the reason for a difference: once in this many inputs of a unit. */
const TIES_ONE_IN = 2000;
/** How many slightly moved copies of an input decide whether it is a near tie. */
const NUDGES = 60;
/** The units whose arguments hold coordinates; the others place the cards by their text. */
const PLACED: readonly RenderUnit[] = ["crossing-marks", "label-placement", "routing"];
/** By how much text is made wider for the others. */
const WIDER = [1e-9, 1e-10, 1e-11, 1e-12, 3e-13].flatMap((share) => [share, -share]);
const SHARDS = Math.min(6, availableParallelism());
const isOwn = ({ units }: { units: RenderUnit[] }) => units.some((unit) => UNITS.includes(unit));
const FAULTS = Object.entries(RENDER_FAULTS).filter(([, fault]) => isOwn(fault));
const OWN_RULES = Object.entries(RULES).filter(([, { unit }]) => UNITS.includes(unit));
const ownFile = (name: string) => readFileSync(join(import.meta.dirname, name), "utf8");

/** The answers as the JSON they came in: most are never read, and parsed they take several times the memory. */
type Answers = (string | undefined)[];
const parsed = (answer: string | undefined) =>
  answer === undefined ? undefined : (JSON.parse(answer) as Answer);
const isValue = (answer: string | undefined): answer is `{"value":${string}` =>
  answer?.startsWith('{"value":') ?? false;

function recording(): string {
  const read = ["packages/core/src", "examples", "docs/acceptance"];
  if (must("git", ["status", "--porcelain", ...read]) !== "") {
    throw new Error(`${read.join(", ")}: uncommitted changes. The recording is kept per commit.`);
  }
  const key = hashOf(
    ...read.map((path) => must("git", ["rev-parse", `HEAD:${path}`])),
    ...[
      "record.setup.ts",
      "record.vitest.config.ts",
      ...[1, 2, 3, 4, "reviewed"].map((name) => `models-${name}.record.ts`),
      "models.ts",
      "model-calls.ts",
      "random-model.ts",
      "random-views.ts",
      "random-whole.ts",
      "random-diffs.ts",
      "diff-cases.ts",
      "whole-cases.ts",
      "reviewed-now.ts",
      "reviewed-cases.ts",
      "reviewed-changes.ts",
      "reviewed-cases.json",
      "reviewed-views.ts",
      "view-calls.ts",
      "encode.ts",
      "units.ts",
      "routing.ts",
      "render-call.ts",
      "core-parts.ts",
    ].map(ownFile),
  );
  return cached(join(CACHE, `recorded-render-${key}`), (into) => {
    console.log("Recording what the core tests and all models draw (about 30 s, once)...");
    must(
      "pnpm",
      ["exec", "vitest", "run", "--config", join(import.meta.dirname, "record.vitest.config.ts")],
      { env: { ...process.env, KARASU_RECORD_DIR: into } },
    );
  });
}

function child(side: string, corpusFile: string, selection: string, units: string[] = UNITS) {
  const dir = mkdtempSync(join(tmpdir(), "wasm-parity-render-"));
  const out = join(dir, "out.jsonl");
  return new Promise<[number, string][]>((resolve, reject) => {
    const process_ = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        join(import.meta.dirname, "child.ts"),
        side,
        corpusFile,
        out,
        selection,
        units.join(","),
      ],
      { cwd: ROOT, stdio: ["ignore", "inherit", "inherit"] },
    );
    process_.on("error", reject);
    process_.on("exit", (code, signal) => {
      if (code !== 0)
        reject(new Error(`the ${side.split("|")[0]} side ended with ${signal ?? code}`));
      else {
        resolve(
          Array.from(readLines(out), (line): [number, string] => {
            const comma = line.indexOf(",");
            return [Number(line.slice(1, comma)), line.slice(comma + 1, -1)];
          }),
        );
      }
      rmSync(dir, { recursive: true, force: true });
    });
  });
}

async function answers(side: string, corpusFile: string, units = UNITS): Promise<Answers> {
  const shards = Array.from({ length: SHARDS }, (_, i) =>
    child(side, corpusFile, `${i}/${SHARDS}`, units),
  );
  const out: Answers = [];
  for (const shard of await Promise.all(shards)) for (const [i, a] of shard) out[i] = a;
  return out;
}

interface Corpus {
  file: string;
  inputs: Head[];
  expected: Answers;
}

async function corpusOf(reference: string): Promise<Corpus> {
  const recorded = recording();
  const makers = [
    "corpus.ts",
    "render-mutations.ts",
    "model-mutations.ts",
    "render-call.ts",
    "lines.ts",
    "view-mutations.ts",
    "generated.ts",
    "generated-routing.ts",
    "encode.ts",
    "generated-trunks.ts",
    "../corpus.ts",
  ].map(ownFile);
  const seed = process.env.KARASU_PARITY_SEED ?? "";
  const corpusKey = hashOf(recorded, hiddenKey(), seed, ...makers);
  const file = join(CACHE, `corpus-${FAMILY}-${corpusKey}.jsonl`);
  if (!existsSync(file)) {
    writeLines(file, buildRenderCorpus(recorded, hiddenKey(), UNITS).map(inputLine));
  }
  const inputs = Array.from(readLines(file), headOf);
  const own = [
    "child.ts",
    "units.ts",
    "routing.ts",
    "render-call.ts",
    "model-calls.ts",
    "core-parts.ts",
    "encode.ts",
  ].map(ownFile);
  const key = hashOf(file, REFERENCE, process.version, ...own);
  const expectedFile = join(CACHE, `expected-${FAMILY}-${key}.jsonl`);
  if (!existsSync(expectedFile)) {
    const found = await answers(reference, file);
    writeText(
      expectedFile,
      Array.from(found, (answer, i) => {
        if (answer === undefined) throw new Error(`no answer for ${i}`);
        return answer;
      }),
    );
  }
  const expected = [...readLines(expectedFile)];
  // A changed call may be one the TypeScript version cannot take; a recorded one must not be.
  const broken = inputs.findIndex(
    ({ kind }, i) => (kind === "recorded" || kind === "reviewed") && !isValue(expected[i]),
  );
  if (broken !== -1) {
    throw new Error(`no expected value for ${broken}: ${expected[broken]}`);
  }
  return { file, inputs, expected };
}

/** Where one answer differs from the expected one; nothing when they agree. */
function mismatch(
  unit: RenderUnit,
  expected: string | undefined,
  actual: string | undefined,
): string[] {
  // Nothing to compare with: the port only has to come back, with a value or an error.
  if (!isValue(expected)) return actual === undefined ? ["."] : [];
  if (!isValue(actual)) return [`(no value): ${actual?.slice(0, 300)}`];
  if (expected === actual) return [];
  const [a, b] = [expected, actual].map((text) => (JSON.parse(text) as { value: unknown }).value);
  return (RENDER_UNITS[unit].compare ?? differences)(a, b);
}

const tiesAllowed = (inputs: Head[], unit: RenderUnit) =>
  Math.floor(inputs.filter((input) => input.unit === unit).length / TIES_ONE_IN);

/**
 * The differing inputs where the two sides picked between candidates that are as
 * good as equal: moving the coordinates by a billionth, or making the text wider by
 * as little, makes the TypeScript version give the port's answer itself. Matching its last bit is not a goal
 * (#4257). Never so for a call the program made, and a unit with more of them
 * than `tiesAllowed` keeps none: a wrong rule for ties shows that way.
 */
async function nearTies(corpus: Corpus, reference: string, actual: Answers): Promise<Set<number>> {
  const { inputs, expected } = corpus;
  const ties = new Set<number>();
  const doubtful = inputs.flatMap(({ kind, unit }, i) =>
    kind !== "recorded" &&
    kind !== "reviewed" &&
    actual[i] !== undefined &&
    mismatch(unit, expected[i], actual[i]).length > 0
      ? [i]
      : [],
  );
  const asked = UNITS.flatMap((unit) => {
    const own = doubtful.filter((i) => inputs[i]?.unit === unit);
    return own.length > tiesAllowed(inputs, unit) ? [] : own;
  });
  if (asked.length === 0) return ties;
  const dir = mkdtempSync(join(tmpdir(), "wasm-parity-ties-"));
  const wanted = new Set(asked);
  const whole = new Map<number, RenderInput>();
  let at = 0;
  for (const line of readLines(corpus.file)) {
    if (wanted.has(at)) whole.set(at, JSON.parse(line) as RenderInput);
    at++;
  }
  try {
    const file = join(dir, "nudged.jsonl");
    const judge = (i: number, answer: string | undefined) => {
      if (isValue(answer) && mismatch(inputs[i]!.unit, answer, actual[i]).length === 0) {
        ties.add(i);
      }
    };
    const placed = asked.filter((i) => PLACED.includes(inputs[i]!.unit));
    const copies = placed.flatMap((i) =>
      Array.from({ length: NUDGES }, (_, n) => ({
        ...whole.get(i)!,
        args: nudged(whole.get(i)?.args, `${i} ${n}`),
      })),
    );
    writeLines(file, copies);
    if (placed.length > 0) {
      (await answers(reference, file)).forEach((answer, n) =>
        judge(placed[Math.floor(n / NUDGES)]!, answer),
      );
    }
    const others = asked.filter((i) => !placed.includes(i));
    writeLines(
      file,
      others.map((i) => whole.get(i)),
    );
    for (const [n, share] of others.length > 0 ? WIDER.entries() : []) {
      const into = join(dir, String(n));
      widerText(referenceCore(), into, share);
      const found = await child(`typescript|${into}`, file, "0/1");
      for (const [place, answer] of found) judge(others[place]!, answer);
    }
    return ties;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function report(
  { inputs, expected }: Corpus,
  units: RenderUnit[],
  actual: Answers,
  ties: Set<number>,
): number {
  const rows: Record<string, Record<string, number>> = {};
  const groups = new Map<string, { count: number; first: number; example: string }>();
  const size = (i: number) => inputs[i]!.size;
  let bad = 0;
  inputs.forEach(({ unit, kind, hidden }, i) => {
    if (!units.includes(unit)) return;
    const row = (rows[`${unit} ${kind}`] ??= {
      inputs: 0,
      differ: 0,
      hidden: 0,
      "hidden differ": 0,
      "near ties": 0,
    });
    row[hidden ? "hidden" : "inputs"]!++;
    const found = mismatch(unit, expected[i], actual[i]);
    if (found.length === 0) return;
    if (ties.has(i)) {
      row["near ties"]!++;
      return;
    }
    bad++;
    row[hidden ? "hidden differ" : "differ"]!++;
    if (hidden) return;
    for (const field of new Set(found.map(fieldOf))) {
      const example = found.find((d) => fieldOf(d) === field) ?? "";
      const group = groups.get(`${unit} ${field}`);
      if (group === undefined) groups.set(`${unit} ${field}`, { count: 1, first: i, example });
      else {
        group.count++;
        if (size(i) < size(group.first)) Object.assign(group, { first: i, example });
      }
    }
  });
  console.table(rows);
  // The key that hides inputs differs per machine: a CI log could show what is hidden elsewhere.
  if (groups.size > 0 && process.env.CI === undefined) {
    console.log("Where the public inputs differ (expected -> actual), smallest input of each:");
    const sorted = [...groups].sort((a, b) => b[1].count - a[1].count).slice(0, 25);
    for (const [key, { count, first, example }] of sorted) {
      console.log(`  ${count} x ${key}\n      input ${first}: ${example}`);
    }
    console.log("Run with --show <input> for the arguments and both values.");
  }
  return bad;
}

async function selfTest(corpus: Corpus, reference: string): Promise<boolean> {
  const differs = (actual: Answers) =>
    corpus.inputs.flatMap(({ unit }, i) =>
      actual[i] !== undefined && mismatch(unit, corpus.expected[i], actual[i]).length > 0
        ? [unit]
        : [],
    );
  const same = differs(await answers(reference, corpus.file)).length;
  console.log(`TypeScript against itself: ${same} of ${corpus.inputs.length} differ (expected 0)`);
  const seen = await inTurn(SHARDS, FAULTS, async ([name, { units }]) => {
    const found: Answers = [];
    const side = `${reference}|${name}`;
    for (const [i, a] of await child(side, corpus.file, "0/4", units)) found[i] = a;
    const bad = differs(found);
    const missed = units.filter((unit) => UNITS.includes(unit) && !bad.includes(unit));
    console.log(
      missed.length === 0
        ? `seen in ${bad.length}: ${name}`
        : `NOT SEEN in ${missed.join(", ")}: ${name}`,
    );
    return missed.length === 0;
  });
  const work = mkdtempSync(join(tmpdir(), "wasm-parity-rules-"));
  try {
    const reached = await inTurn(SHARDS, OWN_RULES, async ([name, rule], n) => {
      const { unit, kind } = rule;
      const into = join(work, String(n));
      plantRule(referenceCore(), into, name);
      const found: Answers = [];
      const inputs = kind === undefined ? unit : `${unit}/${kind}`;
      for (const [i, a] of await child(`typescript|${into}`, corpus.file, "0/1", [inputs])) {
        // A copy that cannot run has noticed nothing.
        if (isValue(a)) found[i] = a;
      }
      const count = differs(found).length;
      // More than near ties could explain away.
      const enough = count > (kind === "reviewed" ? 0 : tiesAllowed(corpus.inputs, unit));
      console.log(`${enough ? "reached" : "NOT REACHED ENOUGH"}, ${count} differ: ${name}`);
      return enough;
    });
    return same === 0 && seen.every(Boolean) && reached.every(Boolean);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      unit: { type: "string", multiple: true },
      show: { type: "string" },
      "self-test": { type: "boolean", default: false },
      model: { type: "boolean", default: false },
      diff: { type: "boolean", default: false },
      port: { type: "string", default: join(ROOT, "packages/core-wasm") },
    },
  });
  const units = (values.unit ?? UNITS) as RenderUnit[];
  const unknown = units.filter((unit) => !UNITS.includes(unit));
  if (unknown.length > 0)
    throw new Error(`no such unit: ${unknown.join(", ")}. Units: ${UNITS.join(", ")}`);
  const reference = `typescript|${referenceCore()}`;
  const corpus = await corpusOf(reference);
  if (values["self-test"]) return (await selfTest(corpus, reference)) ? 0 : 1;
  const port = `rust|${values.port}`;

  if (values.show !== undefined) {
    const i = Number(values.show);
    const head = corpus.inputs[i];
    if (head === undefined || head.hidden)
      throw new Error(`input ${values.show} does not exist or is hidden`);
    const total = corpus.inputs.length;
    const [found] = await child(port, corpus.file, `${i}/${total}`);
    const actual = found?.[1];
    const expected = corpus.expected[i];
    const differ = mismatch(head.unit, expected, actual);
    const line = [...readLines(corpus.file)][i]!;
    console.log(
      JSON.stringify(
        {
          input: JSON.parse(line) as RenderInput,
          expected: parsed(expected),
          actual: parsed(actual),
          differ,
        },
        null,
        1,
      ),
    );
    return 0;
  }

  const actual = await answers(port, corpus.file, units);
  // A unit that is gone fails the run instead of being left out of it (TPL-2786).
  const absent = units.filter((unit) => {
    const own = corpus.inputs.flatMap((input, i) => (input.unit === unit ? [actual[i]] : []));
    return own.every((a) => a?.startsWith('{"missing":'));
  });
  if (absent.length > 0) throw new Error(`the port does not have ${absent.join(", ")}`);
  const ties = await nearTies(corpus, reference, actual);
  const bad = report(corpus, units, actual, ties);
  console.log(
    bad === 0
      ? ties.size === 0
        ? "All inputs match."
        : "All other inputs match."
      : `${bad} inputs differ.`,
  );
  return bad === 0 ? 0 : 1;
}

void main().then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
