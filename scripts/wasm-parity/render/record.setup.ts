// Vitest setup file: writes down every distinct argument list a unit is called
// with. Loaded only by record.vitest.config.ts.
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll } from "vitest";
import { encode } from "./encode.ts";

const dir = process.env.KARASU_RECORD_DIR;
if (dir === undefined) throw new Error("KARASU_RECORD_DIR is not set");
const file = join(dir, `${process.pid}-${process.hrtime.bigint()}.jsonl`);
const seen = new Set<string>();
let pending: string[] = [];

function flush(): void {
  if (pending.length > 0) appendFileSync(file, `${pending.join("\n")}\n`);
  pending = [];
}

(globalThis as { __karasuRecord?: (unit: string, args: unknown[]) => void }).__karasuRecord = (
  unit,
  args,
) => {
  // Encoded before the call: the functions write onto what they are given.
  const line = JSON.stringify({ unit, args: args.map(encode) });
  const key = createHash("md5").update(line).digest("base64");
  if (seen.has(key)) return;
  seen.add(key);
  pending.push(line);
  if (pending.length >= 200) flush();
};
afterAll(flush);
