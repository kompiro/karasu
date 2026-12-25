// JSON lines of any size (#4257): a string cannot hold more than 512 MB, and the
// recorded pages of all models come near that.
import {
  closeSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";

export function writeLines(file: string, values: Iterable<unknown>): void {
  // Another run may read the file as soon as it is there.
  const partial = `${file}.${process.pid}`;
  const out = openSync(partial, "w", 0o600);
  let pending: string[] = [];
  const flush = () => {
    if (pending.length > 0) writeFileSync(out, `${pending.join("\n")}\n`);
    pending = [];
  };
  for (const value of values) {
    pending.push(JSON.stringify(value));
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
