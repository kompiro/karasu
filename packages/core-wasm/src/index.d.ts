export interface ProbeAnswer {
  bytes: number;
  utf16: number;
  chars: number;
  /** Whether the loaded module carries the padding of the host check. */
  padded: boolean;
}

/** Sends `input` through the wasm module and back. Throws where wasm cannot load. */
export function probe(input: string): ProbeAnswer;

/** The character tests per code point and the keyword table: what the comparison reads. */
export function charClasses(source: string): unknown;

/** The `.krs` tokens, without and with comments. */
export function krsTokens(source: string): unknown;

/** The functions of `packages/core/src/parser/link-url.ts`, which decide which links are safe. */
export interface LinkUrls {
  isSafeLinkUrl(url: string): boolean;
  /** The scheme with its colon, or `null` for a text that is no absolute URL. */
  parseUrlScheme(url: string): string | null;
}

/**
 * `Parser.parse`: a `ParseResult<KrsFile>`. Throws a `RangeError` where
 * declarations stand inside each other too deep.
 */
export function parseKrs(source: string, filePath: string | undefined, linkUrls: LinkUrls): unknown;

/** The `.krs.style` tokens, with the comments and blank lines before each. */
export function styleTokens(source: string): unknown;

/** `StyleParser.parse`: a `ParseResult<StyleSheet>`. */
export function parseStyle(
  source: string,
  sheetId: string | undefined,
  filePath: string | undefined,
): unknown;

/** What `computeCrossingMarks` reads of a `LayoutEdge`. */
export interface CrossingEdge {
  fromPoint: { x: number; y: number };
  toPoint: { x: number; y: number };
  waypoints?: { x: number; y: number }[];
  cyclic?: boolean;
  ghost?: boolean;
  band?: boolean;
  trunkId?: string;
  outTrunkId?: string;
  trunkJoin?: number;
}

/** `computeCrossingMarks`: the `CrossingMarks` of the edges. */
export function computeCrossingMarks(edges: readonly CrossingEdge[]): unknown;

/**
 * `resolveLabelPlacements`, called with the same arguments. `deferred` lists the
 * indexes of the labels the TypeScript version marks as such on its input.
 */
export function resolveLabelPlacements(
  labels: unknown,
  nodeRects: unknown,
  edgeLines?: unknown,
  frames?: unknown,
  options?: unknown,
): { moved: Map<number, { x: number; y: number }>; deferred: number[] };
