import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

// The README is what npm shows for this package, and nothing compiles a fence
// in it: its sample once read a field the result types do not have (#3434).
// `fixtures/readme-usage.ts` is the same code as a module, so `pnpm typecheck`
// checks it against the current exports; this file keeps the two equal and runs it.

const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

const fences = [...read("../README.md").matchAll(/^```ts\n([\s\S]*?)^```$/gm)].map((m) => m[1]);

describe("packages/core README usage sample (#3434)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is the module the typecheck covers", () => {
    const [directive, ...code] = read("./fixtures/readme-usage.ts").split("\n");
    expect(directive).toMatch(/^\/\* eslint-disable no-console /);
    expect(fences).toEqual([code.join("\n")]);
  });

  it("runs, and prints the view, its diagnostics, the tree and the bundle", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await import("./fixtures/readme-usage.js");

    const printed = log.mock.calls.map(([value]) => value as unknown);
    expect(printed).toEqual([
      expect.stringMatching(/^<svg/),
      [],
      [expect.objectContaining({ kind: "system", id: "Shop" })],
      expect.stringMatching(/^<svg/),
    ]);
  });
});
