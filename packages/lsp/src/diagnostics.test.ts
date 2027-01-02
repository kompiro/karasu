import { describe, it, expect } from "vitest";
import { Diagnostic, DiagnosticSeverity } from "vscode-languageserver/node";
import { computeDiagnostics } from "./diagnostics.js";

// LSP 3.18 widened `Diagnostic.message` to `string | MarkupContent`. Our server
// only ever emits strings, so read it through the upstream accessor rather
// than narrowing by hand at every assertion.
const messageOf = (d: Diagnostic): string => Diagnostic.getMessageString(d);

describe("computeDiagnostics — resolver warnings (.krs)", () => {
  it("surfaces domain-dispersal at Information severity", () => {
    const src = `system EC {
  service ECommerce { domain Order {} }
  service Legacy { domain Order {} }
}`;
    const diagnostics = computeDiagnostics(src, false);

    // Messages render in English by default (the tooling-output default
    // from docs/spec/i18n.md). `renderWarning` is the shared i18n
    // formatter — the same one the app and CLI use.
    const dispersal = diagnostics.find(
      (d) => messageOf(d).includes("Order") && /service/.test(messageOf(d)),
    );
    expect(dispersal).toBeDefined();
    expect(dispersal!.severity).toBe(DiagnosticSeverity.Information);
    // ADR-1386: a dispersed domain is representable — not an error.
    expect(diagnostics.some((d) => d.severity === DiagnosticSeverity.Error)).toBe(false);
    // The warning carries a loc, so it anchors on the dispersed node — not
    // collapsed to the document start.
    expect(dispersal!.range.start.line).toBeGreaterThan(0);
  });

  it("surfaces shared-infra-fan-in at Information severity (#1570)", () => {
    // Two services in one document sharing one database — the fan-in is
    // detectable single-document, so the LSP surfaces it like the app.
    const src = `system Shop {
  service A { domain Da { usecase Ua { resource DB.t { operations read } } } }
  service B { domain Db { usecase Ub { resource DB.t { operations read } } } }
  database DB { table t }
}`;
    const diagnostics = computeDiagnostics(src, false);

    const fanIn = diagnostics.find(
      (d) => messageOf(d).includes("DB") && /service/.test(messageOf(d)),
    );
    expect(fanIn).toBeDefined();
    expect(fanIn!.severity).toBe(DiagnosticSeverity.Information);
    expect(diagnostics.some((d) => d.severity === DiagnosticSeverity.Error)).toBe(false);
    // Anchored on the store declaration, not collapsed to the document start.
    expect(fanIn!.range.start.line).toBeGreaterThan(0);
  });

  it("surfaces a resolver warning kind at Warning severity", () => {
    // A top-level domain with no owning service is `unassigned-domain` —
    // a model-internal fact, so it stays at the warning register.
    const src = `domain Orphan {}`;
    const diagnostics = computeDiagnostics(src, false);

    const unassigned = diagnostics.filter((d) => d.severity === DiagnosticSeverity.Warning);
    expect(unassigned.length).toBeGreaterThan(0);
  });

  it("still reports parse errors at Error severity", () => {
    const diagnostics = computeDiagnostics("!!! not valid krs !!!", false);
    expect(diagnostics.some((d) => d.severity === DiagnosticSeverity.Error)).toBe(true);
  });

  it("emits nothing for a clean single-system document", () => {
    const src = `system Solo {
  service Api { domain Core {} }
}`;
    expect(computeDiagnostics(src, false)).toHaveLength(0);
  });

  it("surfaces annotation-possible-typo as an error", () => {
    // `.krs language v2.0` rejects a near-miss of a builtin annotation (#2677).
    // It is a parser diagnostic with no stylesheet suppression, so the LSP and
    // the app (which has the sheets) agree on it: the #1522 asymmetry is gone.
    const src = `system S {
  service Legacy @depracated {}
}`;
    const diagnostics = computeDiagnostics(src, false);

    const typo = diagnostics.filter((d) => messageOf(d).includes("@depracated"));
    expect(typo).toHaveLength(1);
    expect(messageOf(typo[0])).toContain("@deprecated");
    expect(typo[0].severity).toBe(DiagnosticSeverity.Error);
  });

  it("surfaces edge-endpoint-not-at-scope when the endpoint resolves in this document", () => {
    // #2075 / TPL-1522: this diagnostic is import-coupled but deliberately not
    // suppressed — see the comment above the `analyze()` call.
    const src = `system T {
  service S {
    domain A { usecase u {} }
    domain B { usecase v {} }
  }
  A -> B
}`;
    const diagnostics = computeDiagnostics(src, false);

    const scoped = diagnostics.filter((d) =>
      messageOf(d).includes("no logical view draws the edge"),
    );
    expect(scoped).toHaveLength(2);
    expect(scoped[0].severity).toBe(DiagnosticSeverity.Warning);
  });

  it("stays silent when the edge's endpoint lives in another file (import-coupled)", () => {
    // The single-document context cannot see `Moderation`, so the endpoint is
    // unresolved here and falls through to `unresolved-edge-endpoint`, which is
    // suppressed. Neither diagnostic may fire on this routine cross-file edge.
    const src = `import "./moderation.krs"
system Blog {
  service Authoring { domain Drafting { usecase Write {} } }
  Authoring -> Moderation
}`;
    expect(computeDiagnostics(src, false)).toHaveLength(0);
  });

  it("stays silent when a dotted endpoint lives in another file (#3726)", () => {
    const src = `import "./billing.krs"
system Blog {
  service Web { domain Reading { -> Blog.Api.Drafting
    entity Post { -> Accounts.User }
  } }
  Web -> Billing.Api
}`;
    expect(computeDiagnostics(src, false)).toHaveLength(0);
  });

  // `owns-target-not-found` is import-coupled for the same reason (#2082,
  // TPL-1522): the owned id may be declared in a file this document imports, and
  // a single-document read cannot see it. It is decided in the App / CLI, which
  // validate the import-merged file. Recording the side here.
  //
  // Matched on the message rather than a code because `computeDiagnostics`
  // returns LSP diagnostics. `invalid-owns` — the resolver-side *kind* check,
  // whose own single-document side is #2408's business, not this one's — is a
  // different sentence, so this filter does not catch it.
  const ownsNotFound = (src: string) =>
    computeDiagnostics(src, false).filter((d) => messageOf(d).includes('referenced in "owns"'));

  it("stays silent on owns when the document still has imports to resolve", () => {
    const src = `import { Payments } from "./billing.krs"
service Ops {}
organization Acme {
  team Platform { owns Payments }
}`;
    expect(ownsNotFound(src)).toHaveLength(0);
  });

  it("decides owns within a document that imports nothing", () => {
    const src = `service Ops {}
organization Acme {
  team Platform { owns Ghost }
}`;
    const owns = ownsNotFound(src);
    expect(owns).toHaveLength(1);
    expect(messageOf(owns[0])).toContain("Ghost");
    expect(owns[0].severity).toBe(DiagnosticSeverity.Warning);
  });

  // #2410: the two siblings TPL-1522's ledger listed as 未決定 now have a side.
  // Asserting on `computeDiagnostics` and not only on the parser is the point —
  // the parser-only tests are what let these survive #2082.
  //
  // Each filter matches the precise rendered fragment so the assertion names one
  // diagnostic (TPL-1608). Severity is deliberately not part of an *absence*
  // filter — narrowing by it would let the same message through at another
  // severity — so the paired presence tests pin the severity instead.
  const containsNotFound = (src: string) =>
    computeDiagnostics(src, false).filter((d) => messageOf(d).includes('referenced in "contains"'));
  it("stays silent on contains when the document still has imports to resolve", () => {
    const src = `import "./billing.krs"
system Shop {
  service Orders {
    boundary core { contains Elsewhere }
  }
}
boundary cluster {
  label "Cluster"
  contains FarAway
}`;
    expect(containsNotFound(src)).toHaveLength(0);
  });

  it("stays silent on invalid-owns for a target that lives in an imported file", () => {
    // The kind check can only speak about an id that resolves; in a single
    // document a cross-file target resolves to nothing, and absence is the
    // existence check's business (which declines here too).
    const src = `import { Payments } from "./billing.krs"
service Ops {}
organization Acme { team Platform { owns Payments } }`;
    // Both codes that could speak about this target must stay quiet: the kind
    // check (`owns "Payments" but no service or domain…`) and the existence check.
    expect(ownsNotFound(src)).toHaveLength(0);
    expect(
      computeDiagnostics(src, false).filter((d) => messageOf(d).includes('owns "Payments"')),
    ).toHaveLength(0);
  });

  it("still reports a wrong-kind owns target within one document", () => {
    const src = `system S {
  database Db { table users }
}
organization O { team T { owns users } }`;
    const owns = computeDiagnostics(src, false).filter((d) => messageOf(d).includes("users"));
    expect(owns).toHaveLength(1);
    expect(owns[0].severity).toBe(DiagnosticSeverity.Warning);
  });

  it("still reports a contains member missing from a document with no imports", () => {
    const src = `system Shop {
  service Orders {}
}
boundary cluster {
  label "Cluster"
  contains FarAway
}`;
    const contains = containsNotFound(src);
    expect(contains).toHaveLength(1);
    expect(messageOf(contains[0])).toContain("FarAway");
    expect(contains[0].severity).toBe(DiagnosticSeverity.Warning);
  });

  // #3726: a reference whose target is declared in an imported file. The
  // document references a delivered client and a realized service it does not
  // declare; the imported file may declare them, so the editor stays silent.
  // Each kind's own fixture is in `single-document-context.test.ts`.
  const crossFileRefs = `system S {
  service Bff {
    delivers App
  }
}
deploy P {
  oci app {
    runtime "k8s"
    realizes Billing
  }
}`;

  it("stays silent on references an imported file may declare (#3726)", () => {
    expect(computeDiagnostics(`import "./model.krs"\n${crossFileRefs}`, false)).toHaveLength(0);
  });

  it("still reports the same references in a document with no imports (#3726)", () => {
    const messages = computeDiagnostics(crossFileRefs, false).map(messageOf);
    expect(messages).toHaveLength(2);
    expect(messages.find((m) => m.includes('"App"'))).toBeDefined();
    expect(messages.find((m) => m.includes("Billing"))).toBeDefined();
  });

  it("keeps a facets typo squiggle even when the document has imports (ADR-2173, #3726)", () => {
    const src = `import "./model.krs"\nsystem S {\n  service A {\n    facets pcl\n  }\n}`;
    const messages = computeDiagnostics(src, false).map(messageOf);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("pcl");
  });

  it("tags every karasu diagnostic with source 'karasu'", () => {
    const src = `system EC {
  service A { domain Dup {} }
  service B { domain Dup {} }
}`;
    const diagnostics = computeDiagnostics(src, false);
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics.every((d) => d.source === "karasu")).toBe(true);
  });
});

describe("computeDiagnostics — locale", () => {
  const dispersalSrc = `system EC {
  service ECommerce { domain Order {} }
  service Legacy { domain Order {} }
}`;

  it("renders warning messages in English by default", () => {
    const diagnostics = computeDiagnostics(dispersalSrc, false);
    const dispersal = diagnostics.find((d) => messageOf(d).includes("Order"));
    expect(messageOf(dispersal!)).toBe('Domain "Order" appears under multiple services');
  });

  it("renders warning messages in Japanese when locale is 'ja'", () => {
    const diagnostics = computeDiagnostics(dispersalSrc, false, "ja");
    const dispersal = diagnostics.find((d) => messageOf(d).includes("Order"));
    expect(messageOf(dispersal!)).toBe('domain "Order" は複数の service の配下に登場します');
  });

  it("renders parse-error (diagnostic) messages in the requested locale", () => {
    // A parser diagnostic — exercises the renderDiagnostic path, not just
    // renderWarning. `generic-text` aside, parser diagnostics are uniform
    // English, so en and ja currently match; this asserts the locale is
    // threaded through without throwing.
    const en = computeDiagnostics("!!! not valid krs !!!", false, "en");
    const ja = computeDiagnostics("!!! not valid krs !!!", false, "ja");
    expect(en.some((d) => d.severity === DiagnosticSeverity.Error)).toBe(true);
    expect(ja.some((d) => d.severity === DiagnosticSeverity.Error)).toBe(true);
  });
});

describe("computeDiagnostics — style documents (.krs.style)", () => {
  it("does not run the resolver for style documents", () => {
    // `analyze()` is `.krs`-only; a style document must not throw or emit
    // resolver warnings. A well-formed sheet yields no diagnostics.
    const diagnostics = computeDiagnostics("node { color: red; }", true);
    expect(diagnostics).toEqual([]);
  });

  // #2715: the style parser's own diagnostics carried no position, so the
  // editor pinned every sheet syntax error to the top of the document.
  it("places a style parse error on the offending token's line", () => {
    // The stray `}` is on line 7 (0-based 6), column 1.
    const src = "/* 1 */\n/* 2 */\n/* 3 */\nservice {\n  fill: #ffffff;\n}\n}\n";
    const diagnostics = computeDiagnostics(src, true);
    const error = diagnostics.find((d) => d.severity === DiagnosticSeverity.Error);

    expect(error?.range.start).toEqual({ line: 6, character: 0 });
  });
});

// #2802: the LSP never draws, so before core registered its own icon set an
// unknown-icon warning here would have been a false positive for every
// correct name. Now the registry is the same on every surface (TPL-2802).
describe("computeDiagnostics — url() icon names (.krs.style)", () => {
  it("warns on a url() that names no registered icon, at the value's range", () => {
    const diagnostics = computeDiagnostics(`service {\n  shape: url("databse");\n}`, true);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0].severity).toBe(DiagnosticSeverity.Warning);
    expect(messageOf(diagnostics[0])).toContain('url("databse")');
    expect(diagnostics[0].range.start.line).toBe(1);
  });

  it("is silent for a built-in icon name without any host registration", () => {
    expect(computeDiagnostics(`service { shape: url("database"); }`, true)).toEqual([]);
  });
});

// #3712: the Problems panel shows `karasu(KRS012)`, linking to the catalog.
describe("computeDiagnostics — diagnostic IDs", () => {
  const CATALOG = "https://kompiro.github.io/karasu/spec/diagnostics/";
  const CATALOG_JA = "https://kompiro.github.io/karasu/ja/spec/diagnostics/";
  // One parser diagnostic (a top-level user, KRS012) and one resolver warning
  // (a domain under two services, KRS064): the IDs the CLI prints for them.
  const src =
    "system A {\n  service S { domain D {} }\n  service T { domain D {} }\n}\nuser U {}\n";

  it("gives parser diagnostics and resolver warnings the ID the CLI prints", () => {
    const codes = computeDiagnostics(src, false).map((d) => d.code);
    expect(codes).toEqual(expect.arrayContaining(["KRS012", "KRS064"]));
  });

  it("gives a style document's diagnostics their ID and link", () => {
    const [diagnostic] = computeDiagnostics(`service {\n  background-color: "#12";\n}`, true);
    expect(diagnostic.code).toBe("KRS086");
    expect(diagnostic.codeDescription).toEqual({ href: CATALOG });
  });

  it("keeps the IDs under the ja locale and moves only the link to the ja catalog", () => {
    const en = computeDiagnostics(src, false, "en");
    const ja = computeDiagnostics(src, false, "ja");

    expect(ja.map((d) => d.code)).toEqual(en.map((d) => d.code));
    expect(new Set(en.map((d) => d.codeDescription?.href))).toEqual(new Set([CATALOG]));
    expect(new Set(ja.map((d) => d.codeDescription?.href))).toEqual(new Set([CATALOG_JA]));
  });
});
