import type { LinkEntry } from "@karasu-tools/core";
import { LISTED_LABEL } from "./edge-detail.js";
import { triggerBlobDownload } from "./trigger-download.js";

/** Classes of chrome only the live preview can honour. */
const INTERACTIVE_CHROME_CLASSES = [
  // ⊖ buttons + hover frames of the collapsible categories (Issue #1821).
  "krs-category-controls",
  // ⊕/⊖ of the team frames (Issue #1858) and of the services (Issue #1921).
  "krs-group-controls",
  "krs-expand-controls",
  // Per-node i / D buttons in the card's corner lane (Issue #2420).
  "krs-node-controls",
];

const BUTTON_ATTRIBUTES = ["role", "tabindex", "aria-label"];

/** An edge that says where its document is in the app, for the detail panel to open. */
const EDGE_WITH_DOCUMENT = /data-edge-links="[^"]*&quot;document&quot;/;

/** The label of a line that lists what it stands for, as a button. */
const LISTING_BUTTON = /data-(?:domain-edges|folded-relations)="[^"]*" role="button"/;

/**
 * Strip interactive chrome from a live-preview SVG before it leaves the app as
 * a file. Static outputs that are rendered fresh (all-layers / drill-down /
 * `/render` / CLI) never contain it; only the live system view does, and the
 * plain "Export SVG" reuses that live SVG — so without this the exported file
 * would carry controls nothing can click (TPL-1001). So does the place in the app of a
 * document that an edge links to: a file opens none (#4479). The link and team chips of a
 * card stay, and the label of a line, as they are text, and are no buttons there (#4495).
 *
 * The ⊕ stub of an already-collapsed category is content, not chrome, so it is
 * kept. So is the card of a folded group, which is no button there (#4539); a `database`
 * canvas and an entity view come here with every group open (#4540, #4541). SVGs with no
 * chrome at all are returned untouched (no re-serialize).
 */
export function stripInteractiveChrome(svg: string): string {
  const hasChrome =
    INTERACTIVE_CHROME_CLASSES.some((cls) => svg.includes(cls)) || LISTING_BUTTON.test(svg);
  if (!hasChrome && !EDGE_WITH_DOCUMENT.test(svg)) return svg;
  try {
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    if (doc.querySelector("parsererror")) return svg;
    doc
      .querySelectorAll(INTERACTIVE_CHROME_CLASSES.map((cls) => `.${cls}`).join(", "))
      .forEach((node) => node.remove());
    for (const chip of doc.querySelectorAll(
      `[data-link-button], [data-team-button], ${LISTED_LABEL}`,
    )) {
      for (const name of BUTTON_ATTRIBUTES) chip.removeAttribute(name);
    }
    for (const card of doc.querySelectorAll(".krs-group-stub")) {
      for (const name of [...BUTTON_ATTRIBUTES, "style"]) card.removeAttribute(name);
    }
    for (const edge of doc.querySelectorAll("[data-edge-links]")) {
      const links: LinkEntry[] = JSON.parse(edge.getAttribute("data-edge-links") ?? "[]");
      const written = links.map(({ url, label }) => ({ url, label }));
      edge.setAttribute("data-edge-links", JSON.stringify(written));
    }
    return new XMLSerializer().serializeToString(doc.documentElement);
  } catch {
    return svg;
  }
}

export function downloadSvg(svg: string, filename: string): void {
  triggerBlobDownload(stripInteractiveChrome(svg), "image/svg+xml", filename);
}
