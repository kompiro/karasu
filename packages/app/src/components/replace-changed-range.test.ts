import { describe, expect, it } from "vitest";
import type { editor } from "monaco-editor";
import { replaceChangedRange } from "./replace-changed-range.js";

interface Position {
  lineNumber: number;
  column: number;
}

/** Enough of an editor to apply one edit, and to say which one it was. */
function fakeEditor(text: string, cursor?: Position) {
  const edits: { at: number; removed: string; text: string }[] = [];
  let content = text;
  const offsetOf = (line: number, column: number) =>
    content
      .split("\n")
      .slice(0, line - 1)
      .reduce((sum, l) => sum + l.length + 1, 0) +
    column -
    1;
  let position = cursor ?? null;
  const instance = {
    getModel: () => ({
      getPositionAt: (offset: number) => {
        const lines = content.slice(0, offset).split("\n");
        const at = { lineNumber: lines.length, column: lines[lines.length - 1].length + 1 };
        return {
          ...at,
          isBefore: (o: Position) =>
            offsetOf(at.lineNumber, at.column) < offsetOf(o.lineNumber, o.column),
        };
      },
    }),
    getValue: () => content,
    getPosition: () => {
      if (!position) return null;
      const at = offsetOf(position.lineNumber, position.column);
      return {
        ...position,
        isBefore: (o: Position) => at < offsetOf(o.lineNumber, o.column),
      };
    },
    setPosition: (p: Position) => (position = { lineNumber: p.lineNumber, column: p.column }),
    pushUndoStop: () => true,
    executeEdits: (_source: string, [edit]: editor.IIdentifiedSingleEditOperation[]) => {
      const { startLineNumber, startColumn, endLineNumber, endColumn } = edit.range;
      const at = offsetOf(startLineNumber, startColumn);
      const end = offsetOf(endLineNumber, endColumn);
      edits.push({ at, removed: content.slice(at, end), text: edit.text ?? "" });
      content = content.slice(0, at) + edit.text + content.slice(end);
      position = null; // Monaco moves it; the test only asks whether it is put back.
      return true;
    },
  };
  return {
    instance: instance as unknown as editor.ICodeEditor,
    edits,
    content: () => content,
    position: () => position,
  };
}

describe("replaceChangedRange (#4075)", () => {
  it.each([
    ["an insertion", "a\nb\nc", "a\nx\nb\nc", { at: 2, removed: "", text: "x\n" }],
    ["a removal", "a\nx\nb", "a\nb", { at: 2, removed: "x\n", text: "" }],
    ["a repeated character", "aa", "aaa", { at: 2, removed: "", text: "a" }],
    ["an appended line", "a\n", "a\nb\n", { at: 2, removed: "", text: "b\n" }],
    ["everything", "ab", "", { at: 0, removed: "ab", text: "" }],
    [
      "one half of a pair",
      "x\u{1F600}y",
      "x\u{1F601}y",
      { at: 1, removed: "\u{1F600}", text: "\u{1F601}" },
    ],
    [
      "the other half of a pair",
      "x\u{1F600}y",
      "x\u{1FA00}y",
      { at: 1, removed: "\u{1F600}", text: "\u{1FA00}" },
    ],
  ])("replaces only what differs: %s", (_name, before, after, edit) => {
    const t = fakeEditor(before);
    replaceChangedRange(t.instance, after);
    expect(t.content()).toBe(after);
    expect(t.edits).toEqual([edit]);
  });

  it("does nothing for the same content", () => {
    const t = fakeEditor("same");
    replaceChangedRange(t.instance, "same");
    expect(t.edits).toEqual([]);
  });

  it("puts the cursor back on its line when the text around it was replaced", () => {
    const t = fakeEditor("a\nb\nc\nd", { lineNumber: 2, column: 1 });
    replaceChangedRange(t.instance, "A\nb\nC\nd");
    expect(t.position()).toEqual({ lineNumber: 2, column: 1 });
  });
});
