import { useCallback, useRef, type RefObject } from "react";
import type { editor } from "monaco-editor";

interface EditorInstance {
  handleEditorReady: (instance: editor.IStandaloneCodeEditor) => void;
  /** What is being composed is in the editor only: the app has not heard of it yet. */
  composingRef: RefObject<boolean>;
  focusEditor: () => void;
}

/** The mounted Monaco editor, for what `useEditorDocument` needs from it. */
export function useEditorInstance(
  onEditorReady: ((instance: editor.IStandaloneCodeEditor) => void) | undefined,
): EditorInstance {
  const instanceRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const composingRef = useRef(false);

  const handleEditorReady = useCallback(
    (instance: editor.IStandaloneCodeEditor) => {
      onEditorReady?.(instance);
      instanceRef.current = instance;
      let ending: ReturnType<typeof setTimeout> | undefined;
      const end = () => {
        composingRef.current = false;
      };
      const endSoon = () => {
        clearTimeout(ending);
        ending = setTimeout(end);
      };
      instance.onDidCompositionStart(() => {
        // One key can end a composition and start the next.
        clearTimeout(ending);
        composingRef.current = true;
      });
      // `EditorPane` hands over the composed text in a microtask after the event.
      instance.onDidCompositionEnd(endSoon);
      // A file switch or a closed editor can end a composition without an event.
      instance.onDidChangeModel(endSoon);
      instance.onDidDispose(() => {
        end();
        if (instanceRef.current === instance) instanceRef.current = null;
      });
    },
    [onEditorReady],
  );

  const focusEditor = useCallback(() => instanceRef.current?.focus(), []);
  return { handleEditorReady, composingRef, focusEditor };
}
