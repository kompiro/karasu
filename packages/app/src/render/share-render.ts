// oxlint-disable-next-line no-restricted-imports -- a share payload is one `{krs, style}` text in the query, with no files beside it to import from (TPL-239)
import { compile } from "@karasu-tools/core";
// oxlint-disable-next-line no-restricted-imports -- a share payload is one `{krs, style}` text in the query, with no files beside it to import from (TPL-239)
import { buildAllViewsSvg } from "@karasu-tools/core";
import {
  type DiagramType,
  type DiagramTheme,
  type DisplayMode,
  DEFAULT_OGP_BACKGROUND,
  parseOgpBackground,
  withoutPictures,
  wrapSvgForOgpFrame,
} from "@karasu-tools/core";
import { decodeShare } from "../utils/inline-share.js";

/**
 * Static render endpoint for karasu-nest (design:
 * ADR-1783, "static SVG endpoint").
 *
 * Turns a share payload (`?s=<encoded {krs, style}>`, the same bundle the Share
 * button produces) into a standalone SVG for README embedding / OGP. Unlike the
 * inline-share fragment, the payload here travels in the QUERY so the server can
 * read and render it.
 *
 * Framework-agnostic: returns a plain result that the Cloudflare Pages Function
 * (`functions/render.ts`) maps onto a `Response`. Kept here (app `src`, fully
 * unit-tested) rather than in the thin function so the logic is testable without
 * the Workers runtime.
 */
interface ShareRenderResult {
  status: number;
  contentType: string;
  body: string;
}

const PLAIN = "text/plain; charset=utf-8";
const SVG = "image/svg+xml; charset=utf-8";

function parseView(raw: string | null): DiagramType | null | "invalid" {
  if (raw === null) return null; // absent → bundled all-views
  if (raw === "system" || raw === "deploy" || raw === "org") return raw;
  return "invalid";
}

function parseTheme(raw: string | null): DiagramTheme | undefined {
  return raw === "light" || raw === "dark" ? raw : undefined;
}

function parseDisplayMode(raw: string | null): DisplayMode | undefined {
  return raw === "icon" || raw === "shape" ? raw : undefined;
}

/**
 * Render a share payload to SVG.
 *
 * Query params: `s` (required, encoded payload), `view` (system|deploy|org;
 * omit for the bundled all-views diagram), `theme` (light|dark), `displayMode`
 * (icon|shape). Status: 200 SVG, 400 bad request, 422 source has errors.
 */
export function renderSharePayload(params: URLSearchParams): ShareRenderResult {
  const s = params.get("s");
  if (!s) return { status: 400, contentType: PLAIN, body: "Missing 's' query parameter." };

  const payload = decodeShare(s);
  if (payload === null) {
    return { status: 400, contentType: PLAIN, body: "Invalid or corrupt 's' payload." };
  }

  const view = parseView(params.get("view"));
  if (view === "invalid") {
    return {
      status: 400,
      contentType: PLAIN,
      body: "Invalid 'view'. Must be system, deploy, or org.",
    };
  }

  const theme = parseTheme(params.get("theme"));
  const displayMode = parseDisplayMode(params.get("displayMode"));

  try {
    const result = view
      ? compile(payload.krs, { diagramType: view, styleSource: payload.style, displayMode, theme })
      : buildAllViewsSvg(payload.krs, payload.style, displayMode, undefined, theme);

    const errorCount = result.diagnostics.filter((d) => d.severity === "error").length;
    if (errorCount > 0) {
      return {
        status: 422,
        contentType: PLAIN,
        body: `Cannot render: the shared source has ${errorCount} error(s).`,
      };
    }
    return { status: 200, contentType: SVG, body: result.svg };
  } catch (err) {
    return {
      status: 422,
      contentType: PLAIN,
      body: `Render error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** How resvg sizes the image: to a width, or at the SVG's own size. */
export type RasterFit = { mode: "width"; value: number } | { mode: "original" };

declare const SHARE_PNG_SVG: unique symbol;

/**
 * An SVG only {@link sharePngSource} makes. The `/render` rasterizer
 * (`functions/_lib/share-raster.ts`) accepts nothing else, so every PNG the
 * Pages Function draws is one the raster-input guard
 * (`scripts/ci/raster-input.test.ts`, TPL-1799) runs over the whole corpus: a
 * caller cannot hand resvg the all-views SVG, whose `:target` tabs draw as an
 * empty body, without a cast that says so.
 */
export type SharePngSvg = string & { readonly [SHARE_PNG_SVG]: true };

/** What `/render?format=png` hands resvg, or the answer when there is nothing to draw. */
export type SharePngSource =
  | { status: 200; svg: SharePngSvg; fitTo: RasterFit; background: string | undefined }
  | ShareRenderResult;

const positiveCapped = (raw: string | null): number | undefined => {
  const value = Number(raw);
  // Capped so a huge `?width=` can't trigger a giant allocation.
  return Number.isFinite(value) && value > 0 ? Math.min(value, 4096) : undefined;
};

/**
 * Choose the SVG `/render?format=png` rasterizes and how to fit it. Everything
 * the Pages Function does before resvg lives here, so the raster-input guard
 * (`scripts/ci/raster-input.test.ts`, TPL-1799) checks the SVG this picks and
 * not one the test picked.
 *
 * The SVG files of the author's `shape`s are left out of it; their cards are drawn.
 *
 * Query params as {@link renderSharePayload}, plus `width` / `height` (capped
 * at 4096), `bg` (a hex colour: `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`;
 * anything else is ignored, #3773), and `fit=contain` (with width and height:
 * letterbox the whole diagram into a fixed frame, for OGP cards that would
 * otherwise crop a width-fit portrait diagram to its top band).
 */
export function sharePngSource(params: URLSearchParams): SharePngSource {
  // The default (no `view`) SVG is the bundled all-views diagram, whose CSS
  // `:target` tab navigation is interactive: rasterized to a static PNG it
  // shows only the tab bar with an empty body. PNG needs one concrete view, so
  // default to `system` when none is given. (SVG keeps the all-views default.)
  const own = new URLSearchParams(params);
  if (!own.get("view")) own.set("view", "system");

  const result = renderSharePayload(own);
  if (result.status !== 200) return result;
  // A browser draws an author's SVG at the reader's cost. Here it would be at ours: a
  // file of a few kilobytes can hold filters that take resvg seconds (#4501).
  const drawing = withoutPictures(result.body);

  const width = positiveCapped(own.get("width"));
  const height = positiveCapped(own.get("height"));
  // Validated before it reaches the frame's SVG attribute or resvg (#3773).
  const background = parseOgpBackground(own.get("bg"));
  if (own.get("fit") === "contain" && width && height) {
    const svg = wrapSvgForOgpFrame(drawing, width, height, background ?? DEFAULT_OGP_BACKGROUND);
    return {
      status: 200,
      svg: svg as SharePngSvg,
      fitTo: { mode: "width", value: width },
      background,
    };
  }
  const fitTo: RasterFit = width ? { mode: "width", value: width } : { mode: "original" };
  return { status: 200, svg: drawing as SharePngSvg, fitTo, background };
}
