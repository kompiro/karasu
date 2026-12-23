import { useCallback, useEffect, useRef, type Dispatch } from "react";
import { Parser, type FileSystemProvider } from "@karasu-tools/core";
import type { editor } from "monaco-editor";
import type { AppAction } from "../state/app-reducer.js";
import { findNodeLine } from "../utils/find-node-line.js";

interface UseJumpToEditorArgs {
  /** The file that defines the node; `undefined` falls back to the open file. */
  fileOfNode: (nodeId: string, orgPath?: readonly string[]) => string | undefined;
  currentFilePath: string | null;
  fileContent: string;
  fs: FileSystemProvider;
  dispatch: Dispatch<AppAction>;
}

interface UseJumpToEditorResult {
  handleEditorReady: (instance: editor.IStandaloneCodeEditor) => void;
  /** `orgPath`: a team's or member's full path, organization first (#4237). */
  handleJumpToEditor: (nodeId: string, orgPath?: readonly string[]) => Promise<void>;
}

/**
 * Owns the Monaco editor ref and the logic for jumping the cursor to a node's
 * definition — including cross-file jumps that switch the active file before
 * positioning the cursor.
 *
 * When a cross-file jump occurs we can't position the cursor immediately because
 * the editor is still showing the previous file's content; we stash the target
 * line in `pendingJumpLineRef` and apply it once the SELECT_FILE dispatch has
 * propagated `fileContent` through context.
 */
export function useJumpToEditor({
  fileOfNode,
  currentFilePath,
  fileContent,
  fs,
  dispatch,
}: UseJumpToEditorArgs): UseJumpToEditorResult {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const pendingJumpLineRef = useRef<number | null>(null);
  // Counts jumps, so a slow file read does not replace a jump made after it.
  const latestJumpRef = useRef(0);

  const handleEditorReady = useCallback((instance: editor.IStandaloneCodeEditor) => {
    editorRef.current = instance;
  }, []);

  // Apply pending cross-file jump when fileContent changes
  useEffect(() => {
    const line = pendingJumpLineRef.current;
    if (line === null) return;
    pendingJumpLineRef.current = null;
    const ed = editorRef.current;
    if (!ed) return;
    ed.setPosition({ lineNumber: line, column: 1 });
    ed.revealLineInCenter(line);
    ed.focus();
    // `fileContent` is a trigger, not a value this body reads: the pending
    // jump targets a line in the newly loaded file, so it can only be applied
    // once that content has reached the editor.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [fileContent]);

  const handleJumpToEditor = useCallback(
    async (nodeId: string, orgPath?: readonly string[]) => {
      const ed = editorRef.current;
      if (!ed) return;
      const jump = ++latestJumpRef.current;

      const definitionFilePath = fileOfNode(nodeId, orgPath);
      const targetFilePath = definitionFilePath ?? currentFilePath;
      if (!targetFilePath) return;

      if (definitionFilePath && definitionFilePath !== currentFilePath) {
        // Cross-file jump: read the definition file and switch the editor to it.
        let definitionContent: string;
        try {
          definitionContent = await fs.readFile(targetFilePath);
        } catch {
          return;
        }
        if (jump !== latestJumpRef.current) return;
        let parseResult;
        try {
          parseResult = Parser.parse(definitionContent);
        } catch {
          return;
        }
        const line = findNodeLine(parseResult.value, nodeId, orgPath);
        if (line === null) return;
        const monacoLine = line + 1;
        pendingJumpLineRef.current = monacoLine;
        dispatch({ type: "SELECT_FILE", path: targetFilePath, content: definitionContent });
        return;
      }

      // Same-file jump
      const contentToParse = fileContent ?? "";
      if (!contentToParse) return;
      let parseResult;
      try {
        parseResult = Parser.parse(contentToParse);
      } catch {
        return;
      }
      const line = findNodeLine(parseResult.value, nodeId, orgPath);
      if (line === null) return;
      const monacoLine = line + 1;
      ed.setPosition({ lineNumber: monacoLine, column: 1 });
      ed.revealLineInCenter(monacoLine);
      ed.focus();
    },
    [fileOfNode, currentFilePath, fileContent, fs, dispatch],
  );

  return { handleEditorReady, handleJumpToEditor };
}
