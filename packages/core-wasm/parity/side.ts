// The Rust side of `pnpm wasm-parity`. A unit that is not ported yet is left out.
import type { Implementation } from "../../../scripts/wasm-parity/units.ts";
import { charClasses, krsTokens } from "../src/index.js";

export function rustSide(): Implementation {
  return {
    "char-classes": charClasses,
    "krs-lexer": krsTokens,
  };
}
