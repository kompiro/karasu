import type { DiagramPalette } from "./palette.js";
import { levelLink } from "./svg-builder.js";

/** The button in the corner of a drill-down level that leads to the level above it. */
export function renderBackButton(parentAnchor: string): string {
  const button = `<g class="krs-back-button" transform="translate(20, 10)"><rect x="0" y="0" width="80" height="26" rx="4"/><text x="40" y="17" text-anchor="middle">&#x2190; Back</text></g>`;
  return levelLink(parentAnchor, { tabindex: "0" }, button);
}

export function backButtonCss(palette: DiagramPalette): string {
  return `.krs-back-button rect { fill: ${palette.border}; stroke: ${palette.textMuted}; stroke-width: 1; }
  .krs-back-button text { fill: ${palette.textPrimary}; font-family: sans-serif; font-size: 13px; }
  .krs-back-button { cursor: pointer; }`;
}
