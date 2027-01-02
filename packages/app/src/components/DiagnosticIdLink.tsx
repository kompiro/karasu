import { diagnosticIdOf } from "@karasu-tools/core";
import { diagnosticsCatalogUrl } from "@karasu-tools/i18n";
import { useTranslation } from "../i18n/index.js";

/**
 * A diagnostic's ID (`KRS041`), linking to the catalog it is looked up in. The
 * same ID the CLI prints and the editor shows, whatever the locale (ADR-3654).
 */
export function DiagnosticIdLink({ code }: { code: Parameters<typeof diagnosticIdOf>[0] }) {
  const { t, locale } = useTranslation();
  const id = diagnosticIdOf(code);
  return (
    <a
      className="diagnostic-id"
      href={diagnosticsCatalogUrl(locale)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("preview.diagnosticId.ariaLabel", { id })}
    >
      {id}
    </a>
  );
}
