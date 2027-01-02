import type { CommonProperties, ClientResource, ClientCapability } from "../types/ast.js";

export type LayoutNodeProperties = CommonProperties & {
  role?: string;
  /** Owning team id (the `data-team-button`) and its full path, organization first (#4237). */
  team?: string;
  teamPath?: readonly string[];
  /**
   * Owning team's declared `label`; the chip falls back to {@link team}, so a card
   * and a `Group by: team` frame title name a team the same way (Issue #2157).
   */
  teamLabel?: string;
  /** Client-only: operation-tied storage resources rendered inline on the card. */
  resources?: ClientResource[];
  /** Client-only: device / browser capabilities rendered inline on the card. */
  capabilities?: ClientCapability[];
};
