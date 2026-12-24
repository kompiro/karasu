// Vitest setup file: writes down every argument list the core tests hand to a
// lexer or a parser (#4257). Loaded only by record.vitest.config.ts.
import { afterAll } from "vitest";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { Lexer } from "../../packages/core/src/lexer/lexer.ts";
import { StyleLexer } from "../../packages/core/src/lexer/style-lexer.ts";
import { Parser } from "../../packages/core/src/parser/parser.ts";
import { StyleParser } from "../../packages/core/src/parser/style-parser.ts";
import type { Unit } from "./units.ts";

const dir = process.env.KARASU_RECORD_DIR;
if (dir === undefined) throw new Error("KARASU_RECORD_DIR is not set");
const file = join(dir, `${process.pid}-${process.hrtime.bigint()}.jsonl`);
const seen = new Set<string>();
let pending: string[] = [];

/**
 * A test file that lexes every code point does so in hundreds of thousands of
 * tiny sources. The first ones of a file are kept, so real short cases are
 * recorded; run.ts checks every code point itself.
 */
const TINY_PER_FILE = 1000;
let tiny = 0;
const isSweep = (source: string) =>
  source.length <= 6 && /[^\x20-\x7e\n\t]/.test(source) && ++tiny > TINY_PER_FILE;

function write(unit: Unit, args: unknown[]): void {
  if (typeof args[0] !== "string") return;
  const line = JSON.stringify({ unit, args: args.map((a) => a ?? null) });
  if (seen.has(line) || isSweep(args[0])) return;
  seen.add(line);
  pending.push(line);
  if (pending.length >= 500) flush();
}

function flush(): void {
  if (pending.length > 0) appendFileSync(file, `${pending.join("\n")}\n`);
  pending = [];
}

const parse = Parser.parse;
Parser.parse = (...args) => (write("krs-parser", args), parse.apply(Parser, args));
const parseStyle = StyleParser.parse;
StyleParser.parse = (...args) => (write("style-parser", args), parseStyle.apply(StyleParser, args));
for (const [unit, prototype, methods] of [
  ["krs-lexer", Lexer.prototype, ["tokenize", "tokenizeWithComments"]],
  ["style-lexer", StyleLexer.prototype, ["tokenize"]],
] as const) {
  for (const method of methods) {
    const target = prototype as unknown as Record<string, (this: { source: string }) => unknown>;
    const original = target[method];
    target[method] = function (this: { source: string }) {
      write(unit, [this.source]);
      return original.call(this);
    };
  }
}
afterAll(flush);
