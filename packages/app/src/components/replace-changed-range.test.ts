import { describe, expect, it } from "vitest";
import type { editor, ISelection } from "monaco-editor";
import { replaceChangedRange } from "./replace-changed-range.js";

type Range = [start: number, end: number];

/** Enough of an editor to apply one edit, with the selection as offsets `[anchor, active]`. */
function fakeEditor(text: string, selection: Range = [0, 0]) {
  const edits: { at: number; removed: string; text: string }[] = [];
  let content = text;
  let selected = selection;
  const offsetOf = ({ lineNumber, column }: { lineNumber: number; column: number }) => {
    const lines = content.split("\n");
    const line = Math.min(lineNumber, lines.length);
    const before = lines.slice(0, line - 1).reduce((sum, l) => sum + l.length + 1, 0);
    return before + Math.min(column - 1, lines[line - 1].length);
  };
  const positionAt = (offset: number) => {
    const lines = content.slice(0, offset).split("\n");
    return { lineNumber: lines.length, column: lines[lines.length - 1].length + 1 };
  };
  const instance = {
    getModel: () => ({
      getPositionAt: positionAt,
      getOffsetAt: offsetOf,
      validatePosition: (p: { lineNumber: number; column: number }) => positionAt(offsetOf(p)),
    }),
    getValue: () => content,
    getSelections: () => {
      const [anchor, active] = selected.map(positionAt);
      return [
        {
          selectionStartLineNumber: anchor.lineNumber,
          selectionStartColumn: anchor.column,
          positionLineNumber: active.lineNumber,
          positionColumn: active.column,
        },
      ];
    },
    setSelections: ([s]: ISelection[]) => {
      selected = [
        offsetOf({ lineNumber: s.selectionStartLineNumber, column: s.selectionStartColumn }),
        offsetOf({ lineNumber: s.positionLineNumber, column: s.positionColumn }),
      ];
    },
    pushUndoStop: () => true,
    executeEdits: (_source: string, [edit]: editor.IIdentifiedSingleEditOperation[]) => {
      const { startLineNumber, startColumn, endLineNumber, endColumn } = edit.range;
      const at = offsetOf({ lineNumber: startLineNumber, column: startColumn });
      const end = offsetOf({ lineNumber: endLineNumber, column: endColumn });
      edits.push({ at, removed: content.slice(at, end), text: edit.text ?? "" });
      content = content.slice(0, at) + edit.text + content.slice(end);
      return true;
    },
  };
  return {
    instance: instance as unknown as editor.ICodeEditor,
    edits,
    content: () => content,
    selected: () => content.slice(Math.min(...selected), Math.max(...selected)),
    selection: () => selected,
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

  it.each<[string, string, Range, string, Range]>([
    ["before the change", "ab\ncd", [1, 1], "ab\ncXd", [1, 1]],
    ["after the change", "ab\ncd", [4, 4], "aXXb\ncd", [6, 6]],
    ["at the insertion", "ab", [2, 2], "abX", [2, 2]],
    ["inside what was replaced", "a\nb\nc\nd", [2, 2], "A\nb\nC\nd", [2, 2]],
  ])("keeps the cursor: %s", (_name, before, cursor, after, expected) => {
    const t = fakeEditor(before, cursor);
    replaceChangedRange(t.instance, after);
    expect(t.selection()).toEqual(expected);
  });

  it.each<[string, Range, string]>([
    ["after it", [1, 3], "abcXd"],
    ["after it, selected backwards", [3, 1], "abcXd"],
    ["before it", [1, 3], "aXbcd"],
    ["before it, selected backwards", [3, 1], "aXbcd"],
  ])("does not select new text %s", (_name, selection, after) => {
    const t = fakeEditor("abcd", selection);
    replaceChangedRange(t.instance, after);
    expect(t.selected()).toBe("bc");
    expect(t.selection()[0] < t.selection()[1]).toBe(selection[0] < selection[1]);
  });
});
