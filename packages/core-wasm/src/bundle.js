// The way of a whole model to `BundleCall` of `bundle_call.rs` and back (#4257).
import { diagnosticsOf, settingsOf, styleWarningsOf } from "./compile.js";
import { krsFileOf } from "./krs-file.js";
import { styleSheetOf } from "./style-sheet.js";

/** What the Rust reads, and the tables behind its places. */
export function bundleInputOf(krsFile, sheets, options, icons) {
  const { bundle, viewPath, styleSource } = options;
  const { file, tables } = krsFileOf(krsFile);
  const settings = settingsOf(options);
  const own = sheets.map(styleSheetOf);
  return { input: { bundle, file, sheets: own, styleSource, icons, settings, viewPath }, tables };
}

export function bundleResultOf({ styleWarnings, ...answer }, tables) {
  const result = { ...answer, diagnostics: diagnosticsOf(answer.diagnostics, tables) };
  if (styleWarnings) result.styleWarnings = styleWarningsOf(styleWarnings);
  return result;
}
