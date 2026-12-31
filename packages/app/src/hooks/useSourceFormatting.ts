import { useCallback } from "react";
import { format, FormatError, tidyStyleSheet } from "@karasu-tools/core";

interface SourceFormatting {
  /** Format the current `.krs` source; no-op on parse error or no change. */
  handleFormat: () => void;
  /** Tidy the current `.krs.style` source; no-op when nothing changes. */
  handleTidyStyle: () => void;
}

/** The Format / Tidy actions, each an edit like one typed in the editor. */
export function useSourceFormatting(
  fileContent: string,
  handleEditorChange: (value: string) => unknown,
): SourceFormatting {
  const handleFormat = useCallback(() => {
    if (!fileContent) return;
    let formatted: string;
    try {
      formatted = format(fileContent);
    } catch (e) {
      if (e instanceof FormatError) return;
      throw e;
    }
    if (formatted !== fileContent) {
      handleEditorChange(formatted);
    }
  }, [fileContent, handleEditorChange]);

  const handleTidyStyle = useCallback(() => {
    if (!fileContent) return;
    const result = tidyStyleSheet(fileContent);
    if (result.changed) {
      handleEditorChange(result.output);
    }
  }, [fileContent, handleEditorChange]);

  return { handleFormat, handleTidyStyle };
}
