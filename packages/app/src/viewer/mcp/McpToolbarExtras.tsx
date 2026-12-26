import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "../../i18n/index.js";

/** The host's full screen mode, which the host may change on its own. */
interface FullscreenControl {
  subscribe(listener: () => void): () => void;
  offered(): boolean;
  active(): boolean;
  toggle(): void;
}

interface McpToolbarExtrasProps {
  fullscreen: FullscreenControl;
  /** Omitted when the host cannot take a file. */
  onSaveKrs?: () => void;
}

/** What the diagram in an MCP host's conversation adds to the viewer's toolbar (#4331). */
export function McpToolbarExtras({ fullscreen, onSaveKrs }: McpToolbarExtrasProps) {
  const { t } = useTranslation();
  const offered = useSyncExternalStore(fullscreen.subscribe, fullscreen.offered);
  const active = useSyncExternalStore(fullscreen.subscribe, fullscreen.active);
  return (
    <>
      {onSaveKrs && (
        <Button
          variant="actionable"
          aria-label={t("preview.mcp.saveKrs.ariaLabel")}
          onClick={onSaveKrs}
        >
          {t("preview.mcp.saveKrs.label")}
        </Button>
      )}
      {offered && (
        <Button
          variant="actionable"
          aria-pressed={active}
          aria-label={t("preview.mcp.fullScreen.ariaLabel")}
          onClick={fullscreen.toggle}
        >
          {t("preview.mcp.fullScreen.label")}
        </Button>
      )}
    </>
  );
}
