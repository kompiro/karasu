// Vitest setup file: writes down every distinct argument list a unit is called
// with. Loaded only by record.vitest.config.ts.
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, expect } from "vitest";
import * as ports from "../../../packages/core/src/renderer/port-frame.ts";
import "../../../packages/core/src/renderer/shapes.ts";
import * as registry from "../../../packages/core/src/shapes/shape-registry.ts";
import { resolveStyles } from "../../../packages/core/src/resolver/style-resolver.ts";
import { corePartsOf } from "./core-parts.ts";
import { encode } from "./encode.ts";
import { CHANGES } from "./reviewed-changes.ts";
import { REVIEWED, WHOLE } from "./reviewed-now.ts";
import { FAMILIES, RENDER_UNITS, type RenderUnit } from "./units.ts";

const dir = process.env.KARASU_RECORD_DIR;
if (dir === undefined) throw new Error("KARASU_RECORD_DIR is not set");
const file = join(dir, `${process.pid}-${process.hrtime.bigint()}.jsonl`);
/** The models are drawn by one file each part, and none of their bundles is like another. */
const MODELS = /models-\d\.record\.ts$/.test(expect.getState().testPath ?? "");
const WHOLE_UNITS = [...FAMILIES.model!, ...FAMILIES.diff!];
const seen = new Set<string>();
const calls = new Map<RenderUnit, number>();
let pending: string[] = [];

function flush(): void {
  if (pending.length > 0) appendFileSync(file, `${pending.join("\n")}\n`);
  pending = [];
}

const core = corePartsOf(ports, registry, resolveStyles);

/** Called before the function runs; what it returns is called once that is over. */
function record(unit: RenderUnit, args: unknown[], name: string): (() => void) | undefined {
  if (WHOLE.only && !WHOLE_UNITS.includes(unit)) return undefined;
  const { also, alsoOften, often, ...own } = RENDER_UNITS[unit];
  const other = also?.find((source) => source.name === name);
  const reviewed = REVIEWED.size > 0;
  const isModel = MODELS && (alsoOften === true || WHOLE.only);
  if (often !== undefined && (alsoOften || !other) && !reviewed && !isModel) {
    const nth = (calls.get(unit) ?? 0) + 1;
    calls.set(unit, nth);
    if (nth % Math.ceil(nth / often) !== 0) return undefined;
  }
  const { capture } = other ?? own;
  if (unit === "render" && name === "render") {
    for (const drawn of REVIEWED) CHANGES[drawn]?.(args as never);
  }
  const captured = capture ? capture(args, core) : { args, finish: undefined };
  if (captured === undefined) return undefined;
  // Encoded before the call: the functions write onto what they are given.
  const before = captured.args.map(encode);
  return () => {
    const after = captured.finish?.().map(encode) ?? [];
    const line = JSON.stringify({
      unit,
      args: [...before, ...after],
      ...(reviewed && { reviewed }),
    });
    const key = createHash("md5").update(line).digest("base64");
    if (seen.has(key)) return;
    seen.add(key);
    pending.push(line);
    if (pending.length >= 200) flush();
  };
}
(globalThis as { __karasuRecord?: typeof record }).__karasuRecord = record;
afterAll(flush);
