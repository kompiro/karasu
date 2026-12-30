import { DiffEditor, type MonacoDiffEditor } from "@monaco-editor/react";
import { useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useClipboardCopy } from "../hooks/useClipboardCopy.js";
import type { OutsideChange, OutsideChangeQuestion } from "../hooks/useOutsideChange.js";
import { useTranslation } from "../i18n/index.js";
import { useTheme } from "../theme/index.js";
import { KRS_LANGUAGE_ID, editorThemeFor } from "./krs-editor-language.js";

interface OutsideChangeDialogProps {
  question: OutsideChangeQuestion;
  /** Called when the last question is closed. */
  focusEditor: () => void;
}

/**
 * Asks which content of a file to keep, with the difference between the two in
 * view (#4075). It opens while the visitor types, so nothing but a press of one of
 * the two buttons answers: the focus starts on the dialog itself, and neither Esc
 * nor a click outside closes it.
 */
export function OutsideChangeDialog({ question, focusEditor }: OutsideChangeDialogProps) {
  const { change, answer } = question;
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    // Only an answer closes it.
    <Dialog open={change !== null} onOpenChange={() => {}}>
      {change && (
        <DialogContent
          ref={contentRef}
          hideCloseButton
          className="w-[90vw] max-w-[1100px] grid-cols-[minmax(0,1fr)] gap-3"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            contentRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            focusEditor();
          }}
          onEscapeKeyDown={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
          // The app's shortcuts listen on the document, and none is for now.
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Question key={change.path} change={change} answer={answer} />
        </DialogContent>
      )}
    </Dialog>
  );
}

function Question({
  change: { path, mine, outside, notice },
  answer,
}: {
  change: OutsideChange;
  answer: OutsideChangeQuestion["answer"];
}) {
  const { t } = useTranslation();
  const { copy, copied } = useClipboardCopy();
  const file = path.split("/").pop() ?? path;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("outsideChange.title", { file })}</DialogTitle>
        <DialogDescription>{t("outsideChange.description")}</DialogDescription>
      </DialogHeader>
      <div role="alert" className="text-sm text-[color:var(--text-primary)] empty:hidden">
        {notice === "changed" && t("outsideChange.changedAgain")}
        {notice === "failed" && t("outsideChange.failed", { file })}
      </div>
      <div className="flex text-sm text-[color:var(--text-secondary)]">
        <span className="flex-1">{t("outsideChange.mine")}</span>
        <span className="flex-1">{t("outsideChange.outside")}</span>
      </div>
      {/* A new one for new content: put into the one that is there, Monaco unfolds
          the unchanged lines and goes to the top, away from the change. */}
      <Difference key={JSON.stringify([mine, outside])} mine={mine} outside={outside} />
      <DialogFooter>
        {notice === "failed" && (
          <Button onClick={() => copy(mine)}>
            {copied ? t("outsideChange.copied") : t("outsideChange.copyMine")}
          </Button>
        )}
        <Button onClick={() => void answer("mine")}>{t("outsideChange.keepMine")}</Button>
        <Button variant="actionable" onClick={() => void answer("outside")}>
          {t("outsideChange.keepOutside")}
        </Button>
      </DialogFooter>
    </>
  );
}

const MAX_COMPUTATION_MS = 5000;

function Difference({ mine, outside }: { mine: string; outside: string }) {
  const { t } = useTranslation();
  const { effectiveTheme } = useTheme();
  const editorRef = useRef<MonacoDiffEditor | null>(null);
  const handleMount = useCallback((editor: MonacoDiffEditor) => {
    editorRef.current = editor;
  }, []);

  // `DiffEditor` would dispose the two models while its widget still shows them,
  // and Monaco throws at that. It keeps them, and this takes them off first.
  // React runs the cleanup of a parent before that of its children.
  useEffect(
    () => () => {
      const editor = editorRef.current;
      const model = editor?.getModel();
      if (!editor || !model) return;
      const computed = editor.getLineChanges() !== null;
      editor.setModel(null);
      // The worker goes on with a difference it has begun, and throws when the
      // models are gone by its end.
      setTimeout(
        () => {
          model.original.dispose();
          model.modified.dispose();
        },
        computed ? 0 : 2 * MAX_COMPUTATION_MS,
      );
    },
    [],
  );

  return (
    <div className="isolate h-[50vh] border border-[color:var(--border-strong)]">
      <DiffEditor
        original={mine}
        modified={outside}
        language={KRS_LANGUAGE_ID}
        // Monaco has one theme for the page, so the editor behind follows this.
        theme={editorThemeFor(effectiveTheme)}
        keepCurrentOriginalModel
        keepCurrentModifiedModel
        onMount={handleMount}
        options={{
          readOnly: true,
          domReadOnly: true,
          originalEditable: false,
          originalAriaLabel: t("outsideChange.mine"),
          modifiedAriaLabel: t("outsideChange.outside"),
          ignoreTrimWhitespace: false,
          hideUnchangedRegions: { enabled: true, contextLineCount: 3 },
          renderSideBySideInlineBreakpoint: 700,
          renderOverviewRuler: false,
          maxComputationTime: MAX_COMPUTATION_MS,
          fontSize: 14,
          fontFamily: '"JetBrains Mono", "Fira Code", monospace',
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          automaticLayout: true,
        }}
      />
    </div>
  );
}
