import { describe, expect, it } from "vitest";
import { isAtOrBelow, pathAfterMove } from "./path-scope.js";

describe("isAtOrBelow", () => {
  it.each([
    ["/p/src", true],
    ["/p/src/a.krs", true],
    ["/p/src/sub/a.krs", true],
    ["/p/src2/a.krs", false],
    ["/p/src.krs", false],
    ["/p", false],
  ])("%s below /p/src: %s", (path, expected) => {
    expect(isAtOrBelow(path, "/p/src")).toBe(expected);
  });
});

describe("pathAfterMove", () => {
  it.each([
    ["/p/src", "/p/lib"],
    ["/p/src/sub/a.krs", "/p/lib/sub/a.krs"],
    ["/p/src2/a.krs", "/p/src2/a.krs"],
  ])("%s is at %s after /p/src moved to /p/lib", (path, expected) => {
    expect(pathAfterMove(path, "/p/src", "/p/lib")).toBe(expected);
  });
});
