import { useEffect, useId, useRef } from "react";
import type { InlineInputRefusal } from "./types.js";
import { useTranslation } from "../../i18n/index.js";

interface InlineInputProps {
  depth: number;
  initialValue: string;
  /** The submitted name is taken: say so and let the visitor change it (#4058). */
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

  // Mouse events, not pointer events: a tap sends its pointerup before the
  // mousedown that moves the focus.
  const pressedRef = useRef(false);
  useEffect(() => {
    const track = (e: Event) => {
      pressedRef.current = e.type === "mousedown";
    };
    const types = ["mousedown", "mouseup", "dragend"];
    for (const type of types) document.addEventListener(type, track, true);
    return () => {
      for (const type of types) document.removeEventListener(type, track, true);
    };
  }, []);

  const submit = (value: string) => {
    submittedRef.current = value;
    onConfirm(value);
  };

  const handleBlur = (value: string) => {
    if (handledRef.current) return;
    handledRef.current = true;
    const leave = () => {
      // Leaving the refused name as it is gives up on it; submitting it again
      // would only refuse it again.
      if (value && !(refusal && value === submittedRef.current)) submit(value);
      // Gone already when the click opened another input.
      else if (inputRef.current) onCancel();
    };
    // Closing the input and showing a refusal both move the rows below. When a
    // press took the focus away, they wait for its click, which would
    // otherwise land on no row.
    if (!pressedRef.current) {
      leave();
      return;
    }
    const released = new AbortController();
    const release = () => {
      released.abort();
      setTimeout(leave, 0);
    };
    for (const type of ["mouseup", "dragend"]) {
      document.addEventListener(type, release, { capture: true, signal: released.signal });
    }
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
          if (handledRef.current) return;
          if (e.key !== "Enter" && e.key !== "Escape") return;
          handledRef.current = true;
          const value = e.currentTarget.value.trim();
          if (e.key === "Enter" && value) submit(value);
          else onCancel();
        }}
        onBlur={(e) => handleBlur(e.target.value.trim())}
      />
      {refusal && (
        <div key={refusal.attempt} id={messageId} className="file-tree-inline-error" role="alert">
          {t("fileTree.inlineInput.nameTaken", { name: refusal.takenName })}
        </div>
      )}
    </div>
  );
}
