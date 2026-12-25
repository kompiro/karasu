// What `compile()` works out of a model as the comparison writes it down: `compiled` of
// scripts/wasm-parity/render/model-calls.ts, with the answer of the Rust.
import { compile } from "../src/index.js";

export function compiled(file: object, sheets: object[], options: object): unknown {
  const { svg, diagnostics, styleWarnings, ...result } = compile(file, sheets, options);
  const { nodeMetadata, nodeMetadataByPath, deployBlocks, facets, facetOverview } = result;
  const { styles, hasDeployDiagram, hasOrgDiagram, hasBoundaries } = result;
  return {
    ...{ svg, diagnostics, styleWarnings, styles },
    ...{ nodeMetadata, nodeMetadataByPath, deployBlocks, facets, facetOverview },
    ...{ hasDeployDiagram, hasOrgDiagram, hasBoundaries },
  };
}
