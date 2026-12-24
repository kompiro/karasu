import type { Diagnostic } from "@karasu-tools/core";
import { useFormattedDiagnostic } from "../i18n/format-diagnostic.js";
import { useTranslation } from "../i18n/index.js";
import { diagnosticLocationLabel, findingKeys } from "../utils/diagnostic-location.js";
import { DiagnosticIdLink } from "./DiagnosticIdLink.js";

interface DiagnosticBannerProps {
  diagnostics: Diagnostic[];
  /** The open document and the directory other files are shown relative to (#2715). */
  currentFilePath: string | null;
  displayRoot: string | null;
}

/** The compile's diagnostics, over the bottom of the canvas. */
export function DiagnosticBanner({
  diagnostics,
  currentFilePath,
  displayRoot,
}: DiagnosticBannerProps) {
  const formatDiagnostic = useFormattedDiagnostic();
  const { t } = useTranslation();

  if (diagnostics.length === 0) return null;

  const messages = diagnostics.map((d) => formatDiagnostic(d));
  const keys = findingKeys(diagnostics, messages);

  return (
    <div className="diagnostic-banner">
      {diagnostics.map((d, i) => {
        const location = diagnosticLocationLabel(d.loc, { currentFilePath, displayRoot }, (line) =>
          t("preview.location.line", { line }),
        );
        return (
          <div
            key={keys[i]}
            className={`diagnostic-banner__item diagnostic-banner__item--${d.severity}`}
          >
            <DiagnosticIdLink code={d.code} />{" "}
            {location ? `${location}: ${messages[i]}` : messages[i]}
          </div>
        );
      })}
    </div>
  );
}
