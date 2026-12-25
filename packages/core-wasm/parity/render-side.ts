// The Rust side of `pnpm wasm-parity:render`. A unit that is not ported yet is left out.
import { restoreModel, restoreModels } from "../../../scripts/wasm-parity/render/model-calls.ts";
import {
  type Json,
  restoreRender,
  restoreShared,
} from "../../../scripts/wasm-parity/render/render-call.ts";
import type { RenderSide } from "../../../scripts/wasm-parity/render/units.ts";
import {
  bundle,
  type CrossingEdge,
  computeCrossingMarks,
  diff,
  renderDeploy,
  renderMatrixAsSvg,
  renderOrgTreeView,
  renderOrgView,
  renderTeamDependencyGraph,
  renderView,
  resolveLabelPlacements,
  runRoutingChain,
} from "../src/index.js";
import { compiled } from "./compile.ts";
import { deployPages, orgPages } from "./other-pages.ts";
import { entityPages, systemPages } from "./system-pages.ts";
import { tables } from "./tables.ts";
import { styles as stylesOf } from "./styles.ts";

export function renderSide(): RenderSide {
  return {
    "crossing-marks": ([edges]) => computeCrossingMarks(edges as CrossingEdge[]),
    "label-placement": ([labels, nodeRects, edgeLines, frames, options]) =>
      resolveLabelPlacements(labels, nodeRects, edgeLines, frames, options),
    routing: (args) => runRoutingChain(...(args as Parameters<typeof runRoutingChain>)),
    deploy: ([slice, styles, display, options]) => {
      const [own, sheet, mode] = [slice, styles, display] as Parameters<typeof renderDeploy>;
      const diagnostics: unknown[] = [];
      const svg = renderDeploy(own, sheet, mode, {
        ...(options as object),
        diagnosticSink: diagnostics,
      });
      return { svg, diagnostics };
    },
    render: (args) => renderView(...(restoreRender(args) as Parameters<typeof renderView>)),
    matrix: (args) => ({
      svg: renderMatrixAsSvg(...(args as Parameters<typeof renderMatrixAsSvg>)),
    }),
    // The copies of one team are made one object again, as in the check of core.
    org: (args) => ({
      svg: renderOrgView(...(restoreShared(args) as Parameters<typeof renderOrgView>)),
    }),
    "org-tree": (args) => ({
      svg: renderOrgTreeView(...(args as Parameters<typeof renderOrgTreeView>)),
    }),
    "team-graph": (args) => ({
      svg: renderTeamDependencyGraph(...(args as Parameters<typeof renderTeamDependencyGraph>)),
    }),
    styles: (args) => stylesOf(...(restoreModel(args) as Parameters<typeof stylesOf>)),
    compile: (args) => compiled(...(restoreModel(args) as Parameters<typeof compiled>)),
    bundle: (args) => bundle(...(restoreModel(args) as Parameters<typeof bundle>)),
    diff: (args) => {
      const [after, sheets, options, before] = restoreModels(args) as [Json, object[], Json, Json];
      return diff(before, after, sheets, options as Parameters<typeof diff>[3]);
    },
    "system-pages": (args) => systemPages(restoreModel(args)[0] as Json),
    "entity-pages": (args) => entityPages(restoreModel(args)[0] as Json),
    "org-pages": (args) => orgPages(restoreModel(args)[0] as Json),
    "deploy-pages": (args) => deployPages(restoreModel(args)[0] as Json),
    tables: (args) => tables(restoreModel(args)[0] as Json),
  };
}
