/**
 * `entrypoint` has to keep pointing at the entry, not at the barrel.
 *
 * `packages/nest/src/worker.ts` exists because a Workers entry may export
 * only a default handler and bindable classes, while `index.ts` is the
 * package barrel and exports constants. Pointing `entrypoint` back at the barrel is
 * a one-word change that reads as tidying up, and its consequence is that the
 * Worker stops starting: workerd fails with `Incorrect type for map entry`
 * before any request is served.
 *
 * The check lives here rather than in `packages/nest` because that package
 * compiles with `types: []` on purpose and cannot read a file.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import config from "../../packages/nest/cloudflare.config.ts";

const root = join(import.meta.dirname, "../..");

describe("the nest Worker entry", () => {
  it("is what cloudflare.config.ts points at", () => {
    expect(config.worker?.entrypoint).toBe("src/worker.ts");
  });

  it("declares the CPU limit the pipeline needs", () => {
    // The free plan's 10ms killed a real run in 3 seconds of wall time. An
    // unset limit means the default, and the default is what killed it, so
    // the requirement is written down rather than left to be rediscovered.
    expect(config.worker?.limits?.cpuMs).toBeGreaterThan(10);
  });

  it("is a module whose exports the runtime will accept", () => {
    // Read rather than imported: this file runs in Node, and the entry pulls
    // in Workers globals. The rule is textual anyway -- a named export of
    // anything but a class is what breaks startup.
    const source = readFileSync(join(root, "packages/nest/src/worker.ts"), "utf8");
    const named = [...source.matchAll(/^export (?!default)(\w+)/gm)].map((match) => match[1]);
    expect(named.filter((keyword) => keyword !== "class")).toEqual([]);
    expect(source).toContain("export default {");
  });
});
