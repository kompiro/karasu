import { readFileSync, readdirSync } from "node:fs";
import { dirname, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { Lexer } from "../lexer/lexer.js";
import { Parser } from "../parser/parser.js";
import { TokenType } from "../types/tokens.js";
import type { Diagnostic } from "../types/ast.js";
import { ImportResolver } from "./import-resolver.js";
import { InMemoryFileSystemProvider } from "./in-memory-provider.js";

// Import line order over every shipped example (#4048, TPL-4048).
//
// `import-arrival.test.ts` combines import forms in both orders over a table of
// forms kept by hand. This file takes the forms the examples actually use: every
// shipped `.krs` file with two or more import statements is resolved with its
// statements in every order, and each order has to give the same verdict on
// whether something collides, and, where nothing does, the same nodes (counted
// with duplicates) and the same diagnostics (code and id). A new example joins
// the day it is added; the last test checks the corpus still has an entry whose
// imports bring the same node from two files, where the order could matter.

const EXAMPLES = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../examples");

const COLLISIONS = new Set(["duplicate-node-in-system", "duplicate-node-id-parent"]);

type Files = Map<string, string>;

interface Outcome {
  collides: boolean;
  /** A key per node (path, kind) and per edge (path, ends), sorted, duplicates kept. */
  nodes: string[];
  /** `code id`, once each, sorted. */
  diagnostics: string[];
  /** Each node's key and the file that brought it. */
  arrivals: { node: string; file: string }[];
}

function walk(dir: string, out: string[]): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

/** One string per list of parts: a quoted id may hold any separator, so none is used. */
const keyOf = (...parts: (string | readonly string[])[]) => JSON.stringify(parts);

/** The id a diagnostic is about. */
function subject({ params }: Diagnostic): string {
  const p = (params ?? {}) as Record<string, unknown>;
  return String(p.leafId ?? p.nodeId ?? p.blockId ?? p.serviceId ?? p.id ?? "");
}

/**
 * Every node of the resolved model, whatever array holds it (logical nodes,
 * infra leaves, deploy units, teams), and every edge, under the ids above it.
 */
function collect(value: unknown, above: string[], out: Outcome): void {
  if (Array.isArray(value)) {
    for (const item of value) collect(item, above, out);
    return;
  }
  if (value === null || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  let path = above;
  if (typeof record.id === "string") {
    path = [...above, record.id];
    const kind = typeof record.kind === "string" ? record.kind : "?";
    const node = keyOf(path, kind);
    out.nodes.push(node);
    const loc = record.loc as { file?: string } | undefined;
    out.arrivals.push({ node, file: loc?.file ?? "?" });
  } else if (typeof record.from === "string" && typeof record.to === "string") {
    out.nodes.push(keyOf(above, record.from, record.to));
  }
  for (const [key, child] of Object.entries(record)) {
    if (key !== "loc" && key !== "nodeImports" && key !== "styleImports") collect(child, path, out);
  }
}

async function resolveWith(files: Files, entry: string, source: string): Promise<Outcome> {
  const fs = new InMemoryFileSystemProvider();
  for (const [name, text] of files) await fs.writeFile(name, name === entry ? source : text);
  const { krsFile, diagnostics } = await new ImportResolver(fs).resolve(entry);
  const out: Outcome = {
    collides: diagnostics.some((d) => COLLISIONS.has(d.code)),
    nodes: [],
    diagnostics: [...new Set(diagnostics.map((d) => `${d.code} ${subject(d)}`))].sort(),
    arrivals: [],
  };
  collect(krsFile, [], out);
  out.nodes.sort();
  return out;
}

/** Every order of `0..n-1`. */
function permutations(n: number): number[][] {
  if (n === 0) return [[]];
  return permutations(n - 1).flatMap((rest) =>
    Array.from({ length: n }, (_, at) => [...rest.slice(0, at), n - 1, ...rest.slice(at)]),
  );
}

/** Above this many imports, every order is too many to resolve (6! = 720). */
const MAX_FULL_PERMUTATION = 5;

/**
 * The orders to resolve `n` imports in: all of them up to
 * `MAX_FULL_PERMUTATION`, and above it every rotation plus every swap of two
 * statements, so each statement still comes first once and each pair is
 * tried both ways round.
 */
function orders(n: number): number[][] {
  if (n <= MAX_FULL_PERMUTATION) return permutations(n);
  const identity = Array.from({ length: n }, (_, i) => i);
  const rotations = identity.map((_, by) => [...identity.slice(by), ...identity.slice(0, by)]);
  const swaps = identity.flatMap((a) =>
    identity.slice(a + 1).map((b) => {
      const order = [...identity];
      [order[a], order[b]] = [order[b], order[a]];
      return order;
    }),
  );
  return [...rotations, ...swaps];
}

interface Entry {
  name: string;
  source: string;
  /** Each import statement's `[start, end)` offsets in `source`, in source order. */
  spans: [number, number][];
  /** The file each statement imports, resolved against `name`, in the same order as `spans`. */
  targets: string[];
}

/** `source` with the statement texts put back in `order`, each at the next statement's place. */
function reorder({ source, spans }: Entry, order: readonly number[]): string {
  const texts = spans.map(([s, e]) => source.slice(s, e));
  let out = source;
  for (let i = spans.length - 1; i >= 0; i--) {
    const [s, e] = spans[i];
    out = out.slice(0, s) + texts[order[i]] + out.slice(e);
  }
  return out;
}

/** `source` with only statement `keep` left; the others are blanked to keep every line where it was. */
function only({ source, spans }: Entry, keep: number): string {
  let out = source;
  for (let i = spans.length - 1; i >= 0; i--) {
    if (i === keep) continue;
    const [s, e] = spans[i];
    out = out.slice(0, s) + out.slice(s, e).replace(/[^\n]/g, " ") + out.slice(e);
  }
  return out;
}

const files: Files = new Map();
const entries: Entry[] = [];

beforeAll(() => {
  for (const file of walk(EXAMPLES, []).sort()) {
    files.set(`/${relative(EXAMPLES, file)}`, readFileSync(file, "utf8"));
  }
  for (const [name, source] of files) {
    if (!name.endsWith(".krs")) continue;
    const { nodeImports } = Parser.parse(source).value;
    if (nodeImports.length < 2) continue;
    // A statement's range ends before its path, so it runs to the path's
    // string token: the first one after the statement starts.
    const strings = new Lexer(source)
      .tokenize()
      .filter((t) => t.type === TokenType.StringLiteral && t.end);
    const spans = nodeImports.map(({ loc, path }): [number, number] => {
      const token = strings.find((t) => t.loc.offset > loc.start.offset && t.value === path);
      if (!token?.end) throw new Error(`${name}: no path token for import "${path}"`);
      return [loc.start.offset, token.end.offset];
    });
    // Fail loud on a span that is not one whole statement: swapping a part of
    // one would test something other than line order.
    for (const [s, e] of spans) {
      const text = source.slice(s, e);
      if (!/^import\b[\s\S]*"[^"]*"$/.test(text)) {
        throw new Error(`${name}: import statement span is not a whole statement: ${text}`);
      }
    }
    const targets = nodeImports.map(({ path }) => posix.resolve(posix.dirname(name), path));
    entries.push({ name, source, spans, targets });
  }
});

describe("every example with two or more imports", () => {
  it("gives the same collision verdict, nodes and diagnostics in every import order", async () => {
    const differ: string[] = [];
    for (const entry of entries) {
      const tried = orders(entry.spans.length);
      const outcomes = await Promise.all(
        tried.map((order) => resolveWith(files, entry.name, reorder(entry, order))),
      );
      const [first] = outcomes;
      for (const [i, outcome] of outcomes.entries()) {
        const same = outcome.collides
          ? first.collides
          : !first.collides &&
            outcome.nodes.join("\n") === first.nodes.join("\n") &&
            outcome.diagnostics.join("\n") === first.diagnostics.join("\n");
        if (!same) differ.push(`${entry.name} order ${tried[i].join(",")}`);
      }
    }
    expect(differ).toEqual([]);
  });
});

describe("the corpus", () => {
  it("keeps ids that hold a separator apart in the keys", () => {
    const nodesOf = (value: unknown) => {
      const out: Outcome = { collides: false, nodes: [], diagnostics: [], arrivals: [] };
      collect(value, [], out);
      return out.nodes;
    };
    const service = { kind: "service" };
    expect(nodesOf({ id: "a", items: [{ id: "b", ...service }] })[1]).not.toBe(
      nodesOf({ id: "a.b", ...service })[0],
    );
    expect(nodesOf({ from: "a->b", to: "c" })).not.toEqual(nodesOf({ from: "a", to: "b->c" }));
  });

  it("has an entry whose imports bring the same node from two files", async () => {
    expect(entries.length).toBeGreaterThan(0);
    const meeting: string[] = [];
    for (const entry of entries) {
      const brought = await Promise.all(
        entry.spans.map(async (_, i) => {
          const { arrivals } = await resolveWith(files, entry.name, only(entry, i));
          return new Set(
            arrivals.filter(({ file }) => file !== entry.name).map(({ node }) => node),
          );
        }),
      );
      // Two statements that import the same file are not two files meeting, so
      // a node counts only when it arrives through two different targets.
      const from = new Map<string, Set<string>>();
      for (const [i, set] of brought.entries()) {
        for (const node of set) {
          const targets = from.get(node) ?? new Set<string>();
          targets.add(entry.targets[i]);
          from.set(node, targets);
        }
      }
      for (const [node, targets] of from) {
        if (targets.size > 1) meeting.push(`${entry.name}: ${node}`);
      }
    }
    expect(meeting.length).toBeGreaterThan(0);
  });
});
