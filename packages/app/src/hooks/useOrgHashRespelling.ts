import { useEffect } from "react";
import { buildHash, isSameHash } from "./history-hash.js";

/**
 * Rewrites the team's link in the URL when an edit gives another team the same
 * anchor (#4241): `#krs-org-x_y.T` opened `T` of `x/y` until `x_y` got a `T` as
 * well, and `#krs-org-T` still does. The history hook writes the URL when the
 * place on screen changes, and here only what the model's anchors open does.
 */
export function useOrgHashRespelling(
  isOrgLevel: boolean,
  viewPath: string[],
  highlight: string | null,
  file: string | null,
  orgPaths: ReadonlyMap<string, readonly string[]> | undefined,
): void {
  useEffect(() => {
    if (!isOrgLevel) return;
    const named = buildHash("org", viewPath, { highlight, file });
    const written = buildHash("org", viewPath, { highlight, file, orgPaths });
    if (written === named || !isSameHash(location.hash, named)) return;
    history.replaceState(null, "", written);
  }, [isOrgLevel, viewPath, highlight, file, orgPaths]);
}
