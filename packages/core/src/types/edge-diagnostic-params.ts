/**
 * The params of the codes about how an edge or a link is written, a part of
 * `DiagnosticParamsByCode`.
 */
export interface EdgeDiagnosticParams {
  "edge-source-mismatch": { from: string; parentId: string };
  "duplicate-edge-id": { authorId: string };
  "duplicate-edge-label": { label: string };
  "two-way-edge": { written: string; arrow: string };
  "ambiguous-edge-base": { fromId: string; toId: string; arrow: "->" | "-->"; base: string };
  // A label written below its edge's target, or below its link's URL (#3766).
  "label-on-later-line": { construct: "edge" | "link" };
}
