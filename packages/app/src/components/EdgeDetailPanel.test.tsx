// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render as rtlRender, cleanup } from "@testing-library/react";
import type { ReactElement } from "react";
import { compile, type DomainEdgeDetail } from "@karasu-tools/core";
import { EdgeDetailPanel } from "./EdgeDetailPanel.js";
import { LocaleProvider } from "../i18n/index.js";

// The panel reads its section titles from the catalog (docs/spec/i18n.md), so
// it needs the provider the app always mounts above it.
function render(ui: ReactElement, initialLocale: "en" | "ja" = "en") {
  return rtlRender(<LocaleProvider initialLocale={initialLocale}>{ui}</LocaleProvider>);
}

afterEach(cleanup);

describe("EdgeDetailPanel", () => {
  it("renders constituent rows without markers when diffState is absent", () => {
    const details: DomainEdgeDetail[] = [
      {
        fromDomainId: "A",
        fromDomainLabel: "A",
        toDomainId: "X",
        toDomainLabel: "X",
      },
    ];
    const { container } = render(
      <EdgeDetailPanel domainEdges={details} anchorX={0} anchorY={0} onClose={() => {}} />,
    );
    expect(container.querySelector(".edge-detail-marker")).toBeNull();
    expect(container.querySelector(".edge-detail-item--added")).toBeNull();
  });

  it("renders + / - / space markers and state classes when diffState is set", () => {
    const details: DomainEdgeDetail[] = [
      {
        fromDomainId: "A",
        fromDomainLabel: "A",
        toDomainId: "X",
        toDomainLabel: "X",
        diffState: "unchanged",
      },
      {
        fromDomainId: "B",
        fromDomainLabel: "B",
        toDomainId: "X",
        toDomainLabel: "X",
        diffState: "added",
      },
      {
        fromDomainId: "C",
        fromDomainLabel: "C",
        toDomainId: "X",
        toDomainLabel: "X",
        diffState: "removed",
      },
    ];
    const { container } = render(
      <EdgeDetailPanel domainEdges={details} anchorX={0} anchorY={0} onClose={() => {}} />,
    );
    const items = container.querySelectorAll(".edge-detail-item");
    expect(items).toHaveLength(3);
    expect(items[0].classList.contains("edge-detail-item--unchanged")).toBe(true);
    expect(items[1].classList.contains("edge-detail-item--added")).toBe(true);
    expect(items[2].classList.contains("edge-detail-item--removed")).toBe(true);

    const markers = container.querySelectorAll(".edge-detail-marker");
    expect(markers).toHaveLength(3);
    expect(markers[0].textContent).toBe(" ");
    expect(markers[1].textContent).toBe("+");
    expect(markers[2].textContent).toBe("-");
  });

  // Both forms are a named `region` landmark, the same contract as
  // NodeDetailPanel (TPL-1399). Not `dialog`: an inline side panel that does
  // not trap focus. e2e finds the panel by this role (#3045).
  describe("landmark (#3045)", () => {
    it("names the single-edge panel after its route", () => {
      const { getByRole, queryByRole } = render(
        <EdgeDetailPanel
          edge={{ from: "A", to: "B", kind: "sync", links: [] }}
          anchorX={0}
          anchorY={0}
          onClose={() => {}}
        />,
      );
      expect(getByRole("region", { name: "A → B" })).toBeTruthy();
      expect(queryByRole("dialog")).toBeNull();
    });

    it("names the aggregated panel after its translated edge count", () => {
      const details: DomainEdgeDetail[] = [
        { fromDomainId: "A", fromDomainLabel: "A", toDomainId: "X", toDomainLabel: "X" },
        { fromDomainId: "B", fromDomainLabel: "B", toDomainId: "X", toDomainLabel: "X" },
      ];
      const { getByRole } = render(
        <EdgeDetailPanel domainEdges={details} anchorX={0} anchorY={0} onClose={() => {}} />,
      );
      expect(getByRole("region", { name: "2 domain edges" })).toBeTruthy();
    });
  });

  // The single-edge form, from the edge property block (#2543).
  describe("single edge (#2543)", () => {
    it("renders the route, the label and the prose", () => {
      const { container, getByText } = render(
        <EdgeDetailPanel
          edge={{
            from: "OrderSvc",
            to: "PaymentSvc",
            kind: "async",
            label: "places an order",
            description: "At-least-once.",
            links: [],
          }}
          anchorX={0}
          anchorY={0}
          onClose={() => {}}
        />,
      );
      expect(getByText("OrderSvc ⇢ PaymentSvc")).toBeTruthy();
      expect(getByText("places an order")).toBeTruthy();
      expect(container.querySelector(".node-detail-description")?.textContent).toContain(
        "At-least-once.",
      );
      // No aggregated list in this form.
      expect(container.querySelector(".edge-detail-list")).toBeNull();
    });

    it("omits the sections the edge does not carry", () => {
      const { container } = render(
        <EdgeDetailPanel
          edge={{ from: "A", to: "B", kind: "sync", links: [] }}
          anchorX={0}
          anchorY={0}
          onClose={() => {}}
        />,
      );
      expect(container.querySelector(".node-detail-description")).toBeNull();
      expect(container.querySelector(".node-detail-links")).toBeNull();
    });

    it("renders only links whose scheme is allowed", () => {
      const { container } = render(
        <EdgeDetailPanel
          edge={{
            from: "A",
            to: "B",
            kind: "sync",
            links: [
              { url: "https://runbook.example.com/x", label: "Runbook" },
              { url: "javascript:alert(1)", label: "Nope" },
            ],
          }}
          anchorX={0}
          anchorY={0}
          onClose={() => {}}
        />,
      );
      const anchors = container.querySelectorAll(".node-detail-links a");
      expect(anchors).toHaveLength(1);
      expect(anchors[0].getAttribute("href")).toBe("https://runbook.example.com/x");
    });

    it("opens a document that is there, and names the others with their paths (#4479)", () => {
      const link = (name: string, status?: "found" | "missing") => ({
        url: `./${name}.md`,
        document: { path: `/projects/p/${name}.md`, status },
      });
      const { container } = render(
        <EdgeDetailPanel
          edge={{
            from: "A",
            to: "B",
            kind: "sync",
            links: [link("there", "found"), link("gone", "missing"), link("unknown")],
          }}
          anchorX={0}
          anchorY={0}
          onClose={() => {}}
        />,
      );
      const rows = [...container.querySelectorAll(".node-detail-links li")];
      expect(rows.map((row) => [row.textContent, row.querySelector("button") !== null])).toEqual([
        ["📖 /projects/p/there.md", true],
        ["📖 ./gone.md", false],
        ["📖 ./unknown.md", false],
      ]);
      expect(container.querySelector(".node-detail-links a")).toBeNull();
    });

    it("names a service on both sides of the view as the model does (#4347)", () => {
      const { svg } = compile(
        `system Shop { service Sales { domain Order {} Sales -> Pay.Gateway "charge" } }
system Pay { service Gateway { Gateway -> Shop.Sales "result" } }`,
        { viewPath: ["Shop", "Sales"] },
      );
      const titleOf = (label: string) => {
        const [, from, to] = new RegExp(
          `data-edge-from="([^"]*)" data-edge-to="([^"]*)"[^>]*data-edge-label="${label}"`,
        ).exec(svg)!;
        const { container } = render(
          <EdgeDetailPanel
            edge={{ from, to, kind: "sync", label, links: [] }}
            anchorX={0}
            anchorY={0}
            onClose={() => {}}
          />,
        );
        return container.querySelector(".node-detail-label")!.textContent;
      };
      expect(titleOf("charge")).toBe("Sales → Pay.Gateway");
      expect(titleOf("result")).toBe("Pay.Gateway → Sales");
    });

    it("localizes its section titles", () => {
      const { getByText } = render(
        <EdgeDetailPanel
          edge={{ from: "A", to: "B", kind: "sync", label: "calls", links: [] }}
          anchorX={0}
          anchorY={0}
          onClose={() => {}}
        />,
        "ja",
      );
      expect(getByText("🏷 ラベル")).toBeTruthy();
    });
  });
});
