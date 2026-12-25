// JSON lines of any size (#4257): a string cannot hold more than 512 MB, and the
// recorded pages of all models come near that.
import { closeSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { RenderInput } from "./units.ts";

export function writeLines(file: string, values: Iterable<unknown>): void {
  const lines = function* () {
    for (const value of values) yield JSON.stringify(value);
  };
  writeText(file, lines());
}

/** `writeLines` for values that are JSON already. */
export function writeText(file: string, lines: Iterable<string>): void {
  // Another run may read the file as soon as it is there.
  const partial = `${file}.${process.pid}`;
  const out = openSync(partial, "w", 0o600);
  let pending: string[] = [];
  const flush = () => {
    if (pending.length > 0) writeFileSync(out, `${pending.join("\n")}\n`);
    pending = [];
  };
  for (const line of lines) {
    pending.push(line);
    if (pending.length === 200) flush();
  }
  flush();
  closeSync(out);
  renameSync(partial, file);
}

/** The lines of a file, not parsed: a reader may want few of them. */
export function* readLines(file: string): Generator<string> {
  const bytes = readFileSync(file);
  for (let start = 0; start < bytes.length;) {
    const end = bytes.indexOf(10, start);
    yield bytes.toString("utf8", start, end);
    start = end + 1;
  }
}

/** What a line of a corpus begins with: all but the arguments, which may be large. */
export type Head = Pick<RenderInput, "unit" | "kind" | "hidden"> & {
  size: number;
};

/** `input` with its fields in the order `headOf` reads them. */
export const inputLine = ({ unit, kind, hidden, args }: RenderInput): RenderInput => ({
  unit,
  kind,
  hidden,
  args,
});

export function headOf(line: string): Head {
  const end = line.indexOf(',"args":');
  if (end === -1) throw new Error(`no input: ${line.slice(0, 100)}`);
  return {
    ...(JSON.parse(`${line.slice(0, end)}}`) as Omit<Head, "size">),
    size: line.length,
  };
}
