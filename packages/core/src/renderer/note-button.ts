import { projectNotePath } from "../parser/link-url.js";
import type { LayoutNode } from "./layout-types.js";
import { metaGlyph } from "./meta-glyphs.js";
import type { DiagramPalette } from "./palette.js";
import { el } from "./svg-builder.js";

/** The note a card's 📖 button opens (SPIKE #4447). */
export const noteLinkOf = (node: LayoutNode): string | undefined =>
  node.properties.links?.find((link) => projectNotePath(link.url) !== null)?.url;

export function renderNoteButton(
  link: string,
  { cx, cy }: { cx: number; cy: number },
  palette: DiagramPalette,
): string {
  return el(
    "g",
    {
      "data-note-button": link,
      class: "krs-node-controls",
      style: "cursor: pointer",
      "pointer-events": "all",
    },
    el("title", {}, "設計ノートを開く"),
    el("circle", { cx, cy, r: 8, fill: palette.accent }),
    metaGlyph("note", cx - 5, cy - 5, 10, "#ffffff"),
  );
}
