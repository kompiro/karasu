// The Rust side of `pnpm wasm-parity:render`. A unit that is not ported yet is left out.
import type { RenderSide } from "../../../scripts/wasm-parity/render/units.ts";
import { type CrossingEdge, computeCrossingMarks } from "../src/index.js";

export function renderSide(): RenderSide {
  return {
    "crossing-marks": ([edges]) => computeCrossingMarks(edges as CrossingEdge[]),
  };
}
