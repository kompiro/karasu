// The way of two models to `DiffCall` of `diff_call.rs` and back (#4257).
import { choicesOf, diagnosticsOf } from "./compile.js";
import { krsFileOf } from "./krs-file.js";
import { styleSheetOf } from "./style-sheet.js";

/** What the Rust reads, and the tables behind the places of each side. */
export function diffInputOf(before, after, sheets, options, icons) {
  const sides = { before: krsFileOf(before), after: krsFileOf(after) };
  const { settings, page } = choicesOf(options);
  const { diagramType, ...own } = page;
  const input = {
    ...{ before: sides.before.file, after: sides.after.file },
    ...{ sheets: sheets.map(styleSheetOf), icons, diagramType, settings, page: own },
  };
  return { input, tables: { before: sides.before.tables, after: sides.after.tables } };
}

function viewOf({ svg, diagnostics, nodeDiff, nodeDiffByPath, edgeDiff }, tables) {
  return {
    svg,
    diagnostics: diagnostics.flatMap(({ side, ...own }) => diagnosticsOf([own], tables[side])),
    nodeDiff: new Map(nodeDiff),
    ...(nodeDiffByPath && { nodeDiffByPath: new Map(nodeDiffByPath) }),
    edgeDiff: new Map(edgeDiff),
  };
}

export function diffResultOf(answer, tables) {
  if (!answer.views) return viewOf(answer, tables);
  const views = Object.entries(answer.views).map(([name, view]) => [name, viewOf(view, tables)]);
  // Only the files themselves can have some for the whole.
  return { svg: answer.svg, diagnostics: [], views: Object.fromEntries(views) };
}
