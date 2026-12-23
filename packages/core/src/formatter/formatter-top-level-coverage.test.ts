import { describe, it, expect } from "vitest";
import { format } from "./formatter.js";
import {
  bareOnlyWords,
  HOSTILE_RESPELLINGS,
  withHostileIds,
  type HostileRespelling,
} from "../testing/hostile-ids.js";
import { Parser } from "../parser/parser.js";
import { createEmptyKrsFile } from "../types/ast.js";
import type { KrsFile } from "../types/ast.js";

// Exhaustiveness guard for the formatter's top-level emit list (#2076).
//
// `Printer.printFile` enumerates the top-level arrays of `KrsFile` by hand. An
// array left out of that list is not a cosmetic gap — the construct is parsed,
// then silently discarded, so `karasu fmt` destroys source the parser accepted.
// Six constructs were dropped this way (`boundary`, `legend`, `client`,
// `database`, `queue`, `storage`); a top-level `database` file, which
// `karasu translate --from db` emits by design, formatted to nothing at all.
//
// Rather than pin down only the six, this test derives the expected coverage
// from `KrsFile` itself: every array-valued key must have a fixture here, and
// every fixture must survive a format round-trip. Adding a new top-level
// construct to `KrsFile` without wiring it into the formatter fails this test.
//
// See TPL-1101 (round-trip guarantee) and ADR-2076.

/**
 * One `.krs` sample per array-valued `KrsFile` key. Each sample must populate
 * the keyed array when parsed — asserted below, so a fixture that silently
 * stopped exercising its construct is caught too.
 *
 * `satisfies` (not a type annotation) is load-bearing: it checks the key set
 * against `KrsFile` while keeping the literal keys visible. Annotating this as
 * `Record<string, string>` would make the check vacuous, since an index
 * signature is assignable to any `Record<union, string>`.
 */
const FIXTURES = {
  styleImports: `@import "default.krs.style"\nsystem S {}\n`,
  nodeImports: `import { A } from "other.krs"\nsystem S {}\n`,
  systems: `system S {\n  service A { label "A" }\n}\n`,
  services: `service A {\n  label "A"\n}\n`,
  clients: `client C [web] {\n  label "C"\n}\n`,
  domains: `domain D {\n  label "D"\n}\n`,
  databases: `database DB {\n  label "DB"\n}\n`,
  queues: `queue Q {\n  label "Q"\n}\n`,
  storages: `storage St {\n  label "St"\n}\n`,
  deploys: `deploy P {\n  oci api {\n    runtime "Node.js 20"\n  }\n}\n`,
  organizations: `organization O {\n  team T { label "T" }\n}\n`,
  boundaries: `system S {\n  service A { label "A" }\n}\nboundary g {\n  label "G"\n  contains A\n}\n`,
  facets: `facet pii {\n  label "PII"\n  description "Handled per ADR-1421"\n  link "https://example.com/adr/1421" "ADR-1421"\n}\n`,
  legends: `system S {\n  service A { label "A" }\n}\nlegend system "Colors" {\n  swatch #ff0000 "hot"\n  ref @deprecated "going away"\n  ref [external] "third party"\n}\n`,
} satisfies Record<ArrayKeys<KrsFile>, string>;

/** Array-valued keys of `KrsFile` — the set `FIXTURES` must cover exactly. */
type ArrayKeys<T> = {
  [K in keyof T]-?: T[K] extends readonly unknown[] ? K : never;
}[keyof T];

/** Array-valued keys of a fresh `KrsFile` — the set the formatter must cover. */
function topLevelArrayKeys(): string[] {
  const empty = createEmptyKrsFile() as unknown as Record<string, unknown>;
  return Object.keys(empty).filter((key) => Array.isArray(empty[key]));
}

describe("formatter top-level coverage", () => {
  it("has a fixture for every array-valued KrsFile key", () => {
    // Sorted so a failure reads as a plain set difference.
    expect(Object.keys(FIXTURES).sort()).toEqual(topLevelArrayKeys().sort());
  });

  for (const [key, src] of Object.entries(FIXTURES)) {
    it(`round-trips top-level ${key} through format()`, () => {
      const before = Parser.parse(src);
      expect(before.diagnostics.filter((d) => d.severity === "error")).toEqual([]);

      // The fixture must actually exercise the construct it is named for.
      const beforeArray = (before.value as unknown as Record<string, unknown[]>)[key];
      expect(beforeArray.length).toBeGreaterThan(0);

      const formatted = format(src);
      const after = Parser.parse(formatted);
      expect(after.diagnostics.filter((d) => d.severity === "error")).toEqual([]);

      // The construct survived — this is the assertion #2076 was failing.
      const afterArray = (after.value as unknown as Record<string, unknown[]>)[key];
      expect(afterArray.length).toBe(beforeArray.length);

      // And it survived intact, not merely in count (TPL-1101).
      expect(stripLocations(after.value)).toEqual(stripLocations(before.value));

      // Idempotent at the text level.
      expect(format(formatted)).toBe(formatted);
    });
  }

  it("preserves declaration order when top-level kinds are interleaved", () => {
    const src = [
      `database DB { label "DB" }`,
      `system S { service A { label "A" } }`,
      `legend "Colors" { swatch #ff0000 "hot" }`,
      `boundary g { contains A }`,
      `queue Q { label "Q" }`,
    ].join("\n\n");

    const out = format(src);
    const order = ["database DB", "system S", "legend", "boundary g", "queue Q"].map((needle) =>
      out.indexOf(needle),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

// TPL-2707: the same fixtures again, with every id in them respelled so it
// needs quotes (`withHostileIds`). The formatter has to quote an id wherever it
// prints one; an emit path that prints an id bare without asking `quoteId`
// writes a spelling the parser reads back differently. The table above makes a
// new top-level construct bring a fixture, so it joins this check too. It does
// not make the construct's own fields appear in the fixture: those are forced
// by `formatter-property-coverage.test.ts`.
describe("formatter top-level coverage with ids that need quotes", () => {
  // The words the parser takes no quoted spelling for, so the respelling leaves
  // them alone. An import name is one (`import { "A" }` is a parse error), so
  // no fixture can make `renderImport` need the quotes `quoteId` would add.
  it("respells every bare word but the closed vocabulary and the import names", () => {
    const left = Object.entries(FIXTURES).map(([key, src]) => [key, bareOnlyWords(src)] as const);
    expect(Object.fromEntries(left.filter(([, words]) => words.length > 0))).toEqual({
      nodeImports: ["A"],
      clients: ["web"],
      legends: ["#ff0000", "deprecated", "external"],
    });
  });

  const respellings = Object.keys(HOSTILE_RESPELLINGS) as HostileRespelling[];
  for (const [key, src] of Object.entries(FIXTURES)) {
    it.each(respellings)(
      `round-trips the ${key} fixture with every id respelled: %s`,
      (respelling) => {
        for (const hostile of withHostileIds(src, respelling)) {
          expect(hostile).not.toBe(src);
          const before = Parser.parse(hostile);
          expect(before.diagnostics.filter((d) => d.severity === "error")).toEqual([]);

          const formatted = format(hostile);
          const after = Parser.parse(formatted);
          expect(after.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
          expect(stripLocations(after.value)).toEqual(stripLocations(before.value));
          expect(format(formatted)).toBe(formatted);
        }
      },
    );
  }
});

// Local copy of the location-stripping helper used by formatter.test.ts, kept
// here so this guard file stands alone.
function stripLocations<T>(node: T): T {
  if (Array.isArray(node)) {
    return node.map((item) => stripLocations(item)) as unknown as T;
  }
  if (node instanceof Map) {
    return new Map([...node.entries()].map(([k, v]) => [k, stripLocations(v)])) as unknown as T;
  }
  if (node !== null && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key === "loc") continue;
      out[key] = stripLocations(value);
    }
    return out as T;
  }
  return node;
}
