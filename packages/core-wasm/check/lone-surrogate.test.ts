// What the loader hands to the drawing is JSON; half of a surrogate pair in it must
// not stop the drawing (#4257).
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderTeamDependencyGraph } from "../src/index.js";

const draw = (label: string) =>
  String(
    renderTeamDependencyGraph({
      teams: [{ id: "a", label, path: "org.a" }],
      dependencies: [],
      unowned: [],
      overlaps: [],
    }),
  );

test("half of a surrogate pair is drawn as U+FFFD", () => {
  for (const half of ["\ud800", "\udbff", "\udc00", "\udfff"]) {
    assert.equal(draw(`x${half}y`), draw("x\ufffdy"));
    // After a backslash of the text, which is two in the JSON.
    assert.equal(draw(`x\\${half}y`), draw("x\\\ufffdy"));
  }
  assert.match(draw("x\ud800y"), /x\ufffdy/);
});

test("a whole pair, and the text of an escape, stay", () => {
  assert.match(draw("\ud83d\udc26 \ud800"), /\u{1f426} \ufffd/u);
  // With a lone half beside it, so that the text is rewritten at all.
  for (const text of ["\\ud800", "\\\\ud800"]) {
    assert.ok(draw(`${text} \ud800`).includes(`${text} \ufffd`));
    assert.ok(draw(text).includes(text));
  }
});
