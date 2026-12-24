// Faults planted in the TypeScript side to show that the comparison sees each
// kind of mistake a port can make (TPL-2598). `run.ts --self-test` runs them.
import type { Implementation, Unit } from "./units.ts";

type Json = { [key: string]: unknown };

/** Applies `change` to every object below `root`, once each. */
function each(root: unknown, change: (node: Json) => void): void {
  const seen = new Set<object>();
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (value instanceof Map || value instanceof Set) return void [...value.values()].forEach(walk);
    change(value as Json);
    Object.values(value).forEach(walk);
  };
  walk(root);
}

/** For each UTF-16 offset of `source`, how many UTF-8 bytes come before it. */
function utf8Offsets(source: string): number[] {
  const offsets = [0];
  let bytes = 0;
  for (const ch of source) {
    const point = ch.codePointAt(0) ?? 0;
    if (ch.length === 2) offsets.push(bytes);
    bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
    offsets.push(bytes);
  }
  return offsets;
}

interface Fault {
  /** The units whose comparison must see it. */
  units: Unit[];
  /** `previous` is the source of the call before. */
  plant: (value: unknown, source: string, previous: string) => void;
}

export const FAULTS: Record<string, Fault> = {
  "diagnostics in another order": {
    units: ["krs-parser", "style-parser"],
    plant: (value) => {
      (value as { diagnostics?: unknown[] }).diagnostics?.reverse();
    },
  },
  "offsets counted in UTF-8 bytes": {
    units: ["krs-lexer", "style-lexer", "krs-parser", "style-parser"],
    plant: (value, source) => {
      const bytes = utf8Offsets(source);
      each(value, (node) => {
        if (typeof node.offset === "number") node.offset = bytes[node.offset];
      });
    },
  },
  "Map entries in another order": {
    units: ["krs-parser"],
    plant: (value) => {
      const file = (value as { value?: Json }).value ?? {};
      for (const [key, map] of Object.entries(file)) {
        if (map instanceof Map) file[key] = new Map([...map].reverse());
      }
    },
  },
  "a dropped tag": {
    units: ["krs-parser", "style-parser"],
    plant: (value) =>
      each(value, (node) => {
        if (Array.isArray(node.tags) && node.tags.length > 0) node.tags = node.tags.slice(1);
      }),
  },
  "-0 read as 0": {
    units: ["style-parser"],
    plant: (value) =>
      each(value, (node) => {
        for (const [key, v] of Object.entries(node)) if (Object.is(v, -0)) node[key] = 0;
      }),
  },
  "the sheet id left out": {
    units: ["style-parser"],
    plant: (value) => each(value, (node) => delete node.sheetId),
  },
  "a dropped symbol": {
    units: ["krs-lexer"],
    plant: (value) =>
      each(value, (node) => {
        if (Array.isArray(node.tokens)) {
          node.tokens = (node.tokens as Json[]).filter(
            (token) => !/\p{So}/u.test(String(token.value)),
          );
        }
      }),
  },
  "a dropped Latin-1 sign": {
    units: ["krs-lexer"],
    plant: (value) =>
      each(value, (node) => {
        if (Array.isArray(node.tokens)) {
          node.tokens = (node.tokens as Json[]).filter((token) => token.value !== "\u00a7");
        }
      }),
  },
  "a joiner cut from a Bengali word": {
    units: ["krs-lexer", "style-lexer"],
    plant: (value) =>
      each(value, (node) => {
        if (typeof node.value === "string") {
          node.value = node.value.replace(/(\p{scx=Bengali})\u200d/gu, "$1");
        }
      }),
  },
  "declarations in another order": {
    units: ["style-parser"],
    plant: (value) =>
      each(value, (node) => {
        if (node.declarationLocs === undefined) return;
        node.properties = Object.fromEntries(Object.entries(node.properties as Json).reverse());
      }),
  },
  "a wrong answer after a very deep input": {
    units: ["krs-lexer", "style-lexer", "krs-parser", "style-parser"],
    plant: (value, _source, previous) => {
      if (/^\{{20000}/.test(previous)) each(value, (node) => delete node.loc);
    },
  },
  "one character in the wrong class": {
    units: ["char-classes"],
    plant: (value, source) => {
      // U+1E030 MODIFIER LETTER CYRILLIC SMALL A, new in Unicode 15.
      const at = Array.from(source).indexOf("\u{1e030}");
      if (at !== -1) (value as { classes: number[] }).classes[at] = 0;
    },
  },
};

export function withFault(side: Implementation, name: string): Implementation {
  const fault = FAULTS[name];
  if (fault === undefined) throw new Error(`no fault named ${name}`);
  let last = "";
  return Object.fromEntries(
    Object.entries(side).map(([unit, entry]) => [
      unit,
      (source: string, ...rest: (string | undefined)[]) => {
        const previous = last;
        last = source;
        const value = entry(source, ...rest);
        fault.plant(value, source, previous);
        return value;
      },
    ]),
  );
}
