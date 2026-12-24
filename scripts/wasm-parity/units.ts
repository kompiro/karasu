// The units the port is split into, and what one input of each looks like.

import type { Normal } from "./normalize.ts";

export type Unit = "char-classes" | "krs-lexer" | "style-lexer" | "krs-parser" | "style-parser";
export const UNITS: readonly Unit[] = [
  "char-classes",
  "krs-lexer",
  "style-lexer",
  "krs-parser",
  "style-parser",
];

/** The units the port has. A run fails when one of them is gone (TPL-2786). */
export const PORTED: readonly Unit[] = [];

/** Where an input came from; the hidden tenth is drawn from each kind separately. */
export type Kind = "model" | "recorded" | "mutated" | "nested" | "code-points" | "limits";

/**
 * What the port must do with an input:
 * - `equal`: return what the TypeScript side returns.
 * - `no-error`: return anything. An unpaired surrogate cannot cross into UTF-8.
 * - `survive`: return or throw, as long as the inputs after it still match.
 */
export type Requirement = "equal" | "no-error" | "survive";

/** Every argument of the unit's entry point: `(source, ...rest)`. */
export interface Input {
  unit: Unit;
  kind: Kind;
  args: [string, ...(string | null)[]];
  requirement: Requirement;
  hidden: boolean;
}

/**
 * What one side offers. A unit it does not have yet is left out.
 *
 * - `char-classes`: for each code point of the source the bits isWhitespace 1,
 *   isIdentStart 2, isIdentPart 4; `isBareWord` of the whole source; and the
 *   keyword names in table order with the token types they stand for.
 * - `krs-lexer`: `{ tokens, withComments }`. `style-lexer`: the token array.
 * - `krs-parser`, `style-parser`: the `ParseResult`.
 */
export type Implementation = Partial<
  Record<Unit, (source: string, ...rest: (string | undefined)[]) => unknown>
>;

/** What a side answered: `{ value }`, `{ error }`, or `{ missing }` for a unit it does not have. */
export type Answer = { value: Normal } | { error: string } | { missing: true };

/** Whether an input is satisfied, given the reference's answer and the other side's. */
export function satisfied(
  input: Input,
  expected: unknown,
  actual: string | Answer | undefined,
): boolean {
  if (actual === undefined || (typeof actual === "object" && "missing" in actual)) return false;
  if (input.requirement === "survive") return true;
  if (input.requirement === "no-error") return typeof actual === "string";
  return typeof actual === "string" && actual === expected;
}
