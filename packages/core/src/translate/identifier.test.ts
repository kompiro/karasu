import { describe, it, expect } from "vitest";
import { Parser } from "../parser/parser.js";
import {
  canonicalId,
  canonicalReference,
  finishId,
  isKrsId,
  isKrsKeyword,
  pascalWords,
  reserveId,
  reserveIds,
} from "./identifier.js";

// #3790: every id a translator emits goes through identifier.ts. These pin
// what the one canonicalization does with names karasu does not control.

describe("canonicalId", () => {
  it.each([
    ["Orders }", "Orders"],
    ["x}", "X"],
    ["{id}", "Id"],
    ["Orders API", "OrdersAPI"],
    ["order-items", "OrderItems"],
    ["order_items", "OrderItems"],
    ["  spaced  out  ", "SpacedOut"],
    ["orders_", "Orders_"],
    ["orders__", "Orders_"],
    ["orders -_", "Orders_"],
    ["2fa_codes", "_2faCodes"],
    ["注文 API", "注文API"],
    ["café", "Café"],
    // The shapes TPL-3480 names: a quote, a backslash, an arrow, a `#`.
    ['say "hi"', "SayHi"],
    ["a\\b", "AB"],
    ["a->b", "AB"],
    ["#ff0000", "Ff0000"],
    // A keyword is lower-case; the upper-cased first letter makes it an id.
    ["service", "Service"],
    ["store", "Store"],
  ])("%j → %j", (raw, expected) => {
    expect(canonicalId(raw)).toBe(expected);
    expect(isKrsId(expected)).toBe(true);
  });

  it.each(["", "}}}", " { } ", "___", "́"])("%j has nothing usable", (raw) => {
    expect(canonicalId(raw)).toBeUndefined();
  });

  it("returns undefined for a value that is not a string", () => {
    expect(canonicalId(undefined)).toBeUndefined();
    expect(canonicalId(42)).toBeUndefined();
  });
});

describe("pascalWords / finishId", () => {
  it("keeps a leading digit inside a compound id, where it is not leading", () => {
    // `GET /2fa` was `Get2fa` before #3790 and stays so.
    expect(finishId(`Get${pascalWords("2fa")}`)).toBe("Get2fa");
    expect(finishId(pascalWords("2fa"))).toBe("_2fa");
  });
});

// The ids translate emitted before #3790 that parsed must not change. The two
// functions below are the derivations the translators used before: openapi /
// db (`toPascalCase`) and wrangler (`toIdentifier`).
function legacyToPascalCase(str: string): string {
  return str
    .trim()
    .replace(/[^a-zA-Z0-9]+(.)/g, (_, ch: string) => ch.toUpperCase())
    .replace(/^(.)/, (ch: string) => ch.toUpperCase());
}

// The unanchored test is as it was: `0a` came out as `0a`, which did not parse.
function legacyToIdentifier(raw: string): string | undefined {
  const parts = raw.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (parts.length === 0) return undefined;
  const pascal = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
  return /[A-Za-z_]/.test(pascal) ? pascal : `_${pascal}`;
}

/** Every string of length 1..3 over an alphabet of the shapes that matter. */
function corpus(): string[] {
  const alphabet = ["a", "B", "z", "0", "7", "_", "-", " ", ".", "}", "{", "/"];
  const out: string[] = [];
  const walk = (prefix: string, depth: number) => {
    if (depth === 0) return;
    for (const ch of alphabet) {
      out.push(prefix + ch);
      walk(prefix + ch, depth - 1);
    }
  };
  walk("", 3);
  return out;
}

describe("ids that parsed before #3790 do not change", () => {
  const names = [
    ...corpus(),
    "orders",
    "Orders",
    "order-items",
    "order_items",
    "OrderItems",
    "oRders",
    "v1",
    "my-api-server",
    "Pet Store API",
    "users2fa",
  ];

  // The corpus is ASCII. Outside ASCII the old toPascalCase kept a letter only
  // when it followed a dropped one (`注文` → `文`); canonicalId keeps them all.
  it("toPascalCase: canonicalId equals the old id wherever the old id parsed", () => {
    const parsed = names.filter((name) => isKrsId(legacyToPascalCase(name)));
    // A name with no letter or digit (`_`, `-_`) gave the bare id `_`; it has
    // nothing usable now, so the translator's fallback name is used.
    const usable = (name: string) => /[\p{L}\p{N}]/u.test(legacyToPascalCase(name));
    expect(parsed.filter(usable).map((name) => [name, canonicalId(name)])).toEqual(
      parsed.filter(usable).map((name) => [name, legacyToPascalCase(name)]),
    );
    expect(parsed.filter((name) => !usable(name)).map(canonicalId)).toEqual(
      parsed.filter((name) => !usable(name)).map(() => undefined),
    );
    expect(parsed.length).toBeGreaterThan(500);
  });

  // The two old derivations disagreed on a trailing `_`: toPascalCase kept it
  // and toIdentifier dropped it. canonicalId keeps it (the test above), so a
  // wrangler binding named `DB_` now gives `DB_`, not `DB`.
  it("wrangler toIdentifier: canonicalId equals the old id wherever the old id parsed, but a trailing _", () => {
    const compared = names.filter((name) => {
      const legacy = legacyToIdentifier(name);
      return legacy !== undefined && isKrsId(legacy) && !name.trimEnd().endsWith("_");
    });
    expect(compared.map((name) => [name, canonicalId(name)])).toEqual(
      compared.map((name) => [name, legacyToIdentifier(name)]),
    );
  });
});

describe("canonicalReference", () => {
  // Already a reference: kept (exact), including a lower-case or `_` id and a
  // quoted id, which resolved before #3790 and must still. Whitespace between
  // the tokens is dropped; the path names the same node.
  it.each([
    ["OrderService", "OrderService"],
    ["order_service", "order_service"],
    ["Shop.Api", "Shop.Api"],
    [" Shop.Api ", "Shop.Api"],
    ["Shop . Api", "Shop.Api"],
    ["Shop\n.Api", "Shop.Api"],
    ['"order service"', '"order service"'],
    ['Shop."order service"', 'Shop."order service"'],
    ['"a.b"', '"a.b"'],
    ['"say \\"hi\\""', '"say \\"hi\\""'],
  ])("%j is a reference: %j", (raw, expected) => {
    expect(canonicalReference(raw)).toEqual({ ref: expected, exact: true });
  });

  // Not a reference: canonicalized segment by segment. The lexer skips a
  // comment or a character it does not know and reads an unclosed string to
  // the end, so those are not kept as written.
  it.each([
    ["Foo }", "Foo"],
    ["Shop.Order Api", "Shop.OrderApi"],
    ['Foo, "Bar"', "FooBar"],
    ["Foo /* note", "FooNote"],
    ["Foo // note", "FooNote"],
    ['"Foo', "Foo"],
    ['"Foo\\"', "Foo"],
    ["Foo;", "Foo"],
    ["#Foo", "Foo"],
    ["Shop.service", "Shop.Service"],
    // A label cannot add a declaration: it comes out as one id.
    ["Foo\n}\nservice X {", "FooServiceX"],
  ])("%j is canonicalized to %j", (raw, expected) => {
    expect(canonicalReference(raw)).toEqual({ ref: expected, exact: false });
  });

  it.each(["}", "-", "Shop.}", "Shop..Api"])("%j has a segment with nothing usable", (raw) => {
    expect(canonicalReference(raw)).toBeUndefined();
  });

  // TPL-3480: every result, written where translate writes it, parses back
  // to one realizes target and nothing else.
  it.each([
    "Shop.Api",
    "Shop . Api",
    '"order service"',
    'Shop."order service"',
    '"say \\"hi\\""',
    "Foo }",
    "Foo /* note",
    "Foo // note",
    '"Foo',
    '"Foo\\"',
    "Foo;",
    "#Foo",
    "Foo\n}\nservice X {",
  ])("%j parses back as one realizes target", (raw) => {
    const ref = canonicalReference(raw)?.ref;
    const krs = `deploy "d" {\n  oci "u" {\n    realizes ${ref}\n  }\n  oci "v" {\n    realizes Next\n  }\n}\n`;
    const result = Parser.parse(krs);
    expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const units = result.value.deploys[0].nodes;
    expect(units.map((u) => u.properties.realizes?.length)).toEqual([1, 1]);
  });
});

describe("reserveId", () => {
  it("suffixes a taken id and reports the rename", () => {
    const used = new Set<string>();
    const renames: string[] = [];
    const onRename = (from: string, to: string) => renames.push(`${from}→${to}`);
    expect(reserveId("GetX", used, onRename)).toBe("GetX");
    expect(reserveId("GetX", used, onRename)).toBe("GetX2");
    expect(reserveId("GetX", used, onRename)).toBe("GetX3");
    expect(renames).toEqual(["GetX→GetX2", "GetX→GetX3"]);
  });
});

describe("reserveIds", () => {
  // A name whose own id looks suffixed keeps it, whatever the order (#3790).
  it.each([
    [
      ["X", "X", "X2"],
      ["X", "X3", "X2"],
    ],
    [
      ["X2", "X", "X"],
      ["X2", "X", "X3"],
    ],
    [
      ["X", "X2", "X"],
      ["X", "X2", "X3"],
    ],
  ])("%j gives %j", (candidates, expected) => {
    const renames: string[] = [];
    const ids = reserveIds(candidates, new Set(), (from, to) => renames.push(`${from}→${to}`));
    expect(ids).toEqual(expected);
    expect(renames).toEqual(["X→X3"]);
  });

  it("skips ids already taken", () => {
    expect(reserveIds(["A", "B"], new Set(["A"]))).toEqual(["A2", "B"]);
  });
});

describe("isKrsKeyword", () => {
  it.each([
    ["service", true],
    ["store", true],
    ["Service", false],
    ["注文", false],
    ["a b", false],
    ["1x", false],
    ["", false],
  ])("%j → %s", (name, expected) => {
    expect(isKrsKeyword(name)).toBe(expected);
  });
});
