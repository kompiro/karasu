import { describe, expect, it } from "vitest";
import { pathIndexStateOf } from "./history-navigation-args.js";

const OPEN = { currentFilePath: "/a.krs", entryPath: "/a.krs" };

describe("pathIndexStateOf", () => {
  it.each([
    ["the open entry's compile landed", { compiled: "/a.krs", settled: "/a.krs" }, "current"],
    [
      "the last compile is of another entry",
      { compiled: "/b.krs", settled: "/b.krs" },
      "compiling",
    ],
    ["the open entry settled with errors", { compiled: "/b.krs", settled: "/a.krs" }, "failed"],
  ])("%s", (_when, { compiled, settled }, state) => {
    expect(
      pathIndexStateOf({ ...OPEN, compiledEntryPath: compiled, settledEntryPath: settled }),
    ).toBe(state);
  });

  // Opening the file resets the view, so a compile that lands first settles nothing (#3285).
  it.each(["/a.krs", null])("is compiling while no file is open (compiled: %s)", (compiled) => {
    expect(
      pathIndexStateOf({
        currentFilePath: null,
        entryPath: compiled,
        compiledEntryPath: compiled,
        settledEntryPath: compiled,
      }),
    ).toBe("compiling");
  });
});
