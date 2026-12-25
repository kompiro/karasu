/* eslint-disable no-console -- CLI entry point; its report is the job */
// Which rules of the TypeScript source the inputs of a unit reach (#4257): changes one
// condition at a time and counts how many inputs answer differently.
//
//   pnpm wasm-parity:mutants --unit styles          the rules of one unit
//   pnpm wasm-parity:mutants --unit styles --all    those that are noticed too
//
// All changes stand in one copy of the source, each behind a switch, so that the core
// is loaded once per process. An input only meets the changes it runs over.
import { spawn } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parse } from "@babel/parser";
import { CACHE, referenceCore, ROOT } from "../shared.ts";
import { loadSide } from "./child.ts";
import { decode, encode } from "./encode.ts";
import { headOf, readLines, writeLines, writeText } from "./lines.ts";
import type { RenderInput, RenderUnit } from "./units.ts";

/** The files whose rules a unit has to reach. */
const FILES: Partial<Record<RenderUnit, string[]>> = {
  "system-pages": [
    ...["view-extract", "view-slice", "anchored-edges", "derived-edges", "edge-key"].map(view),
    ...["ghost-synthesis", "resource-promotion", "view-path", "unassigned-system"].map(view),
    ...["edge-target", "resource-entity", "canonical-id"].map(resolver),
    "spec/infra-index.ts",
    view("entity-relations"),
  ],
  "entity-pages": [view("entity-relations")],
  "deploy-pages": [view("deploy-view-extract")],
  "org-pages": [view("org-view-extract")],
  tables: [
    ...["crud-matrix-extract", "team-dependency-extract"].map(view),
    resolver("edge-endpoint"),
  ],
  styles: [
    ...["style-resolver", "org-nodes", "variant-rules"].map(resolver),
    "style/cascade.ts",
    "builtins/display-mode-sheets.ts",
  ],
  compile: [
    ...["compile", "client-storage-metadata", "deploy-node-metadata"].map((n) => `compile/${n}.ts`),
    ...["facet-overlay", "facet-overview", "group-labels"].map(renderer),
    "legend/usage.ts",
  ],
  bundle: ["drill-down-svg", "all-layers-svg", "drill-down-plan", "anchor-owner"]
    .concat("org-drill", "system-anchor-paths")
    .map(renderer),
  diff: ["diff/view-diff", "diff/deploy-view-diff", "diff/org-view-diff", "diff/diff-state-maps"]
    .concat("compile/compile-diff", "compile/diff-team-sides")
    .map((name) => `${name}.ts`),
};
function view(name: string): string {
  return `view/${name}.ts`;
}
function resolver(name: string): string {
  return `resolver/${name}.ts`;
}
function renderer(name: string): string {
  return `renderer/${name}.ts`;
}

interface Mutant {
  file: string;
  line: number;
  from: string;
  to: string;
}

const SWAPS: Partial<Record<string, string>> = {
  ...{ "===": "!==", "!==": "===", "&&": "||", "||": "&&" },
  ...{ ">": ">=", "<": "<=", ">=": ">", "<=": "<", "+": "-", "-": "+" },
};

/** A node of the syntax tree: only what is read here. */
interface Syntax {
  type: string;
  start: number;
  end: number;
  [field: string]: unknown;
}
const isSyntax = (value: unknown): value is Syntax =>
  typeof value === "object" && value !== null && typeof (value as Syntax).type === "string";
const COMMENTS = ["leadingComments", "trailingComments", "innerComments", "loc", "extra"];
const childrenOf = (node: Syntax): Syntax[] =>
  Object.entries(node)
    .flatMap(([field, value]) => (COMMENTS.includes(field) ? [] : [value].flat()))
    .filter(isSyntax)
    .sort((a, b) => a.start - b.start);
/** Types: nothing in them runs. */
const isType = ({ type }: Syntax) =>
  (type.startsWith("TS") && !/^TS(As|Satisfies|NonNull)Expression$/.test(type)) ||
  /^(Import|ExportAll)Declaration$/.test(type);

/** Adds the changes of one file to `mutants` and returns the file with all of them in it. */
function withSwitches(file: string, source: string, mutants: Mutant[]): string {
  const tree = parse(source, { sourceType: "module", plugins: ["typescript"] });
  const textOf = (node: unknown) => source.slice((node as Syntax).start, (node as Syntax).end);
  const put = (node: Syntax, to: string, own: string, from = textOf(node)): string => {
    const line = source.slice(0, node.start).split("\n").length;
    const n = mutants.push({ file, line, from, to }) - 1;
    return `((globalThis as any).__mutant(${n}) ? (${to}) as any : (${own}))`;
  };
  /** The text of `node` with the changes below it. */
  const inner = (node: Syntax): string => {
    let out = "";
    let at = node.start;
    for (const child of childrenOf(node)) {
      // The name in `{ name }` stands for both the key and the value.
      if (child.start < at) continue;
      out += source.slice(at, child.start) + write(child);
      at = child.end;
    }
    return out + source.slice(at, node.end);
  };
  const write = (node: Syntax): string => {
    const text = textOf(node);
    if (isType(node)) return text;
    const { type, operator } = node;
    const part = (field: string) => node[field] as Syntax;
    if (type === "ExportNamedDeclaration" && !node.declaration) return text;
    // A loop that never ends would not come back.
    if (type === "WhileStatement" || type === "ForStatement") {
      return source.slice(node.start, part("body").start) + write(part("body"));
    }
    if (type === "IfStatement") {
      const condition = put(part("test"), "false", write(part("test")));
      const otherwise = node.alternate ? ` else ${write(part("alternate"))}` : "";
      return `if ${condition} ${write(part("consequent"))}${otherwise}`;
    }
    const own = inner(node);
    if (type === "ConditionalExpression") return put(node, textOf(node.alternate), own);
    if (type === "SpreadElement") {
      const none = node.inObject ? "{}" : "[]";
      return `...${put(part("argument"), none, own.slice(3), text)}`;
    }
    if (type === "BooleanLiteral") return put(node, String(!node.value), own);
    if (type === "NumericLiteral") return put(node, `${text} + 1`, own);
    if (type === "UnaryExpression" && operator === "!") {
      return put(node, textOf(node.argument), own);
    }
    if (type === "CallExpression" && part("callee").type === "MemberExpression") {
      const { property, object } = part("callee");
      if (["filter", "sort", "reverse"].includes(textOf(property))) {
        return put(node, textOf(object), own);
      }
    }
    if (type === "BinaryExpression" || type === "LogicalExpression") {
      const [left, right] = [part("left"), part("right")];
      const swap = SWAPS[String(operator)];
      const isText = [left, right].some(({ type: t }) => /^(String|Template)Literal$/.test(t));
      if (operator === "??") return put(node, textOf(right), own);
      if (swap === undefined || (swap === "-" && isText)) return own;
      return put(node, `${textOf(left)} ${swap} ${textOf(right)}`, own);
    }
    return own;
  };
  const program = tree.program as unknown as Syntax;
  markSpreads(program);
  return source.slice(0, program.start) + inner(program) + source.slice(program.end);
}

/** Tells a spread in an object from one in a list. */
function markSpreads(node: Syntax): void {
  for (const child of childrenOf(node)) {
    if (child.type === "SpreadElement") child.inObject = node.type === "ObjectExpression";
    markSpreads(child);
  }
}

/** For each change, the smallest inputs that run over it; more would tell little more. */
const INPUTS = 60;

/** One process: which changes some input of its share answers differently for. */
async function work(unit: RenderUnit, corpus: string, share: string, out: string): Promise<void> {
  const mutants: Mutant[] = [];
  const state = globalThis as { __mutant?: (n: number) => boolean };
  let active = -1;
  let met = new Set<number>();
  state.__mutant = (n) => {
    met.add(n);
    return n === active;
  };
  // With its package.json, which says what kind of modules these are.
  cpSync(join(referenceCore(), ".."), `${out}.core`, { recursive: true });
  const core = join(`${out}.core`, "src");
  for (const file of FILES[unit] ?? []) {
    const path = join(core, file);
    writeFileSync(path, withSwitches(file, readFileSync(path, "utf8"), mutants));
  }
  const run = (await loadSide(`typescript|${core}`))[unit]!;
  // What runs while the modules load runs for every input.
  const always = met;
  const [part = 0, parts = 1] = share.split("/").map(Number);
  const answer = (args: unknown): string => {
    try {
      return JSON.stringify(encode(run(decode(args) as unknown[])));
    } catch (error) {
      return String(error);
    }
  };
  const inputs = [...readLines(corpus)]
    .filter((_, i) => i % parts === part)
    .sort((a, b) => a.length - b.length)
    .map((line) => (JSON.parse(line) as RenderInput).args);
  const answers: string[] = [];
  const over = new Map<number, number[]>();
  inputs.forEach((args, i) => {
    met = new Set();
    answers.push(answer(args));
    for (const n of met) over.set(n, [...(over.get(n) ?? []), i]);
  });
  // Every change would go unnoticed.
  if (answers.every((text) => !text.startsWith("{") && !text.startsWith("[")))
    throw new Error(`${unit} answers nothing: ${answers[0]}`);
  const found = mutants.map((mutant, n) => {
    const own = over.get(n) ?? [];
    active = n;
    // Small ones first, and some of the others: a rule may need a rich model.
    const step = Math.max(1, Math.floor(own.length / INPUTS));
    const tried = [...own.slice(0, INPUTS / 2), ...own.filter((_, i) => i % step === 0)];
    const noticed = tried.some((i) => answer(inputs[i]) !== answers[i]);
    active = -1;
    return { ...mutant, met: own.length, atLoad: always.has(n), noticed };
  });
  writeLines(out, found);
}

type Found = Mutant & { met: number; atLoad: boolean; noticed: boolean };

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      unit: { type: "string" },
      corpus: { type: "string" },
      share: { type: "string" },
      out: { type: "string" },
      all: { type: "boolean", default: false },
    },
  });
  const unit = values.unit as RenderUnit;
  if (FILES[unit] === undefined) throw new Error(`--unit: one of ${Object.keys(FILES).join(", ")}`);
  if (values.share) return work(unit, values.corpus!, values.share, values.out!);

  const dir = mkdtempSync(join(tmpdir(), "wasm-parity-mutants-"));
  try {
    const own = join(dir, "own.jsonl");
    const lines = [...readLines(values.corpus ?? corpusFile(unit))].filter(
      (line) => headOf(line).unit === unit,
    );
    if (lines.length === 0) throw new Error(`no input of ${unit}`);
    writeText(own, lines);
    const shares = Math.min(8, availableParallelism(), lines.length);
    const parts = await Promise.all(
      Array.from({ length: shares }, (_, i) => {
        const out = join(dir, `${i}.jsonl`);
        const args = ["--unit", unit, "--corpus", own, "--share", `${i}/${shares}`, "--out", out];
        return new Promise<Found[]>((resolve, reject) => {
          spawn(process.execPath, ["--import", "tsx", import.meta.filename, ...args], {
            cwd: ROOT,
            stdio: "inherit",
          }).on("exit", (code) =>
            code === 0
              ? resolve([...readLines(out)].map((line) => JSON.parse(line) as Found))
              : reject(new Error(`share ${i} ended with ${code}`)),
          );
        });
      }),
    );
    const all = parts[0]!.map((mutant, n) => ({
      ...mutant,
      met: parts.reduce((sum, part) => sum + part[n]!.met, 0),
      noticed: parts.some((part) => part[n]!.noticed),
    }));
    const unnoticed = all.filter((mutant) => !mutant.noticed);
    for (const m of values.all ? all : unnoticed) {
      const text = (code: string) => code.replace(/\s+/g, " ").slice(0, 110);
      const state = m.noticed
        ? "noticed"
        : m.met > 0
          ? `met ${m.met}`
          : m.atLoad
            ? "load"
            : "never";
      console.log(`${state}\t${m.file}:${m.line}\t${text(m.from)}\t=> ${text(m.to)}`);
    }
    console.log(`${unit}: ${all.length - unnoticed.length} of ${all.length} changes noticed`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The inputs the last comparison of the models was run with. */
function corpusFile(unit: RenderUnit): string {
  const family = unit === "diff" ? "diff" : "model";
  const files = readdirSync(CACHE)
    .filter((name) => name.startsWith(`corpus-${family}-`))
    .map((name) => join(CACHE, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (files[0] === undefined) throw new Error(`run "pnpm wasm-parity:${family}" first`);
  return files[0];
}

void main();
