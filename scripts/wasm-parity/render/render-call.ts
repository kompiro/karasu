// A call of `render()` as plain values (#4257), for the units that take all of it.
//
// Recorded arguments: `render()`'s own seven, without the diagnostic sink and with
// - the styles of the nodes on the page only: a call carries the whole model's
// - `SAME` on edges the view slice holds more than once. The renderer tells such an
//   edge by the object, so a copy per place would be another edge.

import { createHash } from "node:crypto";
import { REVIEWED } from "./reviewed-now.ts";
import type { CoreParts } from "./units.ts";

export type Json = Record<string, unknown>;
/** Objects with the same number are one object. */
export const SAME = "sameObject";

export const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null;

/** Calls `visit` on every object below `value`, on a shared one each time it is met. */
function walk(value: unknown, visit: (node: Json) => void): void {
  if (!isObject(value)) return;
  if (value instanceof Map) {
    for (const v of value.values()) walk(v, visit);
    return;
  }
  if (!Array.isArray(value)) visit(value);
  for (const v of Object.values(value)) walk(v, visit);
}

const isEdge = (node: Json) =>
  typeof node.from === "string" && typeof node.to === "string";

/** `value` with the objects in `same` numbered, wherever they stand, a key of a Map too. */
export function copy(value: unknown, same: Map<unknown, number>): unknown {
  if (!isObject(value) || value instanceof Set) return value;
  if (Array.isArray(value)) return value.map((v) => copy(v, same));
  if (value instanceof Map) {
    return new Map([...value].map(([k, v]) => [copy(k, same), copy(v, same)]));
  }
  const out: Json = {};
  for (const [k, v] of Object.entries(value)) out[k] = copy(v, same);
  const number = same.get(value);
  if (number !== undefined) out[SAME] = number;
  return out;
}

/** The last segment of a node path as its key spells it: `Shop."a.b"` gives `"a.b"`. */
const lastSegment = (key: string) =>
  /(?:"(?:[^"\\]|\\.)*"|[^."]*)$/.exec(key)?.[0] ?? key;

export function ownStyles(styles: Json, slice: unknown): Json {
  const ids = new Set<string>();
  // A deploy container is named by the node it holds the units of.
  walk(slice, ({ id, serviceId }) => {
    for (const name of [id, serviceId]) {
      if (typeof name === "string") ids.add(name).add(JSON.stringify(name));
    }
  });
  const own = (field: string, idOf: (key: string) => string) =>
    new Map(
      [...((styles[field] ?? []) as Map<string, unknown>)].filter(([key]) =>
        ids.has(idOf(key)),
      ),
    );
  // `id@annotation` is the id with a variant; an id may hold an `@` itself.
  const bare = (key: string) =>
    ids.has(key) ? key : key.slice(0, key.lastIndexOf("@"));
  return {
    ...styles,
    nodes: own("nodes", bare),
    paintedColors: own("paintedColors", bare),
    layoutHints: own("layoutHints", bare),
    nodesByPath: own("nodesByPath", lastSegment),
    paintedColorsByPath: own("paintedColorsByPath", lastSegment),
    layoutHintsByPath: own("layoutHintsByPath", lastSegment),
    warnings: [],
  };
}

/** Models up to this many nodes have every call written down. */
const SMALL_MODEL = 12;

/**
 * Whether to write a call down. A large model is drawn a page at a time, each with
 * the whole model behind it, so its calls are kept in proportion to its size.
 */
function kept(
  slice: Json,
  styles: Json,
  display: unknown,
  options: Json | undefined,
): boolean {
  const size = (styles.nodesByPath as Map<string, unknown>).size;
  if (size <= SMALL_MODEL) return true;
  const { id } = (slice.containerNode ?? {}) as Json;
  const ids = (slice.childNodes as Json[]).map((node) => node.id);
  const page = JSON.stringify([id, ids, size, display, options?.groupBy]);
  const draw =
    createHash("md5").update(page).digest().readUInt32LE(0) / 2 ** 32;
  return draw < SMALL_MODEL / size;
}

export function captureRender(
  args: unknown[],
): { args: unknown[] } | undefined {
  const [slice, styles, deployed, owners, display, links, options] = args as [
    Json,
    Json,
    unknown,
    unknown,
    unknown,
    unknown,
    Json | undefined,
  ];
  if (REVIEWED.size === 0 && !kept(slice, styles, display, options))
    return undefined;
  const seen = new Set<Json>();
  const same = new Map<unknown, number>();
  walk(slice, (node) => {
    if (!isEdge(node)) return;
    if (seen.has(node) && !same.has(node)) same.set(node, same.size);
    seen.add(node);
  });
  const {
    diagnosticSink: _,
    styleSheets,
    legendUsage,
    ...rest
  } = options ?? {};
  // Only a legend reads the sheets and what the file uses.
  const legends = (rest.legends as unknown[] | undefined)?.length
    ? { styleSheets, legendUsage }
    : {};
  return {
    args: [
      copy(slice, same),
      ownStyles(styles, slice),
      deployed,
      owners,
      display,
      links,
      options && { ...rest, ...legends },
    ],
  };
}

/**
 * A test's own call of `layout()`, as the call of `render()` that lays out the same
 * slice with the same settings. The functions it was given are left out: `render()`
 * brings its own.
 */
export function captureLayout(
  args: unknown[],
  core: CoreParts,
): { args: unknown[] } | undefined {
  const [slice, options = {}] = args as [unknown, Json | undefined];
  // `render()` itself is calling, and is written down already.
  if (options.withheldLabels !== undefined) return undefined;
  const {
    ownerIndex,
    displayMode,
    layoutHints,
    layoutHintsByPath,
    edgeDirections,
    ...rest
  } = options;
  const {
    facetMembership: _,
    facetMembershipByPath: __,
    facetOrder: ___,
    ...own
  } = rest;
  const edges = new Map(
    [...((edgeDirections as Map<string, string> | undefined) ?? [])].map(
      ([key, direction]) => [
        key,
        { ...(core.blankStyles.defaultEdgeStyle as Json), direction },
      ],
    ),
  );
  const styles = {
    ...core.blankStyles,
    edges,
    layoutHints: layoutHints ?? new Map(),
    layoutHintsByPath: layoutHintsByPath ?? new Map(),
  };
  const plain = Object.fromEntries(
    Object.entries(own).filter(([, value]) => typeof value !== "function"),
  );
  return captureRender([
    slice,
    styles,
    undefined,
    ownerIndex,
    displayMode,
    undefined,
    plain,
  ]);
}

/**
 * Makes the encoded copies of a shared object one object, so that a change to it
 * is a change everywhere: `restoreShared` keeps the first copy only.
 */
export function joinShared<T>(whole: T): T {
  const byNumber = new Map<unknown, unknown>();
  const join = (value: unknown): unknown => {
    if (!isObject(value)) return value;
    const first = byNumber.get(value[SAME]);
    if (first !== undefined) return first;
    if (value[SAME] !== undefined) byNumber.set(value[SAME], value);
    for (const [k, v] of Object.entries(value)) value[k] = join(v);
    return value;
  };
  return join(whole) as T;
}

/** The options in encoded arguments, made where the call gave none. */
export function optionsAt(args: unknown[], at: number): Json {
  const given = args[at] as Json | undefined;
  if (given === undefined || given.$ === "undefined") args[at] = {};
  return args[at] as Json;
}

/** Undoes `SAME` in a decoded value. */
export function restoreShared<T>(whole: T): T {
  const byNumber = new Map<unknown, unknown>();
  const restore = (value: unknown): unknown => {
    if (!isObject(value) || value instanceof Set) return value;
    if (value instanceof Map) {
      return new Map([...value].map(([k, v]) => [restore(k), restore(v)]));
    }
    if (Array.isArray(value)) return value.map(restore);
    const { [SAME]: number, ...own } = value;
    if (number !== undefined && byNumber.has(number))
      return byNumber.get(number);
    for (const [k, v] of Object.entries(own)) own[k] = restore(v);
    if (number !== undefined) byNumber.set(number, own);
    return own;
  };
  return restore(whole) as T;
}

export const restoreRender = ([slice, ...rest]: unknown[]): unknown[] => [
  restoreShared(slice),
  ...rest,
];
