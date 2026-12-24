/* eslint-disable no-console -- CLI entry point; the comparison's report is the job */
// Compares the Rust port's parser with the TypeScript one (#4257).
//
//   pnpm wasm-parity                      every unit the port has
//   pnpm wasm-parity --unit krs-lexer     one unit; it must exist
//   pnpm wasm-parity --show 12345         expected and actual value of one public input
//   pnpm wasm-parity --self-test          the check itself: TypeScript against TypeScript
//                                         matches, and every planted fault is seen
//
// The TypeScript side is the commit in reference.txt, not the working tree, so
// neither a change to the parser nor to its tests moves the expected values.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { buildCorpus, hide } from "./corpus.ts";
import { FAULTS } from "./faults.ts";
import { differences, fieldOf } from "./normalize.ts";
import { PORTED, satisfied, UNITS, type Answer, type Input, type Unit } from "./units.ts";

const ROOT = join(import.meta.dirname, "../..");
const CACHE = process.env.KARASU_PARITY_CACHE ?? join(homedir(), ".cache/karasu-wasm-parity");
const REFERENCE = readFileSync(join(import.meta.dirname, "reference.txt"), "utf8").trim();
/** Node's default stack ends some 1,000-level inputs early; the expected values must not. */
const REFERENCE_STACK = "--stack-size=6000";
const SHARDS = Math.min(6, availableParallelism());
/** The Unicode version of the port's tables. Node brings the TypeScript side's. */
const UNICODE = "17.0";
/** How many mismatches are looked into. */
const SAMPLED = 300;

type Digests = Record<number, string | Answer>;

function must(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): string {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout.trim();
}

/** Builds `path` in a temporary directory first, so an interrupted run leaves no half of it. */
function cached(path: string, build: (into: string) => void): string {
  if (!existsSync(path)) {
    mkdirSync(CACHE, { recursive: true });
    const partial = mkdtempSync(join(CACHE, "partial-"));
    build(partial);
    renameSync(partial, path);
  }
  return path;
}

const hashOf = (...parts: string[]) =>
  createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 16);
const ownFile = (name: string) => readFileSync(join(import.meta.dirname, name), "utf8");

function referenceCore(): string {
  const dir = cached(join(CACHE, `reference-${REFERENCE}`), (into) => {
    const tar = join(into, "core.tar");
    must("git", [
      "archive",
      "-o",
      tar,
      REFERENCE,
      "packages/core/src",
      "packages/core/package.json",
    ]);
    must("tar", ["-xf", tar, "-C", into]);
    rmSync(tar);
  });
  return join(dir, "packages/core/src");
}

/** The arguments the core tests of this checkout pass to the parsers, recorded once per version of them. */
function recording(): string {
  if (must("git", ["status", "--porcelain", "packages/core/src"]) !== "") {
    throw new Error("packages/core/src has uncommitted changes: the recording is kept per commit.");
  }
  const tests = must("git", ["rev-parse", "HEAD:packages/core/src"]);
  const key = hashOf(tests, ownFile("record.setup.ts"), ownFile("record.vitest.config.ts"));
  return cached(join(CACHE, `recorded-${key}`), (into) => {
    console.log("Recording what the core tests parse (about 30 s, once per version of core)...");
    must(
      "pnpm",
      ["exec", "vitest", "run", "--config", join(import.meta.dirname, "record.vitest.config.ts")],
      {
        env: { ...process.env, KARASU_RECORD_DIR: into },
      },
    );
  });
}

function hiddenKey(): string {
  const file = join(CACHE, "hidden-key");
  mkdirSync(CACHE, { recursive: true });
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  return readFileSync(file, "utf8");
}

function child(
  side: string,
  corpusFile: string,
  selection: string,
  units = UNITS,
): Promise<Digests> {
  const dir = mkdtempSync(join(tmpdir(), "wasm-parity-"));
  const out = join(dir, "out.json");
  return new Promise((resolve, reject) => {
    const process_ = spawn(
      process.execPath,
      [
        ...stackOf(side),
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
      else resolve(JSON.parse(readFileSync(out, "utf8")) as Digests);
      rmSync(dir, { recursive: true, force: true });
    });
  });
}

const stackOf = (side: string) => (side.startsWith("typescript") ? [REFERENCE_STACK] : []);

async function digests(side: string, corpusFile: string, units = UNITS): Promise<Digests> {
  const shards = Array.from({ length: SHARDS }, (_, i) =>
    child(side, corpusFile, `${i}/${SHARDS}`, units),
  );
  return Object.assign({}, ...(await Promise.all(shards)));
}

interface Corpus {
  file: string;
  inputs: Input[];
}

function corpusOf(): Corpus {
  const work = mkdtempSync(join(tmpdir(), "wasm-parity-inputs-"));
  try {
    const drafts = buildCorpus({ root: ROOT, work, recorded: recording() });
    const inputs = hide(drafts, hiddenKey());
    const text = inputs.map((input) => JSON.stringify(input)).join("\n");
    const file = join(CACHE, `corpus-${hashOf(text)}.jsonl`);
    if (!existsSync(file)) writeFileSync(file, text, { mode: 0o600 });
    return { file, inputs };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function expectedOf(corpus: Corpus, reference: string): Promise<Digests> {
  const key = hashOf(
    corpus.file,
    REFERENCE,
    process.version,
    ownFile("normalize.ts"),
    ownFile("typescript-side.ts"),
    ownFile("child.ts"),
  );
  const file = join(CACHE, `expected-${key}.json`);
  if (!existsSync(file)) writeFileSync(file, JSON.stringify(await digests(reference, corpus.file)));
  const expected = JSON.parse(readFileSync(file, "utf8")) as Digests;
  const broken = corpus.inputs.findIndex((_, i) => typeof expected[i] !== "string");
  if (broken !== -1) {
    throw new Error(
      `the TypeScript side has no value for input ${broken}: ${JSON.stringify(expected[broken])}`,
    );
  }
  return expected;
}

/** Prints how many inputs match and where the public ones differ; returns the mismatch count. */
async function report(
  corpus: Corpus,
  units: readonly Unit[],
  expected: Digests,
  actual: Digests,
  reference: string,
  side: string,
): Promise<number> {
  const bad = corpus.inputs.flatMap((input, i) =>
    !units.includes(input.unit) || satisfied(expected[i], actual[i]) ? [] : [i],
  );
  const rows = new Map<
    string,
    {
      unit: string;
      kind: string;
      inputs: number;
      differ: number;
      hidden: number;
      "hidden differ": number;
    }
  >();
  const isBad = new Set(bad);
  corpus.inputs.forEach(({ unit, kind, hidden }, i) => {
    if (!units.includes(unit)) return;
    const key = `${unit} ${kind}`;
    const row = rows.get(key) ?? {
      unit,
      kind,
      inputs: 0,
      differ: 0,
      hidden: 0,
      "hidden differ": 0,
    };
    row[hidden ? "hidden" : "inputs"]++;
    if (isBad.has(i)) row[hidden ? "hidden differ" : "differ"]++;
    rows.set(key, row);
  });
  console.table([...rows.values()]);
  const length = (i: number) => corpus.inputs[i]?.args[0].length ?? 0;
  const sample = bad
    .filter((i) => !corpus.inputs[i]?.hidden)
    .sort((a, b) => length(a) - length(b))
    .slice(0, SAMPLED);
  // The key that hides inputs differs per machine: a CI log could show what is hidden elsewhere.
  if (sample.length > 0 && process.env.CI === undefined) {
    const [want, got] = await Promise.all(
      [reference, side].map((s) => child(s, corpus.file, `${sample.join(",")},`)),
    );
    const groups = new Map<string, { count: number; first: number; example: string }>();
    for (const i of sample) {
      const [e, a] = [want?.[i], got?.[i]] as [Answer, Answer];
      const found =
        "value" in e && "value" in a
          ? differences(e.value, a.value)
          : [`(no value): ${JSON.stringify(a).slice(0, 300)}`];
      for (const field of new Set(found.map(fieldOf))) {
        const key = `${corpus.inputs[i]?.unit} ${field}`;
        const group = groups.get(key) ?? {
          count: 0,
          first: i,
          example: found.find((d) => fieldOf(d) === field) ?? "",
        };
        group.count++;
        groups.set(key, group);
      }
    }
    console.log(
      `Where the ${sample.length} shortest public mismatches differ (expected -> actual):`,
    );
    for (const [key, { count, first, example }] of [...groups]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 25)) {
      console.log(
        `  ${count} x ${key}\n      input ${first}: ${JSON.stringify(corpus.inputs[first]?.args).slice(0, 200)}\n      ${example}`,
      );
    }
    console.log("Run with --show <input> for the whole input and both values.");
  }
  return bad.length;
}

async function selfTest(corpus: Corpus, expected: Digests, reference: string): Promise<boolean> {
  const same = await digests(reference, corpus.file);
  const differing = corpus.inputs.filter((input, i) => !satisfied(expected[i], same[i])).length;
  console.log(
    `TypeScript against itself: ${differing} of ${corpus.inputs.length} inputs differ (expected 0)`,
  );
  // A fault shows in thousands of inputs, so a part of them is enough to see it.
  const picked = corpus.inputs.flatMap(({ kind }, i) =>
    ["model", "code-points", "limits"].includes(kind) || i % 10 === 0 ? [i] : [],
  );
  const lines = readFileSync(corpus.file, "utf8").split("\n");
  const dir = mkdtempSync(join(tmpdir(), "wasm-parity-"));
  const file = join(dir, "corpus.jsonl");
  writeFileSync(file, picked.map((i) => lines[i]).join("\n"));
  try {
    const results = await Promise.all(
      Object.entries(FAULTS).map(async ([name, { units }]) => {
        const faulty = await child(`${reference}|${name}`, file, "0/1");
        const seen = new Set<Unit>();
        picked.forEach((i, at) => {
          const input = corpus.inputs[i];
          if (input && !satisfied(expected[i], faulty[at])) seen.add(input.unit);
        });
        const missed = units.filter((unit) => !seen.has(unit));
        console.log(
          `${missed.length === 0 ? "seen" : `NOT SEEN in ${missed.join(", ")}`}: ${name} (${units.join(", ")})`,
        );
        return missed.length === 0;
      }),
    );
    return differing === 0 && results.every(Boolean);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      unit: { type: "string", multiple: true },
      show: { type: "string" },
      "self-test": { type: "boolean", default: false },
      port: { type: "string", default: join(ROOT, "packages/core-wasm") },
    },
  });
  if (process.versions.unicode !== UNICODE) {
    throw new Error(
      `Node ${process.version} has Unicode ${process.versions.unicode}, not ${UNICODE}`,
    );
  }
  const named = (values.unit ?? []) as Unit[];
  const unknown = named.filter((unit) => !UNITS.includes(unit));
  if (unknown.length > 0)
    throw new Error(`no such unit: ${unknown.join(", ")}. Units: ${UNITS.join(", ")}`);
  const reference = `typescript|${referenceCore()}`;
  const port = `rust|${values.port}`;
  const corpus = corpusOf();

  if (values.show !== undefined) {
    const i = Number(values.show);
    const input = corpus.inputs[i];
    if (input === undefined || input.hidden)
      throw new Error(`input ${values.show} does not exist or is hidden`);
    const [want, got] = await Promise.all(
      [reference, port].map((s) => child(s, corpus.file, `${i},`)),
    );
    console.log(JSON.stringify({ input, expected: want?.[i], actual: got?.[i] }, null, 1));
    return 0;
  }

  const expected = await expectedOf(corpus, reference);
  if (values["self-test"]) return (await selfTest(corpus, expected, reference)) ? 0 : 1;
  if (!existsSync(join(values.port, "parity/side.ts"))) {
    console.log("The port has no parity/side.ts yet: nothing to compare.");
    return named.length + PORTED.length > 0 ? 1 : 0;
  }
  const actual = await digests(port, corpus.file, named.length > 0 ? named : UNITS);
  // A unit counts as absent only when the port leaves all of it out.
  const absent = (named.length > 0 ? named : UNITS).filter((unit) =>
    corpus.inputs.every(
      (input, i) =>
        input.unit !== unit || (typeof actual[i] === "object" && "missing" in actual[i]),
    ),
  );
  console.log(`Not ported yet: ${absent.join(", ") || "none"}`);
  const missing = [...named, ...PORTED].filter((unit) => absent.includes(unit));
  if (missing.length > 0) throw new Error(`the port does not have ${missing.join(", ")}`);
  const chosen = (named.length > 0 ? named : UNITS).filter((unit) => !absent.includes(unit));
  if (chosen.length === 0) return 0;
  const bad = await report(corpus, chosen, expected, actual, reference, port);
  console.log(bad === 0 ? "All inputs match." : `${bad} inputs differ.`);
  return bad === 0 ? 0 : 1;
}

void main().then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
