import { Button } from "@/components/ui/button";
import { useTranslation } from "../../i18n/index.js";

interface McpToolbarExtrasProps {
  /** Omitted when the host cannot take a file. */
  onSaveKrs?: () => void;
  /** Omitted when the host shows the diagram in the conversation only. */
  onToggleFullscreen?: () => void;
}

/** What the diagram in an MCP host's conversation adds to the viewer's toolbar (#4331). */
export function McpToolbarExtras({ onSaveKrs, onToggleFullscreen }: McpToolbarExtrasProps) {
  const { t } = useTranslation();
  return (
    <>
      {onSaveKrs && (
        <Button variant="actionable" onClick={onSaveKrs}>
          {t("preview.mcp.saveKrs.label")}
        </Button>
      )}
      {onToggleFullscreen && (
        <Button variant="actionable" onClick={onToggleFullscreen}>
          {t("preview.mcp.fullScreen.label")}
        </Button>
      )}
    </>
  );
}
