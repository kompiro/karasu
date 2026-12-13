import { useCallback, useEffect, useId, useRef } from "react";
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
  useEffect(() => {
    if (!refusal) return;
    handledRef.current = false;
    inputRef.current?.focus();
  }, [refusal]);

  const pressedRef = useRef(false);
  useEffect(() => {
    const track = (e: Event) => {
      pressedRef.current = e.type === "pointerdown";
    };
    const types = ["pointerdown", "pointerup", "pointercancel"];
    for (const type of types) document.addEventListener(type, track, true);
    return () => {
      for (const type of types) document.removeEventListener(type, track, true);
    };
  }, []);

  // Closing the input moves the rows below it. When a press took the focus
  // away, closing waits for its click, which would otherwise land on no row.
  const close = useCallback(() => {
    if (!pressedRef.current) {
      onCancel();
      return;
    }
    const release = () =>
      setTimeout(() => {
        // Gone already when the click opened another input.
        if (inputRef.current) onCancel();
      }, 0);
    document.addEventListener("pointerup", release, { capture: true, once: true });
    document.addEventListener("pointercancel", release, { capture: true, once: true });
  }, [onCancel]);

  const handleDone = useCallback(
    (value: string) => {
      if (handledRef.current) return;
      handledRef.current = true;
      submittedRef.current = value.trim();
      if (value.trim()) {
        onConfirm(value.trim());
      } else {
        close();
      }
    },
    [onConfirm, close],
  );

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
          if (e.key === "Enter") {
            handleDone((e.target as HTMLInputElement).value);
          } else if (e.key === "Escape") {
            if (!handledRef.current) {
              handledRef.current = true;
              onCancel();
            }
          }
        }}
        onBlur={(e) => {
          if (handledRef.current) return;
          // Leaving the input with the refused name still in it gives up on it;
          // submitting it again would only refuse it again.
          const refused = refusal && e.target.value.trim() === submittedRef.current;
          handleDone(refused ? "" : e.target.value);
        }}
      />
      {refusal && (
        <div key={refusal.attempt} id={messageId} className="file-tree-inline-error" role="alert">
          {t("fileTree.inlineInput.nameTaken", { name: refusal.takenName })}
        </div>
      )}
    </div>
  );
}
