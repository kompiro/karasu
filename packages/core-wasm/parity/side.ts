// The Rust side of `pnpm wasm-parity`. A unit that is not ported yet is left out.
import type { Implementation } from "../../../scripts/wasm-parity/units.ts";
import * as linkUrls from "../../core/src/parser/link-url.ts";
import { charClasses, krsTokens, parseKrs, parseStyle, styleTokens } from "../src/index.js";

export function rustSide(): Implementation {
  return {
    "char-classes": charClasses,
    "krs-lexer": krsTokens,
    "style-lexer": styleTokens,
    "krs-parser": (source, filePath) => parseKrs(source, filePath, linkUrls),
    "style-parser": (source, sheetId, filePath) => parseStyle(source, sheetId, filePath),
  };
}
