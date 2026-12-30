import type { editor } from "monaco-editor";

/** Whether an edit at `at` would cut a character of two code units, or a line end. */
function splitsPair(text: string, at: number): boolean {
  return /^(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|\r\n)$/.test(text.slice(at - 1, at + 1));
}

/**
 * Makes `value` the content of the editor by replacing only what differs, from the
 * first difference to the last. The cursor and the scroll position stay with the
 * text around it: replacing everything would put the cursor at the end of the file,
 * and the next key with it (#4075). It is one undo step of its own.
 */
export function replaceChangedRange(instance: editor.ICodeEditor, value: string): void {
  const model = instance.getModel();
  const text = instance.getValue();
  if (!model || text === value) return;

  const shorter = Math.min(text.length, value.length);
  let start = 0;
  while (start < shorter && text[start] === value[start]) start++;
  while (splitsPair(text, start) || splitsPair(value, start)) start--;
  let tail = 0;
  while (tail < shorter - start && text.at(-1 - tail) === value.at(-1 - tail)) tail++;
  while (splitsPair(text, text.length - tail) || splitsPair(value, value.length - tail)) tail--;

  const from = model.getPositionAt(start);
  const to = model.getPositionAt(text.length - tail);
  const cursor = instance.getPosition();
  // Without the stop it would join what was typed just before, and one undo would
  // take both back.
  instance.pushUndoStop();
  instance.executeEdits("", [
    {
      range: {
        startLineNumber: from.lineNumber,
        startColumn: from.column,
        endLineNumber: to.lineNumber,
        endColumn: to.column,
      },
      text: value.slice(start, value.length - tail),
    },
  ]);
  instance.pushUndoStop();
  // The text around such a cursor is gone. Its line and column are the best guess.
  if (cursor && from.isBefore(cursor) && cursor.isBefore(to)) instance.setPosition(cursor);
}
