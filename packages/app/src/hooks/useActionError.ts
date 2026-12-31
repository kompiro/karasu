import { useCallback } from "react";
import { useTranslation } from "../i18n/index.js";
import { errorDetail } from "../utils/error-detail.js";
import { useTransientError } from "./useTransientError.js";

/** How long a failure stays in the banner. */
const DISMISS_MS = 6000;

interface ActionError {
  /** The message for the error banner, or `null`. */
  actionError: string | null;
  reportError: (message: string) => void;
  /** Reports an edit, or a rule picked on the diagram, that could not be saved (#4075). */
  reportSaveFailure: (path: string, error: unknown) => void;
  clearError: () => void;
}

/** The last failed action of the project mode, shown for a while (#1532). */
export function useActionError(): ActionError {
  const { t } = useTranslation();
  const { error, reportError, clearError } = useTransientError(DISMISS_MS);
  const reportSaveFailure = useCallback(
    (path: string, err: unknown) => {
      const file = path.split("/").pop() ?? path;
      reportError(t("project.error.save", { file, detail: errorDetail(err) }));
    },
    [reportError, t],
  );
  return { actionError: error, reportError, reportSaveFailure, clearError };
}
