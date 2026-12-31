import type { ReactNode } from "react";
import type { Diagnostic, DiagnosticSeverity, RelatedLocation, Warning } from "@karasu-tools/core";
import { warningSeverity } from "@karasu-tools/core";
import { renderRelatedLocation } from "@karasu-tools/i18n";
import { useFormattedDiagnostic } from "../i18n/format-diagnostic.js";
import { useFormattedWarning } from "../i18n/format-warning.js";
import { useTranslation } from "../i18n/index.js";
import {
  diagnosticLocationLabel,
  findingKeys,
  withDisplayPaths,
} from "../utils/diagnostic-location.js";
import { DiagnosticIdLink } from "./DiagnosticIdLink.js";
import { Button } from "@/components/ui/button";

interface DiagnosticsPanelProps {
  diagnostics: Diagnostic[];
  warnings: Warning[];
  /** From `useDiagnosticsOpen`. */
  open: boolean;
  onToggle: () => void;
  /** The height the open list is held at, `null` until `onMeasure` reports one. */
  height: number | null;
  onMeasure: (height: number) => void;
  /** The model shown. An open list takes a new height when another one opens. */
  modelPath: string | null;
  /**
   * The open document and the directory other files are shown relative to. A
   * finding decided on the merged model can sit in an imported file, and
   * `Line N` alone would read it as the open document's (#2715). Required, so a
   * new mount point cannot leave them out silently.
   */
  currentFilePath: string | null;
  displayRoot: string | null;
}

interface Row {
  severity: DiagnosticSeverity;
  loc: Diagnostic["loc"];
  code: string;
  id: ReactNode;
  message: string;
  details: readonly string[];
  /** The other places a diagnostic points at, one line each under its message (#3762). */
  related: readonly RelatedLocation[];
}

/** In the order the header counts them and the list shows them. */
const SEVERITIES = ["error", "warning", "info"] as const;

const SEVERITY_ICON: Record<DiagnosticSeverity, string> = {
  error: "\u2715",
  warning: "\u26A0",
  info: "\u2139",
};

/**
 * Every finding on the model, in one list under the diagram (ADR-3179): the
 * parser's diagnostics and the resolver's warnings.
 *
 * The panel takes its height from the diagram. Without
 * findings the panel is hidden, so the diagram resizes when the first one appears
 * and when the last one goes. In between, only the reader changes the height: the
 * list is held at the height it opened with, so a finding that comes or goes while
 * typing scrolls inside it.
 */
export function DiagnosticsPanel({
  diagnostics,
  warnings,
  open,
  onToggle,
  height,
  onMeasure,
  modelPath,
  currentFilePath,
  displayRoot,
}: DiagnosticsPanelProps) {
  const formatDiagnostic = useFormattedDiagnostic();
  const formatWarning = useFormattedWarning();
  const { t } = useTranslation();

  const rows: Row[] = [
    ...diagnostics.map((d) => ({
      severity: d.severity,
      loc: d.loc,
      code: d.code,
      id: <DiagnosticIdLink code={d.code} />,
      message: formatDiagnostic(withDisplayPaths(d, displayRoot)),
      details: [],
      related: d.related ?? [],
    })),
    ...warnings.map((w) => ({
      severity: warningSeverity(w.kind),
      loc: w.loc,
      code: w.kind,
      id: <DiagnosticIdLink code={w.kind} />,
      ...formatWarning(w),
      related: [],
    })),
  ];
  const count = (severity: DiagnosticSeverity) =>
    rows.filter((row) => row.severity === severity).length;
  const counts = { error: count("error"), warning: count("warning"), info: count("info") };

  const sorted = SEVERITIES.flatMap((severity) => rows.filter((row) => row.severity === severity));
  const keys = findingKeys(
    sorted,
    sorted.map(({ code, message }) => `${code}:${message}`),
  );

  const locationLabel = (loc: Diagnostic["loc"]) =>
    diagnosticLocationLabel(loc, { currentFilePath, displayRoot }, (line) =>
      t("preview.location.line", { line }),
    );

  // Runs on every render until it finds a height: a list mounted while the panel
  // is hidden has no layout, and measures 0.
  const measure = (list: HTMLUListElement | null) => {
    if (list && height === null && list.offsetHeight > 0) onMeasure(list.offsetHeight);
  };

  return (
    <div className="diagnostics-panel" hidden={rows.length === 0}>
      <Button
        className="diagnostics-panel__header w-full justify-start gap-3 rounded-none px-[14px] py-[5px]"
        aria-expanded={open}
        aria-label={t("preview.diagnostics.ariaLabel", {
          errors: counts.error,
          warnings: counts.warning,
          infos: counts.info,
        })}
        onClick={onToggle}
      >
        <span className="diagnostics-panel__title">
          {open ? "\u25BC" : "\u25B6"} {t("preview.diagnostics.title")}
        </span>
        {SEVERITIES.filter((severity) => counts[severity] > 0).map((severity) => (
          <span key={severity} className={`diagnostics-panel__severity--${severity}`}>
            {SEVERITY_ICON[severity]} {counts[severity]}
          </span>
        ))}
      </Button>
      {open && (
        <ul
          key={modelPath}
          ref={measure}
          className="diagnostics-panel__list"
          style={{ height: height ?? undefined }}
        >
          {sorted.map(({ severity, loc, id, message, details, related }, i) => {
            const location = locationLabel(loc);
            const below = [
              ...related.map((r) => `${locationLabel(r.loc)}: ${renderRelatedLocation(r.role, t)}`),
              ...details,
            ];
            return (
              <li
                key={keys[i]}
                className={`diagnostics-panel__item diagnostics-panel__item--${severity}`}
              >
                <span
                  className={`diagnostics-panel__icon diagnostics-panel__severity--${severity}`}
                >
                  {SEVERITY_ICON[severity]}
                </span>
                {id} {location ? `${location}: ${message}` : message}
                {below.length > 0 && (
                  <div className="diagnostics-panel__details">
                    {below.map((d) => (
                      <div key={d}>{d}</div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
