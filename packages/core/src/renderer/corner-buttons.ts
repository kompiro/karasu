import type { LinkEntry } from "../types/common.js";
import type { ControlAttributes, NameCardControl } from "./card-control.js";
import type { LayoutNode } from "./layout-types.js";
import { metaGlyph } from "./meta-glyphs.js";
import type { DiagramPalette } from "./palette.js";
import { DY_CENTER, el, escapeXml } from "./svg-builder.js";

const isWebLink = (link: LinkEntry): boolean => link.document === undefined;

/** What the 🔗 chip of a card counts: a document has a button of its own (#4447). */
export const webLinkCount = (links: readonly LinkEntry[]): number => links.filter(isWebLink).length;

/** The documents that the 📖 of a card stands for, a file once: its own, then its table's. */
function documentsOf(node: LayoutNode): LinkEntry[] {
  const byPath = new Map<string, LinkEntry>();
  for (const link of [...(node.properties.links ?? []), ...(node.tableLinks ?? [])]) {
    const path = link.document?.path;
    if (path !== undefined && !byPath.has(path)) byPath.set(path, link);
  }
  return [...byPath.values()];
}

/** Those of them that can be opened here. */
const openDocumentsOf = (node: LayoutNode): LinkEntry[] =>
  documentsOf(node).filter((link) => link.document?.status === "found");

const mayHaveDocumentButton = (node: LayoutNode): boolean => documentsOf(node).length > 0;

/** Whether the detail panel of a card has something to show, so that ⓘ leads to it. */
const hasPanelContent = (node: LayoutNode): boolean =>
  node.hasDescription ||
  node.linkCount > 0 ||
  mayHaveDocumentButton(node) ||
  !!node.properties.team ||
  !!node.properties.role;

/** The buttons in the top-right corner of a card, in lane order: the first is rightmost. */
export type CornerButton = "info" | "deploy" | { documents: readonly LinkEntry[] };

/**
 * Those a card draws where the viewer answers them. A static SVG has nothing to click,
 * so they would be noise there (#2420; ADR-1821 draws the same line for the category
 * controls).
 *
 * ⓘ shows when the detail panel has something to say. A container needs it because a
 * click on its body drills down; a leaf gets it too, for discoverability.
 */
export function cornerButtonsOf(node: LayoutNode, canShowDeploy: boolean): CornerButton[] {
  const buttons: CornerButton[] = [];
  if (hasPanelContent(node)) buttons.push("info");
  if (canShowDeploy) buttons.push("deploy");
  const documents = openDocumentsOf(node);
  if (documents.length > 0) buttons.push({ documents });
  return buttons;
}

/**
 * How many a card is placed for, drawn or not, so that a line takes the same route on
 * every surface (ADR-2366). Any document counts, readable here or not.
 */
export const cornerButtonPlaces = (node: LayoutNode, canShowDeploy: boolean): number =>
  Number(hasPanelContent(node)) + Number(canShowDeploy) + Number(mayHaveDocumentButton(node));

export function renderCornerButtons(
  buttons: readonly CornerButton[],
  places: readonly { cx: number; cy: number }[],
  { label: name }: LayoutNode,
  nodeId: string,
  palette: DiagramPalette,
  nameControl: NameCardControl,
): string[] {
  return buttons.map((button, slot) => {
    const { cx, cy } = places[slot];
    if (button === "info") {
      const look = { fontSize: "10px", italic: true };
      const attrs = { "data-info-button": nodeId, ...nameControl?.("controlDetails", { name }) };
      return renderIconButton(attrs, palette.textMuted, "i", look, cx, cy);
    }
    if (button === "deploy") {
      const look = { fontSize: "9px", bold: true };
      const attrs = { "data-deploy-button": nodeId, ...nameControl?.("controlDeploy", { name }) };
      return renderIconButton(attrs, palette.accent, "D", look, cx, cy);
    }
    const attrs = {
      "data-document-button": nodeId,
      ...nameControl?.("controlDocuments", { name }),
    };
    return renderDocumentButton(button.documents, attrs, places[slot], palette);
  });
}

function renderDocumentButton(
  documents: readonly LinkEntry[],
  attrs: ControlAttributes & Record<`data-${string}`, string>,
  { cx, cy }: { cx: number; cy: number },
  palette: DiagramPalette,
): string {
  return el(
    "g",
    {
      ...attrs,
      class: "krs-node-controls",
      style: "cursor: pointer",
      "pointer-events": "all",
    },
    el("title", {}, escapeXml(documents.map(({ label, url }) => label ?? url).join("\n"))),
    el("circle", { cx, cy, r: 8, fill: palette.accent }),
    metaGlyph("document", cx - 5, cy - 5, 10, "#ffffff"),
  );
}

/**
 * A top-right circular icon button — the shared `g > circle + text` affordance
 * behind the "i" info button and the "D" deploy button. The two differ only in
 * their `data-*` attribute and name (`attrs`), color, glyph, font size, and glyph emphasis
 * (`italic` vs `bold`), all threaded through params. The `<text>` attribute
 * order keeps `font-style` before `font-weight`; whichever `opts` flag is unset
 * is emitted as `undefined` and dropped by `el`, so each button's serialized
 * string stays byte-identical to the pre-merge dedicated helpers.
 *
 * - Info button (Issue #914): drawn on nodes with metadata worth surfacing in
 *   the detail panel (description, links, team, role). Container nodes get it
 *   too even though clicking the body also drills down, for discoverability.
 * - Deploy button: drawn on service/domain nodes that have at least one deploy
 *   unit realizing them, to jump to the deploy view for this node.
 */
function renderIconButton(
  attrs: ControlAttributes & Record<`data-${string}`, string>,
  color: string,
  glyph: string,
  opts: { fontSize: string; italic?: boolean; bold?: boolean },
  btnX: number,
  btnY: number,
): string {
  return el(
    "g",
    {
      ...attrs,
      // Interactive-only chrome: `stripInteractiveChrome` removes this class
      // when the live SVG is exported as a file, so a downloaded diagram
      // matches one rendered statically (#2420).
      class: "krs-node-controls",
      style: "cursor: pointer",
      "pointer-events": "all",
    },
    el("circle", {
      cx: btnX,
      cy: btnY,
      r: 8,
      fill: "transparent",
      stroke: color,
      "stroke-width": 1,
    }),
    el(
      "text",
      {
        // A picture that happens to be a letter: the name says what the button does.
        "aria-hidden": "true",
        x: btnX,
        y: btnY,
        "text-anchor": "middle",
        dy: DY_CENTER,
        fill: color,
        "font-size": opts.fontSize,
        "font-family": "sans-serif",
        "font-style": opts.italic ? "italic" : undefined,
        "font-weight": opts.bold ? "bold" : undefined,
      },
      glyph,
    ),
  );
}
