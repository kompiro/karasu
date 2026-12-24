// The Rust side of `pnpm wasm-parity:render`. A unit that is not ported yet is left out.
import type { RenderSide } from "../../../scripts/wasm-parity/render/units.ts";
import { resolveLabelPlacements } from "../src/index.js";

export function renderSide(): RenderSide {
  return {
    "label-placement": ([labels, nodeRects, edgeLines, frames, options]) =>
      resolveLabelPlacements(labels, nodeRects, edgeLines, frames, options),
  };
}
