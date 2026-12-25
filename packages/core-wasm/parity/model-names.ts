// The objects of a model as the expected values name them.
import { eachOfModel } from "../../../scripts/wasm-parity/render/model-calls.ts";
import { isObject, type Json } from "../../../scripts/wasm-parity/render/render-call.ts";

/**
 * Writes a value with each object of `file` in it as `{ of: n }`. An answer of the Rust
 * names an object by its place in one of the `tables` of `krsFileOf()`: hand over the
 * object that is there.
 */
export function namesOf(file: Json): (value: unknown) => unknown {
  const numbers = new Map<object, number>();
  eachOfModel(file, (item, again) => {
    if (!again) numbers.set(item, numbers.size);
  });
  const named = (value: unknown): unknown => {
    if (!isObject(value)) return value;
    const number = numbers.get(value);
    if (number !== undefined) return { of: number };
    if (Array.isArray(value)) return value.map(named);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, named(v)]));
  };
  return named;
}
