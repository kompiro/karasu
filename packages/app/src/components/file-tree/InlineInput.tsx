import { useCallback, useEffect, useId, useRef } from "react";
import type { NameTaken } from "../../hooks/useFileTreeOps.js";
import { useTranslation } from "../../i18n/index.js";

interface InlineInputProps {
  depth: number;
  initialValue: string;
  /** The name just submitted is taken: say so and let the visitor change it (#4058). */
  refusal?: NameTaken;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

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

  // A refused name can be submitted again, or cancelled.
  useEffect(() => {
    if (refusal) handledRef.current = false;
  }, [refusal]);

  useEffect(() => {
    // Delay focus to avoid React 18 StrictMode double-mount blur issue
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const handleDone = useCallback(
    (value: string) => {
      if (handledRef.current) return;
      handledRef.current = true;
      submittedRef.current = value.trim();
      if (value.trim()) {
        onConfirm(value.trim());
      } else {
        onCancel();
      }
    },
    [onConfirm, onCancel],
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
          // Leaving the input with the refused name still in it gives up on it;
          // submitting it again would only refuse it again.
          if (refusal && e.target.value.trim() === submittedRef.current) onCancel();
          else handleDone(e.target.value);
        }}
      />
      {refusal && (
        <div id={messageId} className="file-tree-inline-error" role="alert">
          {t("fileTree.inlineInput.nameTaken", { name: refusal.takenName })}
        </div>
      )}
    </div>
  );
}
