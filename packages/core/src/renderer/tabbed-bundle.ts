import { VIEW_TYPES, type ViewType } from "./bundle-views.js";
import { type DiagramPalette, type DiagramTheme, resolvePalette } from "./palette.js";
import { escapeXml } from "./svg-builder.js";
import { anchorId } from "./svg-renderer.js";

/** Matches an svg whose URL fragment opens one of its levels. */
const LEVEL_TARGETED = ":has(.krs-view:target, .krs-anchor:target)";

/**
 * Which level a fragment opens, for both bundles. A level opens by its own `id`
 * or by the `krs-anchor` in it, which carries an older spelling (#4241).
 */
export const VIEW_TARGET_CSS = `.krs-view { display: none; }
  svg:not(${LEVEL_TARGETED}) .krs-root-level { display: block; }
  .krs-view:target, .krs-view:has(> .krs-anchor:target) { display: block; }`;

export interface BundledLevel {
  element: string;
  width: number;
  height: number;
}

const TAB_HEIGHT = 32;
const TAB_WIDTH = 100;

function renderTabBar(enabledViews: Set<ViewType>): string {
  const tabs = VIEW_TYPES.map(({ type, label }, i) => {
    const x = i * TAB_WIDTH;
    const disabled = !enabledViews.has(type);
    const cssClass = disabled
      ? `krs-tab krs-tab--${type} krs-tab--disabled`
      : `krs-tab krs-tab--${type}`;
    const inner = `<rect x="${x}" y="0" width="${TAB_WIDTH}" height="${TAB_HEIGHT}"/><text x="${x + TAB_WIDTH / 2}" y="${TAB_HEIGHT / 2 + 5}" text-anchor="middle">${escapeXml(label)}</text>`;
    if (disabled) {
      return `<g class="${cssClass}">${inner}</g>`;
    }
    return `<a href="#${anchorId(type, "root")}"><g class="${cssClass}">${inner}</g></a>`;
  });
  return `<g class="krs-tab-bar">${tabs.join("")}</g>`;
}

/** Matches a link to a level of the view. Entity levels are drawn in the system pane. */
function levelOfViewTargeted(type: ViewType): string {
  const prefixes = type === "system" ? ["krs-system-", "krs-entity-"] : [`krs-${type}-`];
  return `:has(${prefixes.map((prefix) => `[id^="${prefix}"]:target`).join(", ")})`;
}

/**
 * A pane is hidden by the condition that another view is shown, never by a plain
 * `.krs-pane { display: none }`: svgo moves a rule that matches one element onto
 * that element and then deletes what it hides, so a bundle of one view came out
 * empty. (`.krs-view` still has such a rule, which empties a bundle of one level: #4286.)
 */
function buildAllViewsCss(palette: DiagramPalette, opensOn: ViewType): string {
  const views = VIEW_TYPES.map(({ type }) => ({ type, targeted: levelOfViewTargeted(type) }));
  const hidePanes = views.map(
    ({ type, targeted }) =>
      `svg${type === opensOn ? LEVEL_TARGETED : ""}:not(${targeted}) .krs-pane--${type} { display: none; }`,
  );
  const activeTabs = [
    `svg:not(${LEVEL_TARGETED}) .krs-tab--${opensOn} rect`,
    ...views.map(({ type, targeted }) => `svg${targeted} .krs-tab--${type} rect`),
  ];
  return `
  ${VIEW_TARGET_CSS}
  ${hidePanes.join("\n  ")}
  .krs-tab-bar rect { fill: ${palette.surfaceBg}; stroke: ${palette.border}; stroke-width: 1; }
  .krs-tab-bar text { fill: ${palette.textSubtle}; font-family: sans-serif; font-size: 12px; }
  .krs-tab--disabled rect { fill: ${palette.canvasBg}; }
  .krs-tab--disabled text { fill: ${palette.mutedBorder}; }
  .krs-tab:not(.krs-tab--disabled) { cursor: pointer; }
  .krs-tab:not(.krs-tab--disabled) rect { fill: ${palette.surfaceBg}; }
  .krs-tab:not(.krs-tab--disabled) text { fill: ${palette.textPrimary}; }
  ${activeTabs.join(",\n  ")} { fill: ${palette.border}; }
  .krs-back-button rect { fill: ${palette.border}; stroke: ${palette.textMuted}; stroke-width: 1; }
  .krs-back-button text { fill: ${palette.textPrimary}; font-family: sans-serif; font-size: 13px; }
  .krs-back-button { cursor: pointer; }
`.trim();
}

/** A bundle's pane: the levels of one view, and whether its tab opens it. */
export interface BundlePane {
  type: ViewType;
  levels: readonly BundledLevel[];
  hasTab: boolean;
}

/**
 * Puts the panes under one tab bar. The bundle opens on the first view that has
 * a tab, in tab order (system, deploy, org), as the app does (ADR-766).
 *
 * Returns null if no pane has a tab.
 */
export function assembleTabbedBundle(
  panes: readonly BundlePane[],
  theme?: DiagramTheme,
): string | null {
  const enabledViews = new Set(panes.filter((p) => p.hasTab).map((p) => p.type));
  const opensOn = VIEW_TYPES.find(({ type }) => enabledViews.has(type))?.type;
  if (opensOn === undefined) return null;

  const levels = panes.flatMap((p) => p.levels);
  // At least as wide as the tab bar: an icon-mode diagram can be narrower (#4353).
  const totalWidth = Math.max(VIEW_TYPES.length * TAB_WIDTH, ...levels.map((l) => l.width));
  const paneHeight = Math.max(...levels.map((l) => l.height));
  const totalHeight = TAB_HEIGHT + paneHeight;

  // Each pane is a viewport of the area below the tab bar, so a level's 100%
  // height is that area and not the whole canvas, whose bottom would be cut off.
  const panesXml = panes
    .filter((p) => p.levels.length > 0)
    .map(
      ({ type, levels: own }) =>
        `<svg class="krs-pane krs-pane--${type}" y="${TAB_HEIGHT}" width="${totalWidth}" height="${paneHeight}">${own.map((l) => l.element).join("")}</svg>`,
    )
    .join("");
  const css = buildAllViewsCss(resolvePalette(theme), opensOn);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" width="${totalWidth}" height="${totalHeight}"><style>${css}</style>${renderTabBar(enabledViews)}${panesXml}</svg>`;
}
