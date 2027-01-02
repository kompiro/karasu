import { describe, expect, it } from "vitest";
import { keptDocuments } from "./kept-documents.js";

const A = "/serve?/a.md";
const mirror = (model: string, ...documents: string[]) =>
  new Map([["/serve?/index.krs", model], ...documents.map((path) => [path, path] as const)]);
const VALID = 'system S { link "./a.md" }';

describe("keptDocuments (#4480)", () => {
  it.each([
    ["an unclosed string hides its link", 'system S { label "abc\n link "./a.md" }', [A]],
    ["the parser gives up on the model", "domain A { ".repeat(20_000), [A]],
    ["a valid model links to it no more", "system S {}", []],
    ["it is gone, and a valid model links to it", VALID, []],
    ["it is gone, and a broken model links to it", `${VALID} system {`, []],
  ])("when %s", (_case, model, kept) => {
    expect([...keptDocuments(mirror(model), mirror(VALID, A)).keys()]).toEqual(kept);
  });

  it("keeps it over a second broken save, and nothing of the models", () => {
    const broken = 'system S { label "abc';
    expect([...keptDocuments(mirror(broken), mirror(broken, A)).keys()]).toEqual([A]);
    expect(keptDocuments(new Map(), mirror(broken)).size).toBe(0);
  });
});
