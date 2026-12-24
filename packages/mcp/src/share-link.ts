// The app's `#s=` link. The model rides in the fragment, which a browser never
// sends to a server, so the link stores and reveals nothing (ADR-1783).
import { buildShareUrl } from "../../app/src/utils/inline-share.js";

const APP = { origin: "https://karasu.kompiro.dev", pathname: "/" };

// The agent has to repeat the link character by character, so a long one costs
// more than it is worth and is easy to get wrong.
const MAX_LINK_LENGTH = 8000;

export function shareLink(krs: string): string | undefined {
  const url = buildShareUrl({ krs }, APP);
  return url.length <= MAX_LINK_LENGTH ? url : undefined;
}
