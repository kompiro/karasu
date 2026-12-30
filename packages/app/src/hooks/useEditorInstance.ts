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
      const end = () => {
        composingRef.current = false;
      };
      instance.onDidCompositionStart(() => {
        composingRef.current = true;
      });
      // `EditorPane` hands over the composed text in a microtask after the event.
      instance.onDidCompositionEnd(() => void setTimeout(end));
      // A file switch or a closed editor can end a composition without an event.
      instance.onDidChangeModel(() => void setTimeout(end));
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
