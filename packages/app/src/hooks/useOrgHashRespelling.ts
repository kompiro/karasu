import { useContext, useEffect } from "react";
import { buildHash, isSameHash, isSameTeamHash } from "./history-hash.js";
import { NavigationHistoryContext } from "./navigation-history.js";

/**
 * Rewrites the URL when it names the team on screen by a link the app does not
 * write for it (#4241). The history hook writes the URL when the place on
 * screen changes; the place is the same here:
 *
 * - Back, Forward or a typed URL landed on the older `#krs-org-T`;
 * - an edit gave another team the anchor in the URL, or took it away again:
 *   `#krs-org-x_y.T` opens `T` of `x/y` only while `x_y` has no `T`.
 */
export function useOrgHashRespelling(
  isOrgLevel: boolean,
  viewPath: string[],
  highlight: string | null,
  file: string | null,
  orgPaths: ReadonlyMap<string, readonly string[]> | undefined,
): void {
  const nav = useContext(NavigationHistoryContext);
  useEffect(() => {
    if (!isOrgLevel) return;
    const current = nav.hash();
    const written = buildHash("org", viewPath, { highlight, file, orgPaths });
    if (isSameHash(current, written)) return;
    const named = buildHash("org", viewPath, { highlight, file });
    if (!isSameHash(current, named) && !isSameTeamHash(current, written, orgPaths)) return;
    nav.replace(written);
  }, [nav, isOrgLevel, viewPath, highlight, file, orgPaths]);
}
