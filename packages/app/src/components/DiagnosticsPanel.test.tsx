// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render as rtlRender, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactElement } from "react";

afterEach(cleanup);
import { DiagnosticsPanel } from "./DiagnosticsPanel.js";
import { useDiagnosticsOpen } from "../hooks/useDiagnosticsOpen.js";
import { LocaleProvider } from "../i18n/index.js";
import type { Diagnostic, Warning } from "@karasu-tools/core";

// The panel formats through the locale, so tests wrap
// the render in LocaleProvider. Default to English; override per-test.
// Also wrap rerender so re-renders keep the provider in place.
function render(ui: ReactElement, initialLocale: "en" | "ja" = "en") {
  const wrap = (node: ReactElement) => (
    <LocaleProvider initialLocale={initialLocale}>{node}</LocaleProvider>
  );
  const result = rtlRender(wrap(ui));
  return {
    ...result,
    rerender: (next: ReactElement) => result.rerender(wrap(next)),
  };
}

// Minimal well-formed Warning instances keyed by kind. The params shapes
// intentionally carry the minimum data formatWarning needs to produce a
// non-empty message string for the icon/layout tests below.
function makeWarning(kind: Warning["kind"]): Warning {
  switch (kind) {
    case "domain-dispersal":
      return {
        kind,
        params: { domainId: "test-domain", services: ["svc1", "svc2"] },
      };
    case "shared-infra-fan-in":
      return {
        kind,
        params: { infraId: "test-db", infraKind: "database", services: ["svc1", "svc2"] },
      };
    case "cross-domain-store-access":
      return {
        kind,
        params: {
          accessingDomain: "test-domain",
          owningDomains: ["owner-domain"],
          infraId: "test-db",
          infraKind: "database",
          tableId: "test-table",
          mode: "write",
        },
      };
    case "style-conflict":
      return { kind, params: { selector: "test-selector", sheetIndices: [0, 1] } };
    case "missing-runtime":
      return { kind, params: { nodeId: "test-node" } };
    case "missing-realizes":
      return { kind, params: { nodeId: "test-node" } };
    case "unresolved-realizes":
      return {
        kind,
        params: {
          deployNodeId: "test-node",
          deployBlockId: "test-deploy",
          target: "test-target",
        },
      };
    case "invalid-owns":
      return { kind, params: { teamId: "test-team", ownedId: "test-owned", ownedKind: "user" } };
    case "unassigned-domain":
      return { kind, params: { domainId: "test-domain" } };
    case "unassigned-service":
      return { kind, params: { serviceId: "test-service" } };
    case "unassigned-client":
      return { kind, params: { clientId: "test-client" } };
    case "unresolved-handles":
      return {
        kind,
        params: { nodeKind: "client", nodeId: "test-client", domainId: "test-domain" },
      };
    case "unassigned-database":
      return { kind, params: { databaseId: "test-database" } };
    case "unassigned-queue":
      return { kind, params: { queueId: "test-queue" } };
    case "unassigned-storage":
      return { kind, params: { storageId: "test-storage" } };
    case "unassigned-resource":
      return { kind, params: { resourceId: "test-resource" } };
    case "entity-anchor-collision":
      return { kind, params: { id: "test-entity" } };
    case "cross-system-ref-implicit-external":
      return {
        kind,
        params: {
          ref: "A.B",
          sourceSystemId: "src-sys",
          sourceNodeId: "src-node",
          targetSystemId: "tgt-sys",
        },
      };
    case "cross-system-ref-unresolved":
      return { kind, params: { ref: "A.B" } };
    case "unresolved-edge-endpoint":
      return { kind, params: { from: "A", to: "B", unresolvedId: "B" } };
    case "edge-endpoint-not-at-scope":
      return {
        kind,
        params: {
          from: "A",
          to: "B",
          endpointId: "A",
          endpointKind: "domain",
          ownerId: "test-service",
          ownerKind: "service",
          scopeId: "test-system",
          scopeKind: "system",
          fix: "anchor",
          placement: { hostKind: "domain", host: "A", source: "A", arrow: "->", target: "B" },
        },
      };
    case "edge-target-ambiguous":
      return {
        kind,
        params: {
          path: "Checkout.Payment",
          candidates: [
            { kind: "service", path: "Shop.Payment" },
            { kind: "domain", path: "Shop.Checkout.Payment" },
          ],
        },
      };
    case "cyclic-dependency":
      return { kind, params: { cyclePath: ["A", "B", "A"], alsoInCycle: [], via: [] } };
    case "delivers-target-not-client":
      return { kind, params: { serviceId: "test-service", targetId: "test-target" } };
    case "legend-ref-unresolved":
      return { kind, params: { target: "@deprecated", legendTitle: "Owner team" } };
    case "style-column-ignored-non-system-view":
      return { kind, params: { nodeId: "test-node", viewType: "deploy" } };
    case "style-invalid-enum-value":
      return {
        kind,
        params: { property: "direction", value: "dwon", allowed: ["up", "down"] },
      };
    case "style-invalid-hex-color":
      return { kind, params: { property: "color", value: "#zzzz" } };
    case "style-missing-length-unit":
      return {
        kind,
        params: { property: "stroke-width", value: "1.5", allowedUnits: ["px"] },
      };
    case "style-invalid-length-unit":
      return {
        kind,
        params: { property: "stroke-width", value: "1.5em", unit: "em", allowedUnits: ["px"] },
      };
    case "style-out-of-range":
      return { kind, params: { property: "opacity", value: 1.5, min: 0, max: 1 } };
    case "style-unknown-property":
      return { kind, params: { property: "color2" } };
    case "style-unknown-icon":
      return { kind, params: { property: "shape", name: "databse" } };
    case "style-shape-file-not-found":
      return { kind, params: { property: "shape", path: "./icons/pay.svg" } };
    case "style-shape-file-unusable":
      return {
        kind,
        params: { property: "shape", source: "./icons/pay.svg", reason: "not-svg" },
      };
    case "client-resource-duplicate-id":
      return { kind, params: { clientId: "test-client", id: "ApiKey" } };
    case "client-capability-duplicate":
      return { kind, params: { clientId: "test-client", name: "camera" } };
    case "tag-not-builtin":
      return { kind, params: { nodeId: "test-node", tag: "cache" } };
    case "tag-not-applicable":
      return {
        kind,
        params: { nodeId: "test-node", tag: "index", nodeKind: "service", appliesTo: ["database"] },
      };
    case "annotation-not-builtin":
      return { kind, params: { nodeId: "test-node", annotation: "canary" } };
    case "style-tag-selector-not-builtin":
      return { kind, params: { tag: "pci", selector: "[pci]" } };
    case "style-annotation-selector-not-builtin":
      return { kind, params: { annotation: "canary", selector: "service@canary" } };
    case "facet-not-declared":
      return { kind, params: { subject: "test-node", facetId: "pcl" } };
  }
}

const MODEL = "/projects/shop/index.krs";

type PanelProps = Omit<
  ComponentProps<typeof DiagnosticsPanel>,
  "open" | "onToggle" | "height" | "onMeasure"
>;

/** The panel with its open state, wired as `PreviewColumn` wires them. */
function Wired(props: PanelProps) {
  const { toggle, ...state } = useDiagnosticsOpen(
    props.modelPath,
    props.diagnostics,
    props.warnings,
  );
  return <DiagnosticsPanel {...props} {...state} onToggle={toggle} />;
}

/** The panel for an open model; a test passes only what it is about. */
function panel(props: Partial<PanelProps> = {}) {
  return (
    <Wired
      diagnostics={[]}
      warnings={[]}
      modelPath={MODEL}
      currentFilePath={MODEL}
      displayRoot="/projects/shop"
      {...props}
    />
  );
}

const missing: Diagnostic = {
  severity: "error",
  code: "file-not-found",
  params: { filePath: "./missing.krs" },
};
const notDrawn: Diagnostic = {
  severity: "info",
  code: "boundary-membership-not-drawn",
  params: { nodeId: "Order", boundaryId: "core_data" },
};
/** `info` severity. */
const dispersal = makeWarning("domain-dispersal");
/** `warning` severity. */
const conflict = makeWarning("style-conflict");

const header = (c: HTMLElement) => c.querySelector<HTMLElement>(".diagnostics-panel__header")!;
const isHidden = (c: HTMLElement) => c.querySelector<HTMLElement>(".diagnostics-panel")!.hidden;
const isOpen = (c: HTMLElement) => c.querySelector(".diagnostics-panel__list") !== null;
const items = (c: HTMLElement) => [...c.querySelectorAll(".diagnostics-panel__item")];
/** Renders with the list open, whatever severity the findings are. */
async function renderOpen(ui: ReactElement, locale?: "en" | "ja") {
  const result = render(ui, locale);
  if (!isOpen(result.container)) await userEvent.setup().click(header(result.container));
  return result;
}

describe("DiagnosticsPanel starting state", () => {
  it("is hidden for a model without findings, and shows a closed header for its first", () => {
    const { container, rerender } = render(panel());
    expect(isHidden(container)).toBe(true);

    rerender(panel({ diagnostics: [missing] }));
    expect(isHidden(container)).toBe(false);
    expect(header(container).textContent).toContain("\u2715 1");
    expect(isOpen(container)).toBe(false);
  });

  it.each([
    ["an error", { diagnostics: [missing] }, true],
    ["a warning", { warnings: [conflict] }, true],
    ["a warning among info", { diagnostics: [notDrawn], warnings: [dispersal, conflict] }, true],
    ["info alone", { diagnostics: [notDrawn], warnings: [dispersal] }, false],
  ])("decides the starting state for %s", (_name, props, open) => {
    const { container } = render(panel(props));
    expect(isOpen(container)).toBe(open);
    expect(header(container).getAttribute("aria-expanded")).toBe(String(open));
  });

  it("decides when the first compile settles, not on the empty state before it", () => {
    const { container, rerender } = render(panel({ modelPath: null }));
    rerender(panel({ warnings: [conflict] }));
    expect(isOpen(container)).toBe(true);
  });

  it("stays closed when an error appears later, and counts it", () => {
    const { container, rerender } = render(panel({ warnings: [dispersal] }));
    rerender(panel({ warnings: [dispersal], diagnostics: [missing] }));
    expect(isOpen(container)).toBe(false);
    expect(header(container).textContent).toContain("\u2715 1");
  });

  it("stays open when the findings that opened it are fixed and others remain", () => {
    const { container, rerender } = render(panel({ diagnostics: [missing] }));
    rerender(panel({ warnings: [dispersal] }));
    expect(isOpen(container)).toBe(true);
  });

  it.each([
    ["open", { diagnostics: [missing] }, true],
    ["closed", { warnings: [dispersal] }, false],
  ])("is hidden once every finding is fixed, and comes back %s as it was", (_name, props, open) => {
    const { container, rerender } = render(panel(props));
    rerender(panel());
    expect(isHidden(container)).toBe(true);

    rerender(panel({ diagnostics: [missing] }));
    expect(isHidden(container)).toBe(false);
    expect(isOpen(container)).toBe(open);
  });

  it("decides again when another model opens", () => {
    const other = "/projects/blog/index.krs";
    const { container, rerender } = render(panel({ diagnostics: [missing] }));
    rerender(panel({ modelPath: other, warnings: [dispersal] }));
    expect(isOpen(container)).toBe(false);

    rerender(panel({ modelPath: MODEL, warnings: [conflict] }));
    expect(isOpen(container)).toBe(true);
  });

  // Moving to a view that has not compiled yet is not opening a model.
  it("keeps the reader's choice through a view that is still compiling", async () => {
    const { container, rerender } = render(panel({ warnings: [conflict] }));
    await userEvent.setup().click(header(container));
    rerender(panel({ modelPath: null }));
    rerender(panel({ warnings: [conflict] }));
    expect(isOpen(container)).toBe(false);
  });
});

// jsdom has no layout, so the list's height is set here. AT-3179 measures the
// real one.
describe("DiagnosticsPanel list height", () => {
  let laidOut = 0;
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => laidOut);
  });
  afterEach(() => vi.restoreAllMocks());
  const heldAt = (c: HTMLElement) =>
    c.querySelector<HTMLElement>(".diagnostics-panel__list")!.style.height;

  it("is held as it opened, until the reader opens the list again", async () => {
    laidOut = 36;
    const { container, rerender } = render(panel({ warnings: [conflict] }));
    expect(heldAt(container)).toBe("36px");

    laidOut = 60;
    rerender(panel({ warnings: [conflict, dispersal] }));
    expect(heldAt(container)).toBe("36px");

    const user = userEvent.setup();
    await user.click(header(container));
    await user.click(header(container));
    expect(heldAt(container)).toBe("60px");
  });

  it("is taken from the first layout, not from a list mounted without one", () => {
    laidOut = 0;
    const { container, rerender } = render(panel({ warnings: [conflict] }));
    expect(heldAt(container)).toBe("");

    laidOut = 36;
    rerender(panel({ warnings: [conflict] }));
    expect(heldAt(container)).toBe("36px");
  });

  it("is taken again for another model", () => {
    laidOut = 36;
    const { container, rerender } = render(panel({ warnings: [conflict] }));
    laidOut = 60;
    rerender(panel({ modelPath: "/projects/blog/index.krs", warnings: [conflict] }));
    expect(heldAt(container)).toBe("60px");
  });
});

describe("DiagnosticsPanel header", () => {
  it("closes and opens the list", async () => {
    const { container } = render(panel({ warnings: [conflict] }));
    await userEvent.setup().click(header(container));
    expect(isOpen(container)).toBe(false);
    await userEvent.setup().click(header(container));
    expect(isOpen(container)).toBe(true);
  });

  it("counts each severity that has findings, across both sources", () => {
    const { container } = render(
      panel({ diagnostics: [missing, notDrawn], warnings: [dispersal] }),
    );
    expect(header(container).textContent).toContain("\u2715 1\u2139 2");
    expect(header(container).textContent).not.toContain("\u26A0");
    expect(header(container).getAttribute("aria-label")).toBe(
      "Diagnostics: errors 1, warnings 0, info 2",
    );
  });
});

describe("DiagnosticsPanel rows", () => {
  it("lists both sources, errors first and info last", () => {
    const { container } = render(
      panel({ diagnostics: [notDrawn, missing], warnings: [dispersal, conflict] }),
    );
    expect(items(container).map((el) => el.className.split("--")[1])).toEqual([
      "error",
      "warning",
      "info",
      "info",
    ]);
  });

  it.each([
    ["\u2715", { diagnostics: [missing] }],
    ["\u26A0", { warnings: [makeWarning("invalid-owns")] }],
    ["\u2139", { warnings: [makeWarning("missing-runtime")] }],
    ["\u2139", { warnings: [makeWarning("missing-realizes")] }],
  ])("shows the %s icon for the severity", async (icon, props) => {
    const { container } = await renderOpen(panel(props));
    expect(container.querySelector(".diagnostics-panel__icon")?.textContent).toBe(icon);
  });

  it("shows a warning's detail lines", async () => {
    const { container } = await renderOpen(panel({ warnings: [dispersal] }));
    expect(container.querySelectorAll(".diagnostics-panel__details > div").length).toBeGreaterThan(
      0,
    );
  });

  it.each([
    ["en", "File not found: ./missing.krs", "appears under multiple services"],
    ["ja", "ファイルが見つかりません: ./missing.krs", "複数の service の配下に登場します"],
  ] as const)("formats both sources in %s", (locale, diagnosticText, warningText) => {
    const { container } = render(panel({ diagnostics: [missing], warnings: [dispersal] }), locale);
    expect(items(container)[0]?.textContent).toContain(diagnosticText);
    expect(items(container)[1]?.textContent).toContain(warningText);
  });

  it("shows generic-text verbatim regardless of locale", () => {
    const { container } = render(
      panel({
        diagnostics: [{ severity: "error", code: "generic-text", params: { text: "boom" } }],
      }),
      "ja",
    );
    expect(items(container)[0]?.textContent).toContain("boom");
  });
});

// #2715: a finding decided on the merged model can sit in an imported file.
describe("DiagnosticsPanel location", () => {
  const at = (line: number, file: string) => ({
    start: { line, column: 3, offset: 0 },
    end: { line, column: 3, offset: 0 },
    file,
  });
  const sources = [
    ["a diagnostic", (l: number, f: string) => ({ diagnostics: [{ ...missing, loc: at(l, f) }] })],
    ["a warning", (l: number, f: string) => ({ warnings: [{ ...dispersal, loc: at(l, f) }] })],
  ] as const;

  it("names no place for a finding without a position", async () => {
    const { container } = await renderOpen(panel({ warnings: [dispersal] }));
    expect(items(container)[0]?.textContent).not.toContain("Line");
  });

  describe.each(sources)("of %s", (_name, props) => {
    it("is a line of the open document, in the UI locale", async () => {
      const en = await renderOpen(panel(props(12, MODEL)));
      expect(items(en.container)[0]?.textContent).toMatch(/KRS\d+ Line 12: /);
      cleanup();
      const ja = await renderOpen(panel(props(12, MODEL)), "ja");
      expect(items(ja.container)[0]?.textContent).toMatch(/KRS\d+ 12 行目: /);
    });

    it("names the file when it is another one", async () => {
      const { container } = await renderOpen(panel(props(12, "/projects/shop/slices/legacy.krs")));
      expect(items(container)[0]?.textContent).toMatch(/KRS\d+ slices\/legacy\.krs:12: /);
    });
  });

  // #3762: each other place goes by the rule the row's own position follows.
  it("shows the other place a diagnostic points at on a line of its own", async () => {
    const overruled: Diagnostic = {
      severity: "warning",
      code: "system-property-conflict",
      params: {
        blockId: "Shop",
        blockKind: "system",
        property: "label",
        chosen: "Shop",
        ignored: "Store",
      },
      loc: at(1, "/projects/shop/lib.krs"),
      related: [{ role: "kept", loc: at(3, MODEL) }],
    };
    const below = async (locale: "en" | "ja") => {
      const { container } = await renderOpen(panel({ diagnostics: [overruled] }), locale);
      expect(items(container)[0]?.textContent).toContain("lib.krs:1: ");
      const lines = container.querySelectorAll(".diagnostics-panel__details > div");
      cleanup();
      return Array.from(lines, (el) => el.textContent);
    };
    expect(await below("en")).toEqual(["Line 3: the value in use is declared here"]);
    expect(await below("ja")).toEqual(["3 行目: 採用された値の宣言"]);
  });

  // Same code, same message, same offset, two files: an offset key would
  // collide, and the location is what tells a reader which is which.
  it("lists same-offset findings from two files as two items", async () => {
    const { container } = await renderOpen(
      panel({
        warnings: ["a", "b"].map((f) => ({ ...dispersal, loc: at(3, `/projects/shop/${f}.krs`) })),
      }),
    );
    expect(items(container).map((el) => el.textContent?.match(/\w\.krs:3/)?.[0])).toEqual([
      "a.krs:3",
      "b.krs:3",
    ]);
  });
});

// #3712: the rows carry the ID the CLI prints for the same finding, so a reader
// can look it up and see that two surfaces report one diagnostic.
describe("DiagnosticsPanel diagnostic ID", () => {
  describe.each([
    ["a diagnostic", { diagnostics: [missing] }, "KRS080"],
    ["a warning", { warnings: [dispersal] }, "KRS064"],
  ])("of %s", (_name, props, id) => {
    it("follows the severity icon, as a link to the catalog in a new tab", async () => {
      const { container } = await renderOpen(panel(props));

      const link = container.querySelector(".diagnostics-panel__icon")?.nextElementSibling;
      expect(link?.textContent).toBe(id);
      expect(link?.getAttribute("href")).toBe("https://kompiro.github.io/karasu/spec/diagnostics/");
      expect(link?.getAttribute("target")).toBe("_blank");
      expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    });

    it("stays the same under the ja locale, and the link moves to the ja catalog", async () => {
      const { container } = await renderOpen(panel(props), "ja");

      const link = container.querySelector(".diagnostics-panel__item a");
      expect(link?.textContent).toBe(id);
      expect(link?.getAttribute("href")).toBe(
        "https://kompiro.github.io/karasu/ja/spec/diagnostics/",
      );
      expect(link?.getAttribute("aria-label")).toContain(id);
    });
  });
});
