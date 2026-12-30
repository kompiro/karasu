import KarasuEditor, { type Monaco } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { useTheme } from "../theme/index.js";
import { KRS_LANGUAGE_ID, editorThemeFor, registerKrsLanguage } from "./krs-editor-language.js";
import { replaceChangedRange } from "./replace-changed-range.js";

interface EditorPaneProps {
  /**
   * Names the document being edited (`AppState.documentKey`): the same one after
   * a rename, another one for another file. Each gets a Monaco model of its own.
   */
  documentKey: string;
  value: string;
  onChange: (value: string) => void;
  /** Called once when the Monaco editor instance is ready */
  onEditorReady?: (editor: editor.IStandaloneCodeEditor) => void;
  /** Called when the user triggers the Format action (Shift+Alt+F) */
  onFormat?: () => void;
}

/**
 * Hands an edit to the parent and renders it before the next key. KarasuEditor
 * writes a `value` that differs from the buffer into it, so a render that comes
 * a key late would take that key back.
 */
function renderChange(onChange: (value: string) => void, value: string): void {
  flushSync(() => onChange(value));
}

export function EditorPane({
  documentKey,
  value,
  onChange,
  onEditorReady,
  onFormat,
}: EditorPaneProps) {
  const { effectiveTheme } = useTheme();
  const monacoRef = useRef<Monaco | null>(null);
  // Keep a ref so the Shift+Alt+F keybinding always calls the latest onFormat,
  // even after re-renders update the prop (addCommand is only called once at mount).
  const onFormatRef = useRef(onFormat);
  useEffect(() => {
    onFormatRef.current = onFormat;
  }, [onFormat]);

  // Gate value propagation while an IME composition is in flight. Pushing
  // intermediate values back into the controlled `value` prop disturbs the
  // browser-level composition (e.g. Google JP IME on Blink), causing dropped
  // or duplicated characters. Buffer the latest value and flush on
  // compositionEnd. Opening another file ends the composition, so the value
  // keeps the onChange of the file it was typed in (#4101).
  const isComposingRef = useRef(false);
  const pendingRef = useRef<{ value: string; onChange: (value: string) => void } | null>(null);
  const endComposition = useCallback(() => {
    isComposingRef.current = false;
    const pending = pendingRef.current;
    pendingRef.current = null;
    // In a microtask: when a file switch ends the composition, this runs inside
    // React's own effects, where flushSync does nothing.
    if (pending) queueMicrotask(() => renderChange(pending.onChange, pending.value));
  }, []);

  // A model lasts as long as its document stays open, so undo never reaches the
  // content of another file, or of one that had the name before (#4100). Monaco
  // itself gives the undo history back when a key is opened again with exactly
  // the content it was left with. KarasuEditor's effects run first, so it has
  // switched to the model of `documentKey` by now.
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const modelRef = useRef<editor.ITextModel | null>(null);
  useEffect(() => {
    const opened = editorRef.current?.getModel() ?? null;
    if (modelRef.current !== opened) {
      modelRef.current?.dispose();
      // Where Monaco types into a textarea (no EditContext: Firefox, Safari), a
      // switch drops the composition without an event.
      endComposition();
    }
    modelRef.current = opened;
    // `documentKey` is a trigger, not a value this body reads: the model changes with it.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [documentKey, endComposition]);

  // Content that did not come from typing. A layout effect, to come before
  // KarasuEditor, which would replace the whole buffer.
  const replacingRef = useRef(false);
  useLayoutEffect(() => {
    const instance = editorRef.current;
    if (!instance || instance.getModel() !== modelRef.current) return;
    replacingRef.current = true;
    try {
      replaceChangedRange(instance, value);
    } finally {
      replacingRef.current = false;
    }
  }, [value]);

  // A composition still held back here is in the open document, so a rename
  // meanwhile moved it too. One that a switch cut short was handed over above.
  useEffect(() => {
    if (pendingRef.current) pendingRef.current.onChange = onChange;
  }, [onChange]);

  const handleBeforeMount = useCallback((monaco: Monaco) => {
    monacoRef.current = monaco;
    registerKrsLanguage(monaco);
  }, []);

  const handleMount = useCallback(
    (editorInstance: editor.IStandaloneCodeEditor) => {
      editorRef.current = editorInstance;
      modelRef.current = editorInstance.getModel();
      onEditorReady?.(editorInstance);
      const monaco = monacoRef.current;
      if (monaco) {
        // Shift+Alt+F — matches VS Code "Format Document" default binding
        editorInstance.addCommand(
          monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF,
          () => onFormatRef.current?.(),
        );
      }

      editorInstance.onDidCompositionStart(() => {
        isComposingRef.current = true;
      });
      editorInstance.onDidCompositionEnd(endComposition);
    },
    [onEditorReady, endComposition],
  );

  const handleChange = useCallback(
    (newValue: string | undefined) => {
      if (replacingRef.current) return;
      const next = newValue ?? "";
      if (isComposingRef.current) {
        pendingRef.current = { value: next, onChange };
        return;
      }
      renderChange(onChange, next);
    },
    [onChange],
  );

  return (
    <div className="editor-pane">
      <KarasuEditor
        height="100%"
        language={KRS_LANGUAGE_ID}
        theme={editorThemeFor(effectiveTheme)}
        // Monaco parses it as a URI, which would read `a%20b` and `a b` as one file.
        path={encodeURIComponent(documentKey)}
        value={value}
        onChange={handleChange}
        beforeMount={handleBeforeMount}
        onMount={handleMount}
        options={{
          fontSize: 14,
          fontFamily: '"JetBrains Mono", "Fira Code", monospace',
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          padding: { top: 16 },
          lineNumbers: "on",
          renderWhitespace: "none",
          bracketPairColorization: { enabled: true },
          automaticLayout: true,
        }}
      />
    </div>
  );
}
