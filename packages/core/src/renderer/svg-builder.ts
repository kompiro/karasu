/**
 * JSX-inspired SVG element builder.
 * Provides a declarative API for constructing SVG markup strings.
 *
 * Usage:
 *   el("rect", { x: 0, y: 0, width: 100, height: 50, fill: "#fff" })
 *   el("g", { opacity: 0.8 }, el("circle", { cx: 50, cy: 50, r: 20 }))
 */

import type { LegendBlock, LegendEntry, LegendRefTarget, LegendViewScope } from "../types/ast.js";
import type { StyleRule, StyleSelector, StyleSheet } from "../types/style.js";
import { type LegendUsage, legendRefHasUsage } from "../legend/usage.js";
import { flattenSheetsInCascadeOrder, mergeInCascadeOrder } from "../style/cascade.js";
import type { DiagramPalette } from "./palette.js";
import { charDisplayWidth } from "./rendering-constants.js";

type AttrValue = string | number | undefined | null | false;
type Attrs = Record<string, AttrValue>;

// SVG text/attribute escaping. Deliberately does NOT escape `'` — SVG output
// only uses double-quoted attributes. The draw.io exporter has its own variant
// (exporter/drawio/mxgraph-builder.ts) that additionally escapes `'` because
// mxGraph style strings are apostrophe-sensitive; do not merge the two.
function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Build an SVG element string, similar to `createElement` / `h()`.
 */
/**
 * Vertical text placement, as a `dy` offset instead of `dominant-baseline`.
 *
 * `dominant-baseline` is in the SVG text module, and rasterizers outside the
 * browser drop it silently — the text then sits on its baseline, which for a
 * label centred in a card is 3 to 4.5px too high at the sizes karasu emits
 * (measured in Chromium at 9 / 11 / 13px). `dy` in em units is core SVG 1.1 and
 * survives everywhere.
 *
 * The em factors are what reproduce the attributes they replace, measured
 * against Chromium from 9 to 20px: the centred one lands within 0.35px of
 * `central`, the hanging one within 0.6px of `hanging`. They cannot be exact —
 * `central` centres on the font's own ascent/descent midpoint, which an em
 * constant only approximates — and that residue is the price of portability.
 * See ADR-2473.
 */
export const DY_CENTER = "0.35em";
export const DY_HANGING = "0.73em";

export function el(tag: string, attrs: Attrs, ...children: string[]): string {
  const attrStr = Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
    .join("");

  if (children.length === 0) {
    return `<${tag}${attrStr}/>`;
  }
  return `<${tag}${attrStr}>${children.join("\n")}</${tag}>`;
}

/** Declares the prefix {@link levelLink} writes. Belongs on the root of an svg with such links. */
export const XLINK_NS_ATTR = 'xmlns:xlink="http://www.w3.org/1999/xlink"';

/**
 * A link to a level of the same file. The target is written twice, because svgo's
 * defaults delete a plain `href` from an `<a>` and keep `xlink:href` (#4286).
 * Browsers follow either, and prefer `href`.
 */
export function levelLink(anchor: string, attrs: Attrs, ...children: string[]): string {
  return el("a", { href: `#${anchor}`, "xlink:href": `#${anchor}`, ...attrs }, ...children);
}

/**
 * The root of a drawing of this size. It declares the prefix of {@link levelLink}
 * when a link is in it, without which the file is not XML. A label cannot look like
 * a link here, because its quotes are escaped.
 */
export function svgRoot(width: number, height: number, ...children: string[]): string {
  const content = children.join("\n");
  const xlink = content.includes(' xlink:href="') ? ` ${XLINK_NS_ATTR}` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${xlink}>${content}</svg>`;
}

export { escapeXml };

/**
 * Return `{ "data-diff-state": state }` when `state` is set, or an empty
 * object. Used by renderers to stamp per-element diff state on wrapper
 * groups without branching at each call site.
 */
export function diffStateAttr(state: string | undefined): Record<string, string> {
  return state ? { "data-diff-state": state } : {};
}

/**
 * Truncate text to fit within a given pixel width, adding "…" if truncated.
 * CJK characters (code point > U+2E80) are counted as 1.5× charWidth.
 * The "…" glyph is reserved from maxWidth so the full output always fits.
 */
export function truncateToWidth(
  text: string,
  maxWidth: number,
  charWidth: number,
  cjkWidth?: number,
): string {
  // Reserve room for "…" so the truncated result always fits within maxWidth.
  const textBudget = maxWidth - charWidth;
  const chars = [...text];
  let width = 0;
  for (let i = 0; i < chars.length; i++) {
    const cw = charDisplayWidth(chars[i], charWidth, cjkWidth);
    if (width + cw > textBudget) {
      return chars.slice(0, i).join("") + "…";
    }
    width += cw;
  }
  return text;
}

/**
 * Wrap text into multiple lines that fit within a given pixel width.
 * Returns up to `maxLines` lines; the last line is truncated with "…" if text remains.
 * CJK characters (code point > U+2E80) are counted as 1.5× charWidth.
 * On the last line, "…" is reserved from maxWidth so the output always fits.
 *
 * Line breaks prefer the last space in the line (#2366 PoC), so Latin words
 * stay whole; text with no spaces (CJK, identifiers) still breaks per char.
 */
export function wrapToWidth(
  text: string,
  maxWidth: number,
  charWidth: number,
  maxLines: number,
  cjkWidth?: number,
): string[] {
  const chars = [...text];
  const lines: string[] = [];
  let lineStart = 0;
  let lineWidth = 0;
  let lastSpace = -1;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cw = charDisplayWidth(ch, charWidth, cjkWidth);
    if (lineWidth + cw > maxWidth) {
      if (lines.length === maxLines - 1) {
        // Last allowed line: reserve room for "…" so the output fits within maxWidth.
        const lastLineBudget = maxWidth - charWidth;
        let j = i;
        let lastLineWidth = lineWidth;
        while (j > lineStart && lastLineWidth > lastLineBudget) {
          j--;
          const prevCw = charDisplayWidth(chars[j], charWidth, cjkWidth);
          lastLineWidth -= prevCw;
        }
        lines.push(chars.slice(lineStart, j).join("") + "…");
        return lines;
      }
      // Break at the most recent space when there is one; the space itself
      // is consumed by the break. An overflowing space IS a word boundary:
      // break right here and consume it, otherwise the next line would start
      // with the carried space, `lastSpace > lineStart` would reject it, and
      // the following word would split per-char (review of #2399).
      let breakEnd = i;
      let nextStart = i;
      if (ch === " ") {
        nextStart = i + 1;
      } else if (lastSpace > lineStart) {
        breakEnd = lastSpace;
        nextStart = lastSpace + 1;
      }
      lines.push(chars.slice(lineStart, breakEnd).join(""));
      lineStart = nextStart;
      lineWidth = 0;
      lastSpace = -1;
      for (let j = nextStart; j <= i; j++) {
        if (chars[j] === " ") lastSpace = j;
        lineWidth += charDisplayWidth(chars[j], charWidth, cjkWidth);
      }
    } else {
      if (ch === " ") lastSpace = i;
      lineWidth += cw;
    }
  }

  // Push the remainder; empty input still yields [""] (historical contract).
  if (lineStart < chars.length || lines.length === 0) {
    lines.push(chars.slice(lineStart).join(""));
  }

  return lines;
}

/**
 * Options for {@link renderIconCard}.
 * All text values (titleText, descText) are pre-truncated by the caller;
 * this function XML-escapes them internally.
 */
interface IconCardOptions {
  /** Card position */
  x: number;
  y: number;
  /** Node ID for `data-node-id` attribute — XML-escaped internally */
  nodeId: string;
  /** Extra attributes on the wrapper `<g>` (e.g. `data-has-children`, `style`) */
  wrapperAttrs?: Attrs;
  /** Background rect dimensions */
  width: number;
  height: number;
  /** Background rect style */
  rectFill?: string;
  rectStroke?: string;
  rectStrokeWidth?: number | string;
  rectRx?: number;
  /** Pre-rendered pictogram SVG string (inserted between rect and title) */
  pictogram?: string;
  /** Title text — pre-truncated, XML-escaped here */
  titleText: string;
  titleX: number;
  titleY: number;
  titleAttrs?: Attrs;
  /** Description text — pre-truncated, XML-escaped here; omitted if falsy */
  descText?: string;
  descX?: number;
  descY?: number;
  descAttrs?: Attrs;
  /** Pre-rendered SVG appended last (drawn on top), e.g. an annotation badge */
  overlay?: string;
}

/**
 * Renders an icon-mode card as an SVG group containing a background rect,
 * an optional pictogram, a title text, and an optional description text.
 *
 * Used by org-renderer for team and member icon cards.
 */
export function renderIconCard(opts: IconCardOptions): string {
  const {
    x,
    y,
    nodeId,
    wrapperAttrs,
    width,
    height,
    rectFill,
    rectStroke,
    rectStrokeWidth,
    rectRx,
    pictogram,
    titleText,
    titleX,
    titleY,
    titleAttrs,
    descText,
    descX,
    descY,
    descAttrs,
    overlay,
  } = opts;

  const parts: string[] = [
    el("rect", {
      width,
      height,
      fill: rectFill,
      stroke: rectStroke,
      "stroke-width": rectStrokeWidth,
      rx: rectRx,
    }),
  ];

  if (pictogram) parts.push(pictogram);

  parts.push(el("text", { x: titleX, y: titleY, ...titleAttrs }, escapeXml(titleText)));

  if (descText) {
    parts.push(el("text", { x: descX, y: descY, ...descAttrs }, escapeXml(descText)));
  }

  if (overlay) parts.push(overlay);

  return el(
    "g",
    {
      transform: `translate(${x},${y})`,
      "data-node-id": escapeXml(nodeId),
      ...wrapperAttrs,
    },
    ...parts,
  );
}

// ─── Legend footer ────────────────────────────────────────────────────────

const LEGEND_LEFT_PAD = 24;
const LEGEND_TOP_PAD = 16;
const LEGEND_BOTTOM_PAD = 16;
const LEGEND_BLOCK_GAP = 12;
const LEGEND_TITLE_HEIGHT = 22;
const LEGEND_ENTRY_HEIGHT = 22;
const LEGEND_SWATCH_SIZE = 16;
const LEGEND_LABEL_GAP = 12;
// Legend chrome colors are theme-driven (see renderer/palette.ts):
//   palette.legendBg / legendBorder / legendText / legendMuted.
// `legendMuted` doubles as the fallback swatch for refs whose target
// appears on a real node but no `.krs.style` rule paints them — e.g.
// semantic-only annotations like `[human]` (Issue #999).

interface LegendFooter {
  /** SVG group positioned at y=0 in its own local coordinate space. */
  svg: string;
  height: number;
}

/**
 * Render scopes that are the top level of a view type. An unscoped legend
 * (`legend { ... }`) appears exactly there — never on drill-down levels,
 * whose scopes (`service` / `domain`) must be opted into explicitly.
 */
const TOP_LEVEL_SCOPES: ReadonlySet<LegendViewScope> = new Set(["system", "deploy", "org"]);

/**
 * Exact-match scope switching (Issue #1513): each render depth shows only
 * the legends declared for precisely that scope — no cross-depth stacking.
 * `legend system` does not appear on a service drill-down, and
 * `legend service` does not appear at the system top level.
 */
export function legendScopeMatches(
  scope: LegendViewScope | undefined,
  renderScope: LegendViewScope,
): boolean {
  if (scope === undefined) return TOP_LEVEL_SCOPES.has(renderScope);
  return scope === renderScope;
}

/**
 * Render a legend footer band that lists every legend block applicable to
 * `scope`. Caller is responsible for positioning the returned `svg` group
 * at y=mainHeight and extending its outer `<svg>` viewBox by `height`.
 *
 * Returns `null` when no legend block applies to `scope` — the renderer
 * should skip the footer entirely in that case.
 *
 * Selector resolution mirrors the resolver's `legend-ref-unresolved`
 * detection (`resolver/vocabulary-warnings.ts`): the matching style rules are merged
 * through the shared cascade (`style/cascade.ts`) and supply the swatch
 * color. Refs with no node usage *and* no matching rule are skipped so a
 * stale reference does not silently emit a colorless square. Refs that *are*
 * in use but have no painting rule fall back to a neutral swatch so the
 * legend stays informative for semantic-only annotations like `[human]`
 * (Issue #999).
 */
export function buildLegendFooter(
  legends: LegendBlock[],
  scope: LegendViewScope,
  sheets: StyleSheet[],
  width: number,
  palette: DiagramPalette,
  usage?: LegendUsage,
  /**
   * A block the renderer synthesizes rather than the author declaring it — the
   * facet overlay's colour key (#2174).
   *
   * Deliberately **not** filtered by `scope`: an authored legend is scoped so a
   * drill level shows only its own vocabulary, but the overlay's colours are on
   * screen at whatever level the reader is looking at, and a colour whose meaning
   * is not stated is worse than no colour. So the band is drawn when either an
   * authored block applies **or** this one is present.
   */
  extraBlock?: { title?: string; rows: { color: string; label: string }[] },
): LegendFooter | null {
  const applicable = legends.filter((l) => legendScopeMatches(l.scope, scope));
  const extra = extraBlock && extraBlock.rows.length > 0 ? extraBlock : undefined;
  if (applicable.length === 0 && !extra) return null;

  // Flattened once for the whole footer: the global `sourceIndex` is what makes
  // a user rule outrank a builtin one at equal specificity, and it only exists
  // after the sheets are joined (#2445).
  const rules = flattenSheetsInCascadeOrder(sheets);

  const blocks: { title?: string; rows: { color: string; label: string }[] }[] = [];
  let totalRows = 0;
  let totalTitles = 0;
  for (const legend of applicable) {
    const rows: { color: string; label: string }[] = [];
    for (const entry of legend.entries) {
      const color = resolveLegendEntryColor(entry, rules, usage, palette);
      if (color === null) continue;
      rows.push({ color, label: entry.label });
    }
    if (rows.length === 0) continue;
    blocks.push({ title: legend.title, rows });
    if (legend.title) totalTitles++;
    totalRows += rows.length;
  }
  // Appended last so the author's own legend keeps the top of the band; the
  // overlay key is viewer state and reads as an addendum to what was authored.
  if (extra) {
    blocks.push(extra);
    if (extra.title) totalTitles++;
    totalRows += extra.rows.length;
  }
  if (blocks.length === 0) return null;

  const innerHeight =
    LEGEND_TOP_PAD +
    totalTitles * LEGEND_TITLE_HEIGHT +
    totalRows * LEGEND_ENTRY_HEIGHT +
    Math.max(0, blocks.length - 1) * LEGEND_BLOCK_GAP +
    LEGEND_BOTTOM_PAD;

  const parts: string[] = [];
  // Background band + top separator
  parts.push(
    el("rect", {
      x: 0,
      y: 0,
      width,
      height: innerHeight,
      fill: palette.legendBg,
    }),
  );
  parts.push(
    el("line", {
      x1: 0,
      y1: 0,
      x2: width,
      y2: 0,
      stroke: palette.legendBorder,
      "stroke-width": 1,
    }),
  );

  let cursor = LEGEND_TOP_PAD;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.title) {
      parts.push(
        el(
          "text",
          {
            x: LEGEND_LEFT_PAD,
            y: cursor + LEGEND_TITLE_HEIGHT - 6,
            fill: palette.legendMuted,
            "font-size": "12px",
            "font-family": "sans-serif",
            "font-weight": "bold",
          },
          escapeXml(block.title),
        ),
      );
      cursor += LEGEND_TITLE_HEIGHT;
    }
    for (const row of block.rows) {
      const swatchY = cursor + (LEGEND_ENTRY_HEIGHT - LEGEND_SWATCH_SIZE) / 2;
      parts.push(
        el("rect", {
          // Classed so the swatch is addressable on its own: `fill` values like
          // `transparent` also appear on container frames and fill-less nodes,
          // so a document-wide search cannot tell you what the legend painted.
          class: "legend-swatch",
          x: LEGEND_LEFT_PAD,
          y: swatchY,
          width: LEGEND_SWATCH_SIZE,
          height: LEGEND_SWATCH_SIZE,
          fill: row.color,
          stroke: palette.legendBorder,
          "stroke-width": 1,
          rx: 3,
        }),
      );
      parts.push(
        el(
          "text",
          {
            x: LEGEND_LEFT_PAD + LEGEND_SWATCH_SIZE + LEGEND_LABEL_GAP,
            y: cursor + LEGEND_ENTRY_HEIGHT - 7,
            fill: palette.legendText,
            "font-size": "12px",
            "font-family": "sans-serif",
          },
          escapeXml(row.label),
        ),
      );
      cursor += LEGEND_ENTRY_HEIGHT;
    }
    if (i < blocks.length - 1) cursor += LEGEND_BLOCK_GAP;
  }

  return {
    svg: el("g", { class: "legend-footer" }, ...parts),
    height: innerHeight,
  };
}

function resolveLegendEntryColor(
  entry: LegendEntry,
  rules: StyleRule[],
  usage: LegendUsage | undefined,
  palette: DiagramPalette,
): string | null {
  if (entry.kind === "swatch") return entry.color;
  return resolveLegendRefColor(entry.target, rules, usage, palette);
}

function resolveLegendRefColor(
  target: LegendRefTarget,
  rules: StyleRule[],
  usage: LegendUsage | undefined,
  palette: DiagramPalette,
): string | null {
  // The swatch and the node it stands for are one appearance, so they read the
  // same cascade (`style/cascade.ts`) — only *which* rules match differs, since
  // a legend ref names a selector rather than a node. `mergeInCascadeOrder` is
  // per-property for a reason: picking a single "best" rule and reading its
  // background-color/badge-color used to lose the swatch in icon mode
  // (Issue #1001), because the icon-theme rule (`service { shape: url(...) }`)
  // tied on specificity, won as best by being declared later, and set no color.
  const merged = mergeInCascadeOrder(
    rules.filter((rule) => ruleMatchesTarget(rule.selector, target)),
  );

  // Prefer background-color for the main swatch; fall back to badge-color
  // (annotation rules in the builtin sheet often paint via badge-color).
  //
  // A fill-less kind (`background-color: transparent`, e.g. builtin `usecase`
  // since #2421) is identified on the canvas by its border, so that is what its
  // swatch has to show — taking the transparent fill at face value would paint
  // an invisible square and read as a dropped entry.
  const fill = merged["background-color"];
  const painted =
    fill === "transparent"
      ? (merged["border-color"] ?? merged["badge-color"])
      : (fill ?? merged["badge-color"]);
  if (painted) return painted;
  // No painting rule (or matching rule that doesn't paint). If the target
  // is in use on at least one node, the ref is still semantically valid —
  // emit a neutral fallback swatch rather than silently dropping the
  // entry. If the target is unused, the resolver has already emitted
  // `legend-ref-unresolved`; we drop it here too.
  if (usage && legendRefHasUsage(target, usage)) return palette.legendMuted;
  return null;
}

function ruleMatchesTarget(selector: StyleSelector, target: LegendRefTarget): boolean {
  switch (target.kind) {
    case "annotation":
      return selector.annotations.includes(target.name);
    case "tag":
      return selector.tags.includes(target.name);
    case "selector": {
      const sel = target.selector;
      // A bare `#<id>` ref names an entity without naming its kind, and this
      // function cannot see what kind that entity turned out to be. A compound
      // like `team#<id>` (#2269) only applies when the kinds agree, so treating
      // it as a match here would paint the swatch from a rule the card itself
      // refused — one entity, two appearances (TPL-2234). Decline instead: the
      // swatch falls back rather than showing a colour nothing on the canvas has.
      if (sel.startsWith("#")) {
        return selector.id === sel.slice(1) && selector.nodeType === undefined;
      }
      if (sel.startsWith(".")) return false;
      return selector.nodeType === sel;
    }
  }
}
