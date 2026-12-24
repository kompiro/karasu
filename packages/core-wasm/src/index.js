// Loads the wasm module synchronously, because `compile()` in packages/core is
// synchronous. Plain JS with a hand-written .d.ts, so that every bundler and
// Node read it without a build step.
import { wasmModule } from "#wasm-module";
import { restoreKrsFile, restoreStyleSheet } from "./restore.js";

let instance;
/** What the running `parseKrs` was given to judge link URLs with. */
let isSafeLinkUrl;

/** Decodes unsigned `at` and `length`, which wasm hands over as signed numbers. */
function textAt(memory, at, length) {
  const bytes = new Uint8Array(memory.buffer, at >>> 0, length >>> 0);
  // Without `ignoreBOM` a mark at the start would be dropped.
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}

function exportsOf() {
  if (!instance) {
    const made = new WebAssembly.Instance(wasmModule(), {
      host: {
        is_safe_link_url: (at, length) =>
          isSafeLinkUrl(textAt(made.exports.memory, at, length)) ? 1 : 0,
      },
    });
    instance = made;
  }
  return instance.exports;
}

/** Hands `inputs` over back to back and returns the answer of `entry`. */
function call(entry, inputs, ...args) {
  const wasm = exportsOf();
  const encoder = new TextEncoder();
  const encoded = inputs.map((input) => encoder.encode(input));
  try {
    const total = encoded.reduce((sum, bytes) => sum + bytes.length, 0);
    // `alloc` can grow the memory, which detaches earlier views: make the view after it.
    let at = wasm.alloc(total) >>> 0;
    for (const bytes of encoded) {
      new Uint8Array(wasm.memory.buffer, at, bytes.length).set(bytes);
      at += bytes.length;
    }
    wasm[entry](...args.map((arg) => arg(encoded)));
    return JSON.parse(textAt(wasm.memory, wasm.result_ptr(), wasm.result_len()));
  } catch (error) {
    // A trap leaves the instance half-way through a call: the next call starts a new one.
    instance = undefined;
    throw error;
  }
}

/** {@link call} for the parsers, which read the source and the file's path if there is one. */
function callParser(entry, source, filePath) {
  const hasFilePath = filePath !== undefined;
  return call(
    entry,
    hasFilePath ? [source, filePath] : [source],
    ([sourceBytes]) => sourceBytes.length,
    () => (hasFilePath ? 1 : 0),
  );
}

export function probe(input) {
  const answer = call("probe", [input]);
  const { touch_padding: touch } = exportsOf();
  // Padding functions compile lazily in some engines; run a few of them.
  if (touch) for (let n = 0n; n < 64n; n++) touch(n * 41n);
  return { ...answer, padded: touch !== undefined };
}

export function charClasses(source) {
  return call("char_classes", [source]);
}

export function krsTokens(source) {
  return call("krs_tokens", [source]);
}

export function styleTokens(source) {
  return call("style_tokens", [source]);
}

export function parseKrs(source, filePath, linkUrls) {
  const outer = isSafeLinkUrl;
  isSafeLinkUrl = linkUrls.isSafeLinkUrl;
  let answer;
  try {
    answer = callParser("parse_krs", source, filePath);
  } finally {
    isSafeLinkUrl = outer;
  }
  if (answer.tooDeepAfter !== undefined) {
    throw new RangeError(`Declarations are nested more than ${answer.tooDeepAfter} levels deep`);
  }
  return restoreKrsFile(answer, linkUrls.parseUrlScheme);
}

export function parseStyle(source, sheetId, filePath) {
  return restoreStyleSheet(callParser("parse_style", source, filePath), sheetId);
}

export function computeCrossingMarks(edges) {
  const read = edges.map((edge) => ({
    fromPoint: edge.fromPoint,
    toPoint: edge.toPoint,
    waypoints: edge.waypoints,
    cyclic: edge.cyclic,
    ghost: edge.ghost,
    band: edge.band,
    trunkId: edge.trunkId,
    outTrunkId: edge.outTrunkId,
    trunkJoin: edge.trunkJoin,
  }));
  const answer = call("crossing_marks", [JSON.stringify(read)]);
  if (answer === null) throw new TypeError("The edges are not a list of laid out edges");
  return answer;
}
