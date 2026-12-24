// Loads the wasm module synchronously, because `compile()` in packages/core is
// synchronous. Plain JS with a hand-written .d.ts, so that every bundler and
// Node read it without a build step.
import { wasmModule } from "#wasm-module";

let instance;

function exportsOf() {
  instance ??= new WebAssembly.Instance(wasmModule(), {});
  return instance.exports;
}

function call(entry, input) {
  const wasm = exportsOf();
  const bytes = new TextEncoder().encode(input);
  // `alloc` can grow the memory, which detaches earlier views: make the view after it.
  const at = wasm.alloc(bytes.length);
  new Uint8Array(wasm.memory.buffer, at, bytes.length).set(bytes);
  wasm[entry]();
  const result = new Uint8Array(wasm.memory.buffer, wasm.result_ptr(), wasm.result_len());
  return JSON.parse(new TextDecoder().decode(result));
}

export function probe(input) {
  const answer = call("probe", input);
  const { touch_padding: touch } = exportsOf();
  // Padding functions compile lazily in some engines; run a few of them.
  if (touch) for (let n = 0n; n < 64n; n++) touch(n * 41n);
  return { ...answer, padded: touch !== undefined };
}

export function charClasses(source) {
  return call("char_classes", source);
}

export function krsTokens(source) {
  return call("krs_tokens", source);
}
