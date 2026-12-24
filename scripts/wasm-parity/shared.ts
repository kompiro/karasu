// What the two comparisons share (#4257): the cache, the TypeScript core they
// take the expected values from, and the key that picks the hidden inputs.
import { spawnSync } from "node:child_process";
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
import { homedir } from "node:os";
import { join } from "node:path";

export const ROOT = join(import.meta.dirname, "../..");
export const CACHE =
  process.env.KARASU_PARITY_CACHE ?? join(homedir(), ".cache/karasu-wasm-parity");
export const REFERENCE = readFileSync(join(import.meta.dirname, "reference.txt"), "utf8").trim();

export function must(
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
export function cached(path: string, build: (into: string) => void): string {
  if (!existsSync(path)) {
    mkdirSync(CACHE, { recursive: true });
    const partial = mkdtempSync(join(CACHE, "partial-"));
    build(partial);
    renameSync(partial, path);
  }
  return path;
}

export const hashOf = (...parts: string[]) =>
  createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 16);

export function referenceCore(): string {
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

export function hiddenKey(): string {
  const file = join(CACHE, "hidden-key");
  mkdirSync(CACHE, { recursive: true });
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  return readFileSync(file, "utf8");
}

/** `work` on every item, no more than `atOnce` at a time: each may hold all its answers. */
export async function inTurn<T, R>(
  atOnce: number,
  items: readonly T[],
  work: (item: T, i: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  const left = items.entries();
  const next = async (): Promise<void> => {
    for (const [i, item] of left) out[i] = await work(item, i);
  };
  await Promise.all(Array.from({ length: atOnce }, next));
  return out;
}
