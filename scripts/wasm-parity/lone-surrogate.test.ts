// What the loader hands to the drawing is JSON; half of a surrogate pair in it must
// not stop the drawing (#4257).
import { expect, it } from "vitest";
import { renderTeamDependencyGraph } from "../../packages/core-wasm/src/index.js";

const draw = (label: string) =>
  String(
    renderTeamDependencyGraph({
      teams: [{ id: "a", label, path: "org.a" }],
      dependencies: [],
      unowned: [],
      overlaps: [],
    }),
  );

it("half of a surrogate pair is drawn as U+FFFD", () => {
  for (const half of ["\ud800", "\udbff", "\udc00", "\udfff"]) {
    expect(draw(`x${half}y`)).toBe(draw("x\ufffdy"));
    // After a backslash of the text, which is two in the JSON.
    expect(draw(`x\\${half}y`)).toBe(draw("x\\\ufffdy"));
  }
  expect(draw("x\ud800y")).toMatch(/x\ufffdy/);
});

it("a whole pair, and the text of an escape, stay", () => {
  expect(draw("\ud83d\udc26 \ud800")).toMatch(/\u{1f426} \ufffd/u);
  // With a lone half beside it, so that the text is rewritten at all.
  for (const text of ["\\ud800", "\\\\ud800"]) {
    expect(draw(`${text} \ud800`)).toContain(`${text} \ufffd`);
    expect(draw(text)).toContain(text);
  }
});
