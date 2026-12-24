export interface ProbeAnswer {
  bytes: number;
  utf16: number;
  chars: number;
  /** Whether the loaded module carries the padding of the host check. */
  padded: boolean;
}

/** Sends `input` through the wasm module and back. Throws where wasm cannot load. */
export function probe(input: string): ProbeAnswer;
