import { useEffect, useId, useRef } from "react";
import type { InlineInputRefusal } from "./types.js";
import { useTranslation } from "../../i18n/index.js";

interface InlineInputProps {
  depth: number;
  initialValue: string;
  /** The submitted name was refused: say why and let the visitor change it (#4058). */
  refusal?: InlineInputRefusal;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

/**
 * The name input of the file tree. Enter submits, and so does leaving the
 * input. A refused name puts the visitor back in the input, where they can
 * change it, press Esc, or leave, which gives up on that name.
 */
export function InlineInput({
  depth,
  initialValue,
  refusal,
  onConfirm,
  onCancel,
}: InlineInputProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const handledRef = useRef(false);
  const submittedRef = useRef<string | null>(null);
  const messageId = useId();

  useEffect(() => {
    // Delay focus to avoid React 18 StrictMode double-mount blur issue
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Focus comes back even when leaving the input submitted the name:
  // otherwise neither Esc nor a click elsewhere would reach the open input.
  // Where it cannot come back, behind a dialog that holds it, the input closes.
  useEffect(() => {
    if (!refusal) return;
    handledRef.current = false;
    inputRef.current?.focus();
    if (document.activeElement !== inputRef.current) onCancel();
  }, [refusal, onCancel]);

  // Whether the mouse is down on a row. Mouse events, not pointer events: a tap
  // sends its pointerup before the mousedown that moves the focus.
  const rowPressedRef = useRef(false);
  useEffect(() => {
    const press = (e: MouseEvent) => {
      rowPressedRef.current =
        e.target instanceof Element && e.target.closest(".file-tree-content") !== null;
    };
    const release = () => {
      rowPressedRef.current = false;
    };
    document.addEventListener("mousedown", press, true);
    document.addEventListener("mouseup", release, true);
    return () => {
      document.removeEventListener("mousedown", press, true);
      document.removeEventListener("mouseup", release, true);
    };
  }, []);

  const submit = (value: string) => {
    submittedRef.current = value;
    onConfirm(value);
  };

  const handleBlur = (value: string) => {
    if (handledRef.current) return;
    handledRef.current = true;
    // Submitted at once, never after the release: not every press sends one (a
    // native select does not), and the same click may switch or delete the
    // project the name belongs to.
    if (value && !(refusal && value === submittedRef.current)) {
      submit(value);
      return;
    }
    // Leaving a blank or refused name as it is gives up on it. Closing the
    // input moves the rows below, so a press on one of them gets its click
    // first; it would otherwise land on no row.
    if (!rowPressedRef.current) {
      onCancel();
      return;
    }
    const close = () =>
      setTimeout(() => {
        // Gone already when another input opened meanwhile.
        if (inputRef.current) onCancel();
      }, 0);
    document.addEventListener("mouseup", close, { capture: true, once: true });
  };

  return (
    <div style={{ paddingLeft: `${8 + depth * 16}px` }}>
      <input
        ref={inputRef}
        className="file-tree-inline-input"
        aria-label={t("fileTree.inlineInput.ariaLabel")}
        aria-invalid={refusal ? true : undefined}
        aria-describedby={refusal ? messageId : undefined}
        defaultValue={initialValue}
        onKeyDown={(e) => {
          // Esc closes the input even while a submitted name is being checked;
          // the name stays submitted.
          if (e.key !== "Escape" && (e.key !== "Enter" || handledRef.current)) return;
          handledRef.current = true;
          const value = e.currentTarget.value.trim();
          if (e.key === "Enter" && value) submit(value);
          else onCancel();
        }}
        onBlur={(e) => handleBlur(e.target.value.trim())}
      />
      {refusal && (
        <div key={refusal.attempt} id={messageId} className="file-tree-inline-error" role="alert">
          {"takenName" in refusal
            ? t("fileTree.inlineInput.nameTaken", { name: refusal.takenName })
            : t("fileTree.inlineInput.moveIntoItself", { name: refusal.movedName })}
        </div>
      )}
    </div>
  );
}
