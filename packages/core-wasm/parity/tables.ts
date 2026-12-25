// The tables of a model as the comparison writes them down: `tables` of
// scripts/wasm-parity/render/model-calls.ts, with the answer of the Rust.
import { matrixOptionsOf } from "../../../scripts/wasm-parity/render/model-calls.ts";
import type { Json } from "../../../scripts/wasm-parity/render/render-call.ts";
import { modelTables } from "../src/index.js";
import { rootsOf } from "./system-pages.ts";

const mapOf = (entries: unknown) => new Map(entries as [string, Json][]);

export function tables(file: Json): unknown {
  const { matrices, teams } = modelTables(file, matrixOptionsOf(rootsOf(file)));
  return {
    matrices: matrices.map((matrix) => ({
      ...matrix,
      cells: new Map(
        [...mapOf(matrix.cells)].map(([key, cell]) => [
          key,
          { ...cell, recognized: new Set(cell.recognized as string[]) },
        ]),
      ),
      rowTotals: mapOf(matrix.rowTotals),
      columnTotals: mapOf(matrix.columnTotals),
    })),
    teams,
  };
}
