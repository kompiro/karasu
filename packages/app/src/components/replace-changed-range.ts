import type { editor, IPosition, ISelection } from "monaco-editor";

/** Whether an edit at `at` would cut a character of two code units, or a line end. */
function splitsPair(text: string, at: number): boolean {
  return /^(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|\r\n)$/.test(text.slice(at - 1, at + 1));
}

/**
 * Makes `value` the content of the editor by replacing only what differs, from the
 * first difference to the last. What is selected and the scroll position stay with
 * the text around it: replacing everything would put the cursor at the end of the
 * file, and the next key with it (#4075). It is one undo step of its own.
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
  const end = text.length - tail;

  const selections = (instance.getSelections() ?? []).map((s) => {
    const anchor = { lineNumber: s.selectionStartLineNumber, column: s.selectionStartColumn };
    const active = { lineNumber: s.positionLineNumber, column: s.positionColumn };
    return {
      anchor: { at: anchor, offset: model.getOffsetAt(anchor) },
      active: { at: active, offset: model.getOffsetAt(active) },
    };
  });
  const from = model.getPositionAt(start);
  const to = model.getPositionAt(end);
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
  // Monaco gives the new text the line ends of the buffer. Where the ones of
  // `value` are others, KarasuEditor finds a difference and replaces everything
  // with the same lines, as part of this step.
  if (instance.getValue() === value) instance.pushUndoStop();

  const grown = instance.getValue().length - text.length;
  /** `first`: the end of a selection that comes first, which new text at it must not join. */
  const moved = ({ at, offset }: { at: IPosition; offset: number }, first: boolean) => {
    if (offset < start || (offset === start && !(first && start === end))) return at;
    if (offset >= end) return model.getPositionAt(offset + grown);
    // The text around it is gone. The same line and column are the best guess.
    return model.validatePosition(at);
  };
  if (selections.length === 0) return;
  instance.setSelections(
    selections.map(({ anchor, active }): ISelection => {
      const a = moved(anchor, anchor.offset < active.offset);
      const b = moved(active, active.offset < anchor.offset);
      return {
        selectionStartLineNumber: a.lineNumber,
        selectionStartColumn: a.column,
        positionLineNumber: b.lineNumber,
        positionColumn: b.column,
      };
    }),
  );
}
