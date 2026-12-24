// The Rust side of `pnpm wasm-parity:render`. A unit that is not ported yet is left out.
import type { RenderSide } from "../../../scripts/wasm-parity/render/units.ts";
import {
  type CrossingEdge,
  computeCrossingMarks,
  resolveLabelPlacements,
  runRoutingChain,
} from "../src/index.js";

export function renderSide(): RenderSide {
  return {
    "crossing-marks": ([edges]) => computeCrossingMarks(edges as CrossingEdge[]),
    "label-placement": ([labels, nodeRects, edgeLines, frames, options]) =>
      resolveLabelPlacements(labels, nodeRects, edgeLines, frames, options),
    routing: (args) => runRoutingChain(...(args as Parameters<typeof runRoutingChain>)),
  };
}
