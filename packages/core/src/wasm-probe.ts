import { probe } from "@karasu-tools/core-wasm";

/**
 * Host check of the Rust port (#4257, phase 1): loading core loads the wasm
 * module too, synchronously, and leaves the outcome on `globalThis` where a
 * browser, an extension host or a Worker can be asked for it. A failure is
 * recorded, not thrown, so a host that refuses wasm still renders.
 */
interface WasmProbe {
  ok: boolean;
  ms: number;
  detail: string;
}

const SAMPLE = "鴉🐦 karasu";
const EXPECTED = JSON.stringify({ bytes: 14, utf16: 10, chars: 9 });

function runProbe(): WasmProbe {
  const start = performance.now();
  try {
    const { padded, ...counts } = probe(SAMPLE);
    const answer = JSON.stringify(counts);
    const ms = performance.now() - start;
    return { ok: answer === EXPECTED, ms, detail: `${answer} padded=${padded}` };
  } catch (error) {
    return { ok: false, ms: performance.now() - start, detail: String(error) };
  }
}

/** @public Read by functions/wasm-probe.ts and the host check. */
export const wasmProbe: WasmProbe = runProbe();
Object.assign(globalThis, { __karasuWasmProbe: wasmProbe });
if (
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.KARASU_WASM_PROBE
) {
  // eslint-disable-next-line no-console -- opt-in output of the host check
  console.error(`karasu wasm probe: ${JSON.stringify(wasmProbe)}`);
}
