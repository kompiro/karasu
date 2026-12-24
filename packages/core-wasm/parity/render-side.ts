// The Rust side of `pnpm wasm-parity:render`. A unit that is not ported yet is left out.
import { restoreRender } from "../../../scripts/wasm-parity/render/render-call.ts";
import type { RenderSide } from "../../../scripts/wasm-parity/render/units.ts";
import {
  type CrossingEdge,
  computeCrossingMarks,
  renderMatrixAsSvg,
  renderView,
  resolveLabelPlacements,
  runRoutingChain,
} from "../src/index.js";

export function renderSide(): RenderSide {
  return {
    "crossing-marks": ([edges]) => computeCrossingMarks(edges as CrossingEdge[]),
    "label-placement": ([labels, nodeRects, edgeLines, frames, options]) =>
      resolveLabelPlacements(labels, nodeRects, edgeLines, frames, options),
    routing: (args) => runRoutingChain(...(args as Parameters<typeof runRoutingChain>)),
    render: (args) => renderView(...(restoreRender(args) as Parameters<typeof renderView>)),
    matrix: (args) => ({
      svg: renderMatrixAsSvg(...(args as Parameters<typeof renderMatrixAsSvg>)),
    }),
  };
}
