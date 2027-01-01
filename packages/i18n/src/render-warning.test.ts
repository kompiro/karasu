import { describe, it, expect } from "vitest";
import { buildAllViewsSvg, compile, type Warning, type WarningKind } from "@karasu-tools/core";
import { renderWarning } from "./render-warning.js";
import { bindTranslate } from "./translate.js";

// One sample `Warning` per `WarningKind`. The `Record<WarningKind, Warning>`
// type forces this map to stay exhaustive: adding a new kind to the union
// without a sample here is a compile error, and dropping any branch from
// its family's renderers (or forgetting to add one) is caught by the
// per-kind tests below.
const SAMPLES: Record<WarningKind, Warning> = {
  "domain-dispersal": {
    kind: "domain-dispersal",
    params: { domainId: "Orders", services: ["ServiceA", "ServiceB"] },
  },
  "shared-infra-fan-in": {
    kind: "shared-infra-fan-in",
    params: { infraId: "OrderDB", infraKind: "database", services: ["ServiceA", "ServiceB"] },
  },
  "cross-domain-store-access": {
    kind: "cross-domain-store-access",
    params: {
      accessingDomain: "Billing",
      owningDomains: ["Ordering"],
      infraId: "OrderDB",
      infraKind: "database",
      tableId: "orders",
      mode: "write",
    },
  },
  "style-conflict": {
    kind: "style-conflict",
    params: { selector: ".node", sheetIndices: [0, 1] },
  },
  "missing-runtime": { kind: "missing-runtime", params: { nodeId: "ApiUnit" } },
  "missing-realizes": { kind: "missing-realizes", params: { nodeId: "ApiUnit" } },
  "unresolved-realizes": {
    kind: "unresolved-realizes",
    params: { deployNodeId: "ApiUnit", deployBlockId: "Prod", target: "MissingSvc" },
  },
  "invalid-owns": {
    kind: "invalid-owns",
    params: { teamId: "Platform", ownedId: "Actor", ownedKind: "user" },
  },
  "unassigned-domain": {
    kind: "unassigned-domain",
    params: { domainId: "Orders", label: "Orders Domain" },
  },
  "unassigned-service": {
    kind: "unassigned-service",
    params: { serviceId: "OrderService" },
  },
  "unassigned-client": {
    kind: "unassigned-client",
    params: { clientId: "WebApp" },
  },
  "unresolved-handles": {
    kind: "unresolved-handles",
    params: { nodeId: "WebApp", nodeKind: "client", domainId: "Orders" },
  },
  "unassigned-database": {
    kind: "unassigned-database",
    params: { databaseId: "OrderDB" },
  },
  "unassigned-queue": { kind: "unassigned-queue", params: { queueId: "EventBus" } },
  "unassigned-storage": { kind: "unassigned-storage", params: { storageId: "Assets" } },
  "unassigned-resource": { kind: "unassigned-resource", params: { resourceId: "Order" } },
  "entity-anchor-collision": { kind: "entity-anchor-collision", params: { id: "Order" } },
  "cross-system-ref-implicit-external": {
    kind: "cross-system-ref-implicit-external",
    params: {
      ref: "Other.Svc",
      sourceSystemId: "Mine",
      sourceNodeId: "Caller",
      targetSystemId: "Other",
    },
  },
  "cross-system-ref-unresolved": {
    kind: "cross-system-ref-unresolved",
    params: { ref: "Missing.Svc" },
  },
  "unresolved-edge-endpoint": {
    kind: "unresolved-edge-endpoint",
    params: { from: "OrderService", to: "Missing", unresolvedId: "Missing" },
  },
  "edge-endpoint-not-at-scope": {
    kind: "edge-endpoint-not-at-scope",
    params: {
      from: "Ordering",
      to: "Billing",
      endpointId: "Ordering",
      endpointKind: "domain",
      ownerId: "OrderService",
      ownerKind: "service",
      scopeId: "ECPlatform",
      scopeKind: "system",
      fix: "anchor",
      placement: {
        hostKind: "domain",
        host: "Ordering",
        source: "Ordering",
        arrow: "->",
        target: "Billing",
      },
    },
  },
  "edge-target-ambiguous": {
    kind: "edge-target-ambiguous",
    params: {
      path: "Checkout.Payment",
      candidates: [
        { kind: "service", path: "Shop.Payment" },
        { kind: "domain", path: "Shop.Checkout.Payment" },
      ],
    },
  },
  "cyclic-dependency": {
    kind: "cyclic-dependency",
    params: { cyclePath: ["A", "B", "A"], alsoInCycle: [], via: [] },
  },
  "delivers-target-not-client": {
    kind: "delivers-target-not-client",
    params: { serviceId: "BFF", targetId: "OrderService" },
  },
  "client-resource-duplicate-id": {
    kind: "client-resource-duplicate-id",
    params: { clientId: "WebApp", id: "ApiKey" },
  },
  "client-capability-duplicate": {
    kind: "client-capability-duplicate",
    params: { clientId: "WebApp", name: "camera" },
  },
  "tag-not-builtin": {
    kind: "tag-not-builtin",
    params: { nodeId: "SessionStore", tag: "cache" },
  },
  "tag-not-applicable": {
    kind: "tag-not-applicable",
    params: { nodeId: "Api", tag: "index", nodeKind: "service", appliesTo: ["database"] },
  },
  "annotation-not-builtin": {
    kind: "annotation-not-builtin",
    params: { nodeId: "OrderService", annotation: "canary" },
  },
  "style-tag-selector-not-builtin": {
    kind: "style-tag-selector-not-builtin",
    params: { tag: "pci", selector: "[pci]" },
  },
  "style-annotation-selector-not-builtin": {
    kind: "style-annotation-selector-not-builtin",
    params: { annotation: "canary", selector: "service@canary" },
  },
  "facet-not-declared": {
    kind: "facet-not-declared",
    params: { subject: "Order", facetId: "pcl" },
  },
  "legend-ref-unresolved": {
    kind: "legend-ref-unresolved",
    params: { target: "@missing", legendTitle: "Tags" },
  },
  "style-column-ignored-non-system-view": {
    kind: "style-column-ignored-non-system-view",
    params: { nodeId: "OrderUnit", viewType: "deploy" },
  },
  "style-invalid-enum-value": {
    kind: "style-invalid-enum-value",
    params: { property: "direction", value: "dwon", allowed: ["auto", "up", "down"] },
  },
  "style-invalid-hex-color": {
    kind: "style-invalid-hex-color",
    params: { property: "color", value: "#zzzz" },
  },
  "style-missing-length-unit": {
    kind: "style-missing-length-unit",
    params: { property: "stroke-width", value: "1.5", allowedUnits: ["px"] },
  },
  "style-invalid-length-unit": {
    kind: "style-invalid-length-unit",
    params: { property: "stroke-width", value: "1.5em", unit: "em", allowedUnits: ["px"] },
  },
  "style-out-of-range": {
    kind: "style-out-of-range",
    params: { property: "opacity", value: 1.5, min: 0, max: 1 },
  },
  "style-unknown-property": {
    kind: "style-unknown-property",
    params: { property: "color2" },
  },
  "style-unknown-icon": {
    kind: "style-unknown-icon",
    params: { property: "shape", name: "databse" },
  },
  "style-shape-file-not-found": {
    kind: "style-shape-file-not-found",
    params: { property: "shape", path: "./icons/pay.svg" },
  },
  "style-shape-file-unusable": {
    kind: "style-shape-file-unusable",
    params: { property: "shape", source: "./icons/pay.svg", reason: "too-large" },
  },
};

// Identifying fields that should appear verbatim in the rendered message,
// per WarningKind. The renderer is free to add surrounding prose, but the
// id/target the user needs to find in their source must be present.
const IDENTIFIERS: Record<WarningKind, string[]> = {
  "domain-dispersal": ["Orders"],
  "shared-infra-fan-in": ["OrderDB", "database"],
  "cross-domain-store-access": ["Billing", "OrderDB", "orders"],
  "style-conflict": [".node"],
  "missing-runtime": ["ApiUnit"],
  "missing-realizes": ["ApiUnit"],
  "unresolved-realizes": ["ApiUnit", "MissingSvc"],
  "invalid-owns": ["Platform", "Actor", "user"],
  "unassigned-domain": ["Orders Domain"],
  "unassigned-service": ["OrderService"],
  "unassigned-client": ["WebApp"],
  "unresolved-handles": ["WebApp", "Orders"],
  "unassigned-database": ["OrderDB"],
  "unassigned-queue": ["EventBus"],
  "unassigned-storage": ["Assets"],
  "unassigned-resource": ["Order"],
  "entity-anchor-collision": ["Order"],
  "cross-system-ref-implicit-external": ["Other.Svc"],
  "cross-system-ref-unresolved": ["Missing.Svc"],
  "unresolved-edge-endpoint": ["OrderService", "Missing"],
  "edge-endpoint-not-at-scope": ["Ordering", "Billing", "OrderService", "ECPlatform"],
  "edge-target-ambiguous": ["Checkout.Payment", "Shop.Payment", "Shop.Checkout.Payment"],
  "cyclic-dependency": ["A", "B"],
  "delivers-target-not-client": ["BFF", "OrderService"],
  "client-resource-duplicate-id": ["WebApp", "ApiKey"],
  "client-capability-duplicate": ["WebApp", "camera"],
  "tag-not-builtin": ["SessionStore", "[cache]"],
  "tag-not-applicable": ["Api", "[index]", "database", "service"],
  "annotation-not-builtin": ["OrderService", "@canary"],
  "style-tag-selector-not-builtin": ["[pci]", "pci"],
  "style-annotation-selector-not-builtin": ["service@canary", "canary"],
  "facet-not-declared": ["Order", "pcl"],
  "legend-ref-unresolved": ["@missing"],
  "style-column-ignored-non-system-view": ["OrderUnit"],
  "style-invalid-enum-value": ["direction", "dwon"],
  "style-invalid-hex-color": ["color", "#zzzz"],
  "style-missing-length-unit": ["stroke-width", "1.5"],
  "style-invalid-length-unit": ["stroke-width", "em"],
  "style-out-of-range": ["opacity", "1.5"],
  "style-unknown-property": ["color2"],
  "style-unknown-icon": ["shape", "databse"],
  "style-shape-file-not-found": ["shape", "./icons/pay.svg"],
  "style-shape-file-unusable": ["shape", "./icons/pay.svg"],
};

const PLACEHOLDER = /\{\{[^}]+\}\}/;

// #2450: the kind is interpolated into a user-facing sentence, so every kind the
// warning can carry has to read correctly. Naming it as `kind "<x>"` is what keeps
// that true without an article-agreement table. "a entity" was the first draft.
describe("invalid-owns names any refused kind without breaking the sentence", () => {
  const KINDS = ["user", "usecase", "entity", "resource", "system", "table"] as const;

  it.each(KINDS)("renders %s in en and ja", (ownedKind) => {
    const params = { teamId: "Platform", ownedId: "X", ownedKind };
    // Rendered through `bindTranslate` rather than the raw dictionaries: `ja` is a
    // `Partial<Translations>`, so the fallback to en is part of the contract.
    const enMessage = bindTranslate("en")("warning.invalidOwns.message", params);
    const jaMessage = bindTranslate("ja")("warning.invalidOwns.message", params);

    for (const message of [enMessage, jaMessage]) {
      expect(message).toContain(`"${ownedKind}"`);
      expect(message).not.toMatch(/\ba (?=[aeiou])/);
      expect(message).not.toContain("—");
    }
    expect(enMessage).not.toBe(jaMessage);
  });
});

describe("renderWarning — i18n coverage for every WarningKind", () => {
  const kinds = Object.keys(SAMPLES) as WarningKind[];

  for (const kind of kinds) {
    const sample = SAMPLES[kind];
    const identifiers = IDENTIFIERS[kind];

    describe(`kind: ${kind}`, () => {
      it("renders a non-empty en message with no unresolved placeholders", () => {
        const out = renderWarning(sample, bindTranslate("en"));
        expect(out.message.trim().length).toBeGreaterThan(0);
        expect(out.message).not.toMatch(PLACEHOLDER);
        for (const detail of out.details) {
          expect(detail.trim().length).toBeGreaterThan(0);
          expect(detail).not.toMatch(PLACEHOLDER);
        }
      });

      it("renders a non-empty ja message with no unresolved placeholders", () => {
        const out = renderWarning(sample, bindTranslate("ja"));
        expect(out.message.trim().length).toBeGreaterThan(0);
        expect(out.message).not.toMatch(PLACEHOLDER);
        for (const detail of out.details) {
          expect(detail.trim().length).toBeGreaterThan(0);
          expect(detail).not.toMatch(PLACEHOLDER);
        }
      });

      it("ja message differs from en (catches a missing ja translation falling through)", () => {
        const en = renderWarning(sample, bindTranslate("en")).message;
        const ja = renderWarning(sample, bindTranslate("ja")).message;
        expect(ja).not.toBe(en);
      });

      it("the rendered en message surfaces the identifying field(s)", () => {
        const out = renderWarning(sample, bindTranslate("en"));
        for (const id of identifiers) {
          expect(out.message).toContain(id);
        }
      });

      it("the rendered ja message surfaces the identifying field(s)", () => {
        const out = renderWarning(sample, bindTranslate("ja"));
        for (const id of identifiers) {
          expect(out.message).toContain(id);
        }
      });
    });
  }
});

describe("cyclic-dependency names the rest of its group (#4389)", () => {
  const render = (
    alsoInCycle: string[],
    locale: "en" | "ja",
    via: { from: string; to: string }[] = [],
  ) =>
    renderWarning(
      { kind: "cyclic-dependency", params: { cyclePath: ["A", "C", "A"], alsoInCycle, via } },
      bindTranslate(locale),
    ).message;

  it.each([
    [[], "Circular dependency detected: A → C → A", "循環依存を検出しました: A → C → A"],
    [
      ["B"],
      "Circular dependency detected: A → C → A (B is in the same group of cycles)",
      "循環依存を検出しました: A → C → A（B も同じ循環のかたまりに入っています）",
    ],
    [
      ["B", "D", "E", "F", "G"],
      "Circular dependency detected: A → C → A (B, D, E, F and G are in the same group of cycles)",
      "循環依存を検出しました: A → C → A（B、D、E、F、G も同じ循環のかたまりに入っています）",
    ],
    [
      ["B", "D", "E", "F", "G", "H", "I"],
      "Circular dependency detected: A → C → A (B, D, E, F, G and 2 more are in the same group of cycles)",
      "循環依存を検出しました: A → C → A（B、D、E、F、G、ほか 2 個も同じ循環のかたまりに入っています）",
    ],
  ])("names up to five other nodes and counts the rest: %j", (alsoInCycle, en, ja) => {
    expect(render(alsoInCycle, "en")).toBe(en);
    expect(render(alsoInCycle, "ja")).toBe(ja);
  });

  it("names the edges behind the steps that are written nowhere (#4417)", () => {
    const via = [
      { from: "A.x", to: "C.y" },
      { from: "C.z", to: "A.w" },
    ];
    expect(render([], "en", via)).toBe(
      "Circular dependency detected: A → C → A (through A.x → C.y and C.z → A.w)",
    );
    expect(render(["B"], "ja", via)).toBe(
      "循環依存を検出しました: A → C → A（A.x → C.y、C.z → A.w による）（B も同じ循環のかたまりに入っています）",
    );
  });
});

describe("cross-domain-store-access owner-count pluralization", () => {
  const coOwned: Warning = {
    kind: "cross-domain-store-access",
    params: {
      accessingDomain: "Fulfillment",
      owningDomains: ["Billing", "Ordering"],
      infraId: "OrderDB",
      infraKind: "database",
      tableId: "orders",
      mode: "read",
    },
  };

  it("uses the plural owner phrasing when the leaf is co-owned (en)", () => {
    const out = renderWarning(coOwned, bindTranslate("en"));
    expect(out.message).toContain("2 other domains");
  });

  it("uses the plural owner phrasing when the leaf is co-owned (ja)", () => {
    const out = renderWarning(coOwned, bindTranslate("ja"));
    expect(out.message).toContain("他の 2 ドメイン");
  });

  it("uses the singular owner phrasing for a single owner (en)", () => {
    const single: Warning = {
      kind: "cross-domain-store-access",
      params: {
        accessingDomain: "Fulfillment",
        owningDomains: ["Ordering"],
        infraId: "OrderDB",
        infraKind: "database",
        tableId: "orders",
        mode: "read",
      },
    };
    const out = renderWarning(single, bindTranslate("en"));
    expect(out.message).toContain("another domain");
    expect(out.message).not.toContain("other domains");
  });
});

// The text used to promise an "unresolved external node" that no view draws
// (#4036). Both halves are read from one model, so neither can change alone.
describe("cross-system-ref-unresolved says what the diagram shows", () => {
  const source = `system Shop {
  service Api { domain Orders {} }
  service Web { domain Catalog {} }
  Api -> Web "browses"
  Api -> Nope.Ghost "dangles"
}`;

  it("the edge is in no view, and the message says so", () => {
    const { svg, warnings } = buildAllViewsSvg(source);
    expect(svg).toContain("browses");
    expect(svg).not.toMatch(/dangles|Ghost/);
    const warning = warnings.find((w) => w.kind === "cross-system-ref-unresolved");
    expect(renderWarning(warning!, bindTranslate("en")).message).toContain("no logical view draws");
    expect(renderWarning(warning!, bindTranslate("ja")).message).toContain(
      "どの論理ビューにも描画されません",
    );
  });
});

// The text said that no view draws the edge, and the deploy view drew it (#4524).
describe("an edge that only the deploy view draws", () => {
  const deploy = (target: string) =>
    `deploy P {
  oci web { runtime "node" realizes Checkout }
  oci other { runtime "node" realizes ${target} }
}`;

  it.each([
    ["a domain in a service", "Checkout -> Item", "service Stock { domain Item {} }", "", "Item"],
    ["a service outside the system", "Checkout -> Risk", "", "service Risk {}", "Risk"],
    ["a database outside the system", "Checkout -> Db", "", "database Db {}", "Db"],
    ["a service of another system", "Checkout -> Pay", "", "system X { service Pay {} }", "Pay"],
    ["an id that names nothing", "Checkout -> Gone", "", "", "Gone"],
    ["a path that names nothing", "Checkout -> X.Gone", "", "", '"X.Gone"'],
  ])("is not said to be on no view: to %s", (_name, edge, inside, outside, realized) => {
    const source = `system Shop {
  service Checkout {}
  ${inside}
  ${edge} "calls"
}
${outside}
${deploy(realized)}`;
    const drawn = (diagramType: "system" | "deploy") =>
      compile(source, { diagramType }).svg.includes('data-edge-label="calls"');
    expect(drawn("system")).toBe(false);
    expect(drawn("deploy")).toBe(true);

    const reports = buildAllViewsSvg(source).warnings.filter((w) =>
      [
        "edge-endpoint-not-at-scope",
        "unresolved-edge-endpoint",
        "cross-system-ref-unresolved",
      ].includes(w.kind),
    );
    expect(reports).toHaveLength(1);
    for (const [locale, limited, unlimited] of [
      ["en", "no logical view draws", /no view|dropped/i],
      ["ja", "どの論理ビューにも描画されません", /どのビューにも|描画するビューは/],
    ] as const) {
      const { message, details } = renderWarning(reports[0], bindTranslate(locale));
      expect(message).toContain(limited);
      expect([message, ...details].join("\n")).not.toMatch(unlimited);
    }
  });
});

describe("edge-endpoint-not-at-scope names the fix the detector chose", () => {
  const { kind, params } = SAMPLES["edge-endpoint-not-at-scope"];
  const hints = (extra: object) =>
    (["en", "ja"] as const).map(
      (locale) =>
        renderWarning({ kind, params: { ...params, ...extra } } as Warning, bindTranslate(locale))
          .details[0],
    );

  it.each([
    [{ fix: "spell", candidates: ["Shop.Web.Catalog"] }, "Shop.Web.Catalog"],
    [{ fix: "qualify", candidates: ['"A B".Invoice'] }, '`"A B".Invoice`'],
    [
      {
        fix: "place",
        placement: {
          hostKind: "service",
          host: "A B",
          source: '"A B"',
          arrow: "-->",
          target: "Erp.Led",
        },
      },
      '`"A B" --> Erp.Led`',
    ],
    [{ fix: "anchor" }, "`Ordering -> Billing`"],
    [{ fix: "place", pathSource: true }, "`Ordering -> Billing`"],
    [{ fix: "apart" }, "system"],
  ])("%o", (extra, text) => {
    for (const hint of hints(extra)) expect(hint).toContain(text);
  });

  it.each([{ fix: "spell", candidates: ["Shop.Web.Catalog"] }, { fix: "place" }, { fix: "apart" }])(
    "speaks of the logical views only: $fix (#4524)",
    (extra) => {
      const [en, ja] = hints(extra);
      expect(en).toMatch(/^No logical view draws this edge/);
      expect(ja).toContain("描画する論理ビューはありません");
    },
  );

  it("says the source is one id, not where to declare the edge, for a path source", () => {
    const place = hints({ fix: "place" });
    const path = hints({ fix: "place", pathSource: true });
    expect(path[0]).not.toBe(place[0]);
    expect(path[1]).not.toBe(place[1]);
    expect(path[0]).not.toContain("where it is declared");
  });

  it("says that a source written as a path is the reason", () => {
    const path = { from: "Shop.Api", endpointId: "Shop.Api", pathSource: true };
    for (const locale of ["en", "ja"] as const) {
      const { message } = renderWarning(
        { kind, params: { ...params, ...path } } as Warning,
        bindTranslate(locale),
      );
      expect(message).toMatch(/has the path "Shop\.Api" as its source|path（"Shop\.Api"）/);
    }
  });
});
