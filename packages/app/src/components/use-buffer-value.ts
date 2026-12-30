import type { editor } from "monaco-editor";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { replaceChangedRange } from "./replace-changed-range.js";

interface UseBufferValueArgs {
  editorRef: RefObject<editor.IStandaloneCodeEditor | null>;
  /** The model of the open document, as far as the effects have run. */
  modelRef: RefObject<editor.ITextModel | null>;
  documentKey: string;
  value: string;
}

/**
 * Puts a `value` that did not come from typing in the open document into the
 * buffer, before KarasuEditor, which would replace the whole buffer (#4075). After
 * a switch the model is still that of the document left, and KarasuEditor makes the
 * next one with its content. The returned ref is set while the buffer changes: that
 * is no edit.
 */
export function useBufferValue({
  editorRef,
  modelRef,
  documentKey,
  value,
}: UseBufferValueArgs): RefObject<boolean> {
  const shownKeyRef = useRef(documentKey);
  const replacingRef = useRef(false);
  const viewStateRef = useRef<editor.ICodeEditorViewState | null>(null);
  useLayoutEffect(() => {
    const switched = shownKeyRef.current !== documentKey;
    shownKeyRef.current = documentKey;
    const instance = editorRef.current;
    viewStateRef.current = null;
    if (switched || !instance || instance.getModel() !== modelRef.current) return;
    replacingRef.current = true;
    try {
      replaceChangedRange(instance, value);
    } finally {
      replacingRef.current = false;
    }
    // Monaco has given the new text the line ends of the buffer, so KarasuEditor
    // finds a difference where the ones of `value` are others, and replaces it all.
    if (instance.getValue() !== value) viewStateRef.current = instance.saveViewState();
  }, [editorRef, modelRef, value, documentKey]);
  useEffect(() => {
    // After the effect of KarasuEditor. The lines are the same ones.
    if (viewStateRef.current) editorRef.current?.restoreViewState(viewStateRef.current);
    viewStateRef.current = null;
    // `value` is a trigger, not a value this body reads.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [editorRef, value, documentKey]);
  return replacingRef;
}
