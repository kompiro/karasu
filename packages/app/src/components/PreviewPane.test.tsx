// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render as rtlRender, fireEvent, cleanup, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { PreviewPane } from "./PreviewPane.js";
import { LocaleProvider } from "../i18n/index.js";
import {
  compile,
  compileProject,
  compileSystemDiff,
  InMemoryFileSystemProvider,
  type NodeDiffMeta,
  type NodeMetadata,
} from "@karasu-tools/core";
import { useEmptyStateLabels } from "../i18n/use-empty-state-labels.js";

afterEach(cleanup);

// PreviewPane's NodeDetailPanel sub-component calls useTranslation, so wrap.
// Also wrap rerender so re-renders keep the provider.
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

function baseProps() {
  return {
    svg: "",
    diagnostics: [],
    nodeMetadata: new Map(),
    onPickEdgeDirection: vi.fn<(id: string, direction: string) => void>(),
  };
}

/**
 * Simulate a click: mouseDown on the container sets isDraggingRef.current=true (via the
 * component's handleMouseDown). After mouseDown, React re-renders (isDragging state changes).
 * The injected diagram is kept across that re-render now that its `{ __html }` object is
 * memoized on `svg` (#2789), but `getTarget` still queries lazily so a test does not
 * depend on it.
 * Both events use the same coordinates (dx=dy=0 < CLICK_THRESHOLD=3).
 */
function click(container: HTMLElement, getTarget: () => Element) {
  fireEvent.mouseDown(container, { button: 0, clientX: 10, clientY: 10 });
  fireEvent.mouseUp(getTarget(), { button: 0, clientX: 10, clientY: 10 });
}

/**
 * In jsdom, mouse events dispatched on SVG elements do not bubble to HTML parent
 * elements. To keep click-handler tests simple and reliable, the `svg` prop in these
 * tests uses HTML <div> elements (with the same data-* attributes the component logic
 * reads) instead of actual SVG markup. The component injects the prop value via
 * dangerouslySetInnerHTML — any HTML is valid.
 */
describe("PreviewPane", () => {
  describe("onClearHighlight", () => {
    it("calls onDrillDown and onClearHighlight when a node with children is clicked", () => {
      const onClearHighlight = vi.fn<() => void>();
      const onDrillDown = vi.fn<() => void>();
      const svg = `<div data-node-id="svc" data-has-children="true"></div>`;

      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg={svg}
          viewPath={[]}
          onDrillDown={onDrillDown}
          onClearHighlight={onClearHighlight}
        />,
      );

      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () =>
        container.querySelector("[data-node-id='svc']")!,
      );

      expect(onClearHighlight).toHaveBeenCalledOnce();
      expect(onDrillDown).toHaveBeenCalledWith(["svc"]);
    });

    it("calls onClearHighlight when a leaf node is clicked", () => {
      const onClearHighlight = vi.fn<() => void>();
      const svg = `<div data-node-id="leaf" data-has-children="false"></div>`;

      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} onClearHighlight={onClearHighlight} />,
      );

      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () =>
        container.querySelector("[data-node-id='leaf']")!,
      );

      expect(onClearHighlight).toHaveBeenCalledOnce();
    });

    it("does not call onClearHighlight when a deploy container is clicked", () => {
      const onClearHighlight = vi.fn<() => void>();
      const onContainerClick = vi.fn<() => void>();
      const svg = `<div data-container-id="zone-a" data-realized-node-id="zone-a"></div>`;

      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg={svg}
          onContainerClick={onContainerClick}
          onClearHighlight={onClearHighlight}
        />,
      );

      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () =>
        container.querySelector("[data-container-id='zone-a']")!,
      );

      expect(onContainerClick).toHaveBeenCalledWith("zone-a", null);
      expect(onClearHighlight).not.toHaveBeenCalled();
    });

    it("hands over the realized node id, not the container id (#2818)", () => {
      const onContainerClick = vi.fn<() => void>();
      // A quoted id: the container's identity keeps the quotes (ADR-2714), the
      // node the system view draws does not.
      const svg = `<div data-container-id='"www.example.com"' data-realized-node-id="www.example.com"></div>`;

      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} onContainerClick={onContainerClick} />,
      );

      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () =>
        container.querySelector("[data-realized-node-id='www.example.com']")!,
      );

      expect(onContainerClick).toHaveBeenCalledWith("www.example.com", null);
    });

    it("hands over null when the container realizes no single node (#2818)", () => {
      const onContainerClick = vi.fn<() => void>();
      // A qualified container (two systems share the bare id): the view still
      // switches, but there is no node id the system view could light.
      const svg = `<div data-container-id="Shop.Api"></div>`;

      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} onContainerClick={onContainerClick} />,
      );

      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () =>
        container.querySelector("[data-container-id='Shop.Api']")!,
      );

      expect(onContainerClick).toHaveBeenCalledWith(null, null);
    });

    it.each(["__unclassified__", "__job_band__"])(
      "does not cross-navigate when the synthetic %s container is clicked (#1738)",
      (syntheticId) => {
        const onContainerClick = vi.fn<() => void>();
        const svg = `<div data-container-id="${syntheticId}"></div>`;

        const { container } = render(
          <PreviewPane {...baseProps()} svg={svg} onContainerClick={onContainerClick} />,
        );

        const previewContainer = container.querySelector(".preview-container")!;
        click(previewContainer as HTMLElement, () =>
          container.querySelector(`[data-container-id='${syntheticId}']`)!,
        );

        // Synthetic containers are not real services → no dead navigation.
        expect(onContainerClick).not.toHaveBeenCalled();
      },
    );

    it("calls onClearHighlight when the diagram background is clicked", () => {
      const onClearHighlight = vi.fn<() => void>();
      const svg = `<div data-node-id="svc"></div>`;

      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg={svg}
          highlightedNodeId="svc"
          onClearHighlight={onClearHighlight}
        />,
      );

      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () => previewContainer);

      expect(onClearHighlight).toHaveBeenCalledTimes(1);
    });

    it("keeps the highlight when the diagram background is dragged", () => {
      const onClearHighlight = vi.fn<() => void>();
      const svg = `<div data-node-id="svc"></div>`;

      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg={svg}
          highlightedNodeId="svc"
          onClearHighlight={onClearHighlight}
        />,
      );

      // A pan: the pointer moves past CLICK_THRESHOLD between down and up.
      const previewContainer = container.querySelector(".preview-container")!;
      fireEvent.mouseDown(previewContainer, { button: 0, clientX: 10, clientY: 10 });
      fireEvent.mouseUp(previewContainer, { button: 0, clientX: 60, clientY: 60 });

      expect(onClearHighlight).not.toHaveBeenCalled();
    });
  });

  describe("highlightedNodeId", () => {
    it("applies .karasu-highlighted class to the matching element", () => {
      const svg = `<div data-node-id="svc"></div>`;

      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} highlightedNodeId="svc" />,
      );

      const node = container.querySelector("[data-node-id='svc']");
      expect(node?.classList.contains("karasu-highlighted")).toBe(true);
    });

    it("lights the card at the highlighted path among cards of one id (#4237)", () => {
      const svg = `<div data-node-id="T" data-node-path="A.T"></div><div data-node-id="T" data-node-path="B.T"></div>`;
      const lit = (path: string | null) => {
        const { container } = render(
          <PreviewPane
            {...baseProps()}
            svg={svg}
            highlightedNodeId="T"
            highlightedNodePath={path}
          />,
        );
        return [...container.querySelectorAll(".karasu-highlighted")].map((el) =>
          el.getAttribute("data-node-path"),
        );
      };
      expect(lit("B.T")).toEqual(["B.T"]);
      expect(lit("C.T")).toEqual([]);
      // A shared anchor carries the id alone: the first card.
      expect(lit(null)).toEqual(["A.T"]);
    });

    it("keeps .karasu-highlighted across a re-render that leaves the diagram unchanged (#2789)", () => {
      const svg = `<div data-node-id="svc"></div>`;

      const { container, rerender } = render(
        <PreviewPane {...baseProps()} svg={svg} highlightedNodeId="svc" />,
      );
      const before = container.querySelector("[data-node-id='svc']");
      expect(before?.classList.contains("karasu-highlighted")).toBe(true);

      // Same svg and highlight, fresh objects for everything else: what a
      // parent re-render for an unrelated reason hands down. Neither of the
      // highlight effect's dependencies changes, so it does not run again,
      // and the class survives only if the diagram was not re-injected.
      // This is the behaviour, not the fix: react-dom 19.3 compares the string
      // before assigning `innerHTML`, so it also passes with the memo in
      // `InjectedHtml` removed. `InjectedHtml.test.tsx` covers the memo (#3806).
      rerender(<PreviewPane {...baseProps()} svg={svg} highlightedNodeId="svc" />);

      const after = container.querySelector("[data-node-id='svc']");
      expect(after).toBe(before);
      expect(after?.classList.contains("karasu-highlighted")).toBe(true);
    });

    it("removes .karasu-highlighted when highlightedNodeId becomes null", () => {
      const svg = `<div data-node-id="svc"></div>`;

      const { container, rerender } = render(
        <PreviewPane {...baseProps()} svg={svg} highlightedNodeId="svc" />,
      );

      rerender(<PreviewPane {...baseProps()} svg={svg} highlightedNodeId={null} />);

      const node = container.querySelector("[data-node-id='svc']");
      expect(node?.classList.contains("karasu-highlighted")).toBe(false);
    });

    // #2818: the deploy pane matches on the node a container realizes, and on
    // nothing else. The deploy view's `data-node-id` is the unit id space — an
    // unclassified unit `oci Api {}` carries the bare `Api` — so a fallback
    // chain would let it take a highlight meant for the container (TPL-2818).
    it("matches only data-realized-node-id when the pane is told to (#2818)", () => {
      const svg = `<div data-node-id="Api" data-unit></div><div data-container-id="Api" data-realized-node-id="Api" data-container></div>`;

      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg={svg}
          highlightedNodeId="Api"
          highlightAttribute="data-realized-node-id"
        />,
      );

      expect(
        container.querySelector("[data-container]")?.classList.contains("karasu-highlighted"),
      ).toBe(true);
      expect(container.querySelector("[data-unit]")?.classList.contains("karasu-highlighted")).toBe(
        false,
      );
    });

    it("does not fall back to the container when matching data-node-id (#2818)", () => {
      // A quoted id spelled as the container's identity: the default attribute
      // must not find it, because `"www.example.com"` is not a node id.
      const svg = `<div data-container-id='"www.example.com"' data-realized-node-id="www.example.com"></div>`;

      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} highlightedNodeId='"www.example.com"' />,
      );

      expect(container.querySelector(".karasu-highlighted")).toBeNull();
    });
  });

  describe("onJumpToEditor", () => {
    it("calls onJumpToEditor with the clicked node's id when 'Jump to editor' is clicked", () => {
      const onJumpToEditor = vi.fn<() => void>();
      const svg = `<div data-node-id="leaf-svc" data-has-children="false"></div>`;
      const metadata: NodeMetadata = {
        kind: "service",
        label: "Leaf Service",
        description: "",
        links: [],
        tags: [],
        annotations: [],
        hasChildren: false,
      };
      const nodeMetadata = new Map([["leaf-svc", metadata]]);

      const { container, getByText } = render(
        <PreviewPane
          {...baseProps()}
          svg={svg}
          nodeMetadata={nodeMetadata}
          onJumpToEditor={onJumpToEditor}
        />,
      );

      const previewContainer = container.querySelector(".preview-container")!;
      // Click the leaf node to open the detail panel
      click(previewContainer as HTMLElement, () =>
        container.querySelector("[data-node-id='leaf-svc']")!,
      );

      // Click "Jump to editor" in the detail panel
      fireEvent.click(getByText(/Jump to editor/));

      expect(onJumpToEditor).toHaveBeenCalledWith("leaf-svc", null);
    });

    // ADR-177 / #3311: Cmd/Ctrl+click is the jump, on any node. A drillable
    // node must jump instead of drilling, or the modifier would be dead there.
    function modifierClick(
      container: HTMLElement,
      getTarget: () => Element,
      modifier: "metaKey" | "ctrlKey",
    ) {
      fireEvent.mouseDown(container, { button: 0, clientX: 10, clientY: 10 });
      fireEvent.mouseUp(getTarget(), { button: 0, clientX: 10, clientY: 10, [modifier]: true });
    }

    it.each(["metaKey", "ctrlKey"] as const)(
      "jumps on %s+click of a drillable node instead of drilling",
      (modifier) => {
        const onJumpToEditor = vi.fn<(id: string) => void>();
        const onDrillDown = vi.fn<(path: string[]) => void>();
        const svg = `<div data-node-id="parent-svc" data-has-children="true"></div>`;
        const { container } = render(
          <PreviewPane
            {...baseProps()}
            svg={svg}
            onDrillDown={onDrillDown}
            onJumpToEditor={onJumpToEditor}
          />,
        );
        const previewContainer = container.querySelector(".preview-container") as HTMLElement;
        modifierClick(
          previewContainer,
          () => container.querySelector("[data-node-id='parent-svc']")!,
          modifier,
        );
        expect(onJumpToEditor).toHaveBeenCalledWith("parent-svc", null);
        expect(onDrillDown).not.toHaveBeenCalled();
      },
    );

    it.each([
      ["jumps to", "metaKey", "onJumpToEditor", ["T", "B.T"]],
      ["expands", undefined, "onTeamToggle", ['["B","T"]']],
    ] as const)("%s the clicked team among teams of one id (#4237)", (_, modifier, prop, args) => {
      const handler = vi.fn<(...a: unknown[]) => void>();
      const svg = `<div data-node-id="T" data-team-id="T" data-node-path="A.T"></div><div data-node-id="T" data-team-id="T" data-node-path="B.T"></div>`;
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} {...{ [prop]: handler }} />,
      );
      const card = () => container.querySelector("[data-node-path='B.T']")!;
      const pane = container.querySelector(".preview-container") as HTMLElement;
      if (modifier) modifierClick(pane, card, modifier);
      else click(pane, card);
      expect(handler).toHaveBeenCalledWith(...args);
    });

    it("hands over the path of the team chip that was clicked (#4237)", () => {
      const onTeamButtonClick = vi.fn<(id: string, path?: readonly string[]) => void>();
      const svg = `<div data-team-button="T" data-team-path="B.T"></div>`;
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} onTeamButtonClick={onTeamButtonClick} />,
      );
      click(container.querySelector(".preview-container") as HTMLElement, () =>
        container.querySelector("[data-team-button]")!,
      );
      expect(onTeamButtonClick).toHaveBeenCalledWith("T", ["B", "T"]);
    });

    it("hands over the one node a qualified container realizes (#2935)", () => {
      const onContainerClick = vi.fn<() => void>();
      const onJumpToEditor = vi.fn<() => void>();
      const svg = `<div data-container-id="Admin.Api" data-realized-node-path="Admin.Api"><div data-node-id="Admin.Api::pod"></div></div>`;
      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg={svg}
          onContainerClick={onContainerClick}
          onJumpToEditor={onJumpToEditor}
        />,
      );
      const pane = container.querySelector(".preview-container") as HTMLElement;
      const card = () => container.querySelector("[data-node-id='Admin.Api::pod']")!;
      click(pane, card);
      expect(onContainerClick).toHaveBeenCalledWith(null, "Admin.Api");
      modifierClick(pane, card, "metaKey");
      expect(onJumpToEditor).toHaveBeenCalledWith("Api", "Admin.Api");
    });

    it("jumps to the node a deploy card realizes, not its composite key", () => {
      const onJumpToEditor = vi.fn<(id: string) => void>();
      const svg = `<div data-container-id="Api" data-realized-node-id="Api"><div data-node-id="Api::api-pod"></div></div><div data-container-id="__unclassified__"><div data-node-id="__unclassified__::job"></div></div>`;
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} onJumpToEditor={onJumpToEditor} />,
      );
      const previewContainer = container.querySelector(".preview-container") as HTMLElement;
      modifierClick(
        previewContainer,
        () => container.querySelector("[data-node-id='Api::api-pod']")!,
        "metaKey",
      );
      expect(onJumpToEditor).toHaveBeenCalledWith("Api", null);

      modifierClick(
        previewContainer,
        () => container.querySelector("[data-node-id='__unclassified__::job']")!,
        "metaKey",
      );
      expect(onJumpToEditor).toHaveBeenCalledTimes(1);
    });

    it("drills on Cmd+click when the host offers no jump", () => {
      const onDrillDown = vi.fn<(path: string[]) => void>();
      const svg = `<div data-node-id="parent-svc" data-has-children="true"></div>`;
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} onDrillDown={onDrillDown} />,
      );
      const previewContainer = container.querySelector(".preview-container") as HTMLElement;
      modifierClick(
        previewContainer,
        () => container.querySelector("[data-node-id='parent-svc']")!,
        "metaKey",
      );
      expect(onDrillDown).toHaveBeenCalledWith(["parent-svc"]);
    });

    it("offers no 'Jump to editor' when the host offers no jump", () => {
      const svg = `<div data-node-id="leaf-svc" data-has-children="false"></div>`;
      const metadata: NodeMetadata = {
        kind: "service",
        label: "Leaf Service",
        description: "",
        links: [],
        tags: [],
        annotations: [],
        hasChildren: false,
      };
      const { container, queryByText, getByText } = render(
        <PreviewPane {...baseProps()} svg={svg} nodeMetadata={new Map([["leaf-svc", metadata]])} />,
      );
      click(container.querySelector(".preview-container") as HTMLElement, () =>
        container.querySelector("[data-node-id='leaf-svc']")!,
      );
      expect(getByText("Leaf Service")).toBeTruthy();
      expect(queryByText(/Jump to editor/)).toBeNull();
    });
  });

  describe("edge detail panel", () => {
    it("opens EdgeDetailPanel when a [data-domain-edges] element is clicked", () => {
      const edges = [
        {
          fromDomainId: "OrderDomain",
          fromDomainLabel: "Order Domain",
          toDomainId: "PaymentDomain",
          toDomainLabel: "Payment Domain",
          label: "decides payment",
        },
        {
          fromDomainId: "InvoiceDomain",
          fromDomainLabel: "Invoice Domain",
          toDomainId: "LedgerDomain",
          toDomainLabel: "Ledger Domain",
          label: "posts invoice",
        },
      ];
      const svg = `<div data-domain-edges='${JSON.stringify(edges)}'></div>`;

      const { container, getByText } = render(<PreviewPane {...baseProps()} svg={svg} />);

      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () => container.querySelector("[data-domain-edges]")!);

      // Panel header shows the count
      expect(getByText("2 domain edges")).toBeTruthy();
      // Panel lists the constituent edges
      expect(getByText("Order Domain → Payment Domain")).toBeTruthy();
      expect(getByText('"decides payment"')).toBeTruthy();
    });

    it("closes EdgeDetailPanel when the × button is clicked", () => {
      const edges = [
        {
          fromDomainId: "A",
          fromDomainLabel: "Domain A",
          toDomainId: "B",
          toDomainLabel: "Domain B",
          label: "calls",
        },
        {
          fromDomainId: "C",
          fromDomainLabel: "Domain C",
          toDomainId: "D",
          toDomainLabel: "Domain D",
        },
      ];
      const svg = `<div data-domain-edges='${JSON.stringify(edges)}'></div>`;

      const { container, getByText, queryByText } = render(
        <PreviewPane {...baseProps()} svg={svg} />,
      );

      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () => container.querySelector("[data-domain-edges]")!);
      expect(getByText("2 domain edges")).toBeTruthy();

      // Click the close button
      const closeBtn = container.querySelector(".node-detail-close")!;
      fireEvent.click(closeBtn);
      expect(queryByText("2 domain edges")).toBeNull();
    });

    it("closes EdgeDetailPanel when clicking outside any node", () => {
      const edges = [
        { fromDomainId: "A", fromDomainLabel: "A", toDomainId: "B", toDomainLabel: "B" },
        { fromDomainId: "C", fromDomainLabel: "C", toDomainId: "D", toDomainLabel: "D" },
      ];
      const svg = `<div data-domain-edges='${JSON.stringify(edges)}'></div>`;

      const { container, queryByText } = render(<PreviewPane {...baseProps()} svg={svg} />);

      const previewContainer = container.querySelector(".preview-container")!;
      // Open panel
      click(previewContainer as HTMLElement, () => container.querySelector("[data-domain-edges]")!);

      // Click on the container itself (no node or domain-edges target)
      click(previewContainer as HTMLElement, () => previewContainer);
      expect(queryByText("2 domain edges")).toBeNull();
    });

    // The edge property block (#2543): a regular edge that carries prose or a
    // link opens the same panel in its single-edge form.
    it("opens EdgeDetailPanel for a regular edge carrying a description", () => {
      const svg =
        `<g data-edge-canonical-id="orderPlaced" data-edge-from="OrderSvc" data-edge-to="PaymentSvc"` +
        ` data-edge-kind="async" data-edge-label="places an order"` +
        ` data-edge-description="At-least-once."></g>`;

      const { container, getByText } = render(<PreviewPane {...baseProps()} svg={svg} />);
      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () =>
        container.querySelector("[data-edge-description]")!,
      );

      expect(getByText("OrderSvc ⇢ PaymentSvc")).toBeTruthy();
      expect(getByText("places an order")).toBeTruthy();
      expect(container.querySelector(".node-detail-description")?.textContent).toContain(
        "At-least-once.",
      );
    });

    it("lists an edge's links and drops a disallowed scheme", () => {
      const links = [
        { url: "https://runbook.example.com/x", label: "Runbook" },
        { url: "javascript:alert(1)", label: "Nope" },
      ];
      const svg =
        `<g data-edge-canonical-id="e1" data-edge-from="A" data-edge-to="B" data-edge-kind="sync"` +
        ` data-edge-links='${JSON.stringify(links)}'></g>`;

      const { container, getByText, queryByText } = render(
        <PreviewPane {...baseProps()} svg={svg} />,
      );
      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () => container.querySelector("[data-edge-links]")!);

      expect(getByText(/Runbook/)).toBeTruthy();
      expect(queryByText(/Nope/)).toBeNull();
    });

    it("leaves an edge with no block alone: no panel opens", () => {
      const svg =
        `<g data-edge-canonical-id="e1" data-edge-from="A" data-edge-to="B"` +
        ` data-edge-kind="sync" data-edge-label="calls"></g>`;

      const { container } = render(<PreviewPane {...baseProps()} svg={svg} />);
      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () =>
        container.querySelector("[data-edge-canonical-id]")!,
      );

      expect(container.querySelector(".node-detail-panel")).toBeNull();
    });
  });

  describe("error state overlay", () => {
    it("shows overlay and has-errors class when errors are present and svg is non-empty", () => {
      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg="<svg><text>stale diagram</text></svg>"
          diagnostics={[
            { severity: "error", code: "generic-text", params: { text: "Syntax error" } },
          ]}
        />,
      );

      expect(container.querySelector(".preview-pane--has-errors")).not.toBeNull();
      expect(container.querySelector(".error-state-overlay")).not.toBeNull();
      expect(container.querySelector(".error-state-badge")).not.toBeNull();
    });

    it("does not show overlay when errors are present but svg is empty", () => {
      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg=""
          diagnostics={[
            { severity: "error", code: "generic-text", params: { text: "Syntax error" } },
          ]}
        />,
      );

      expect(container.querySelector(".preview-pane--has-errors")).not.toBeNull();
      expect(container.querySelector(".error-state-overlay")).toBeNull();
    });

    it("does not show overlay when no errors are present", () => {
      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg="<svg><text>valid diagram</text></svg>"
          diagnostics={[
            { severity: "warning", code: "generic-text", params: { text: "Some warning" } },
          ]}
        />,
      );

      expect(container.querySelector(".preview-pane--has-errors")).toBeNull();
      expect(container.querySelector(".error-state-overlay")).toBeNull();
    });
  });

  describe("edge context menu", () => {
    // shadcn migration (#1368, #1400): EdgeContextMenu is a Radix DropdownMenu
    // and its content renders through a portal attached to `document.body`, so
    // menu DOM is NOT inside `container`. Query the menu from document scope.
    // Direction items are `DropdownMenuItem`s — `div[role="menuitem"]`, not
    // `<button>`.
    const queryMenu = () => document.querySelector(".edge-context-menu");
    const queryItems = () =>
      document.querySelectorAll<HTMLElement>(
        '.edge-context-menu [role="menuitem"].context-menu-item',
      );
    const queryTarget = () => document.querySelector(".context-menu-header__target");

    it("opens the menu on right-click of an edge group with a canonical id", () => {
      const svg = `<div data-edge-from="A" data-edge-to="B" data-edge-kind="sync" data-edge-canonical-id="A->B"></div>`;
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} styleTargetPath="/style.krs.style" />,
      );
      const edge = container.querySelector("[data-edge-canonical-id]")!;
      fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 });
      const menu = queryMenu();
      expect(menu).not.toBeNull();
      expect(menu!.textContent).toContain("A->B");
    });

    it("shows the edge's authored label when data-edge-label is present", () => {
      const svg = `<div data-edge-from="A" data-edge-to="B" data-edge-kind="sync" data-edge-canonical-id="A->B" data-edge-label="Process payment"></div>`;
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} styleTargetPath="/style.krs.style" />,
      );
      const edge = container.querySelector("[data-edge-canonical-id]")!;
      fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 });
      const label = document.querySelector(".context-menu-header__label");
      expect(label).not.toBeNull();
      expect(label!.textContent).toContain("Process payment");
    });

    it("omits the label row for unlabelled edges (no data-edge-label)", () => {
      const svg = `<div data-edge-from="A" data-edge-to="B" data-edge-kind="sync" data-edge-canonical-id="A->B"></div>`;
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} styleTargetPath="/style.krs.style" />,
      );
      const edge = container.querySelector("[data-edge-canonical-id]")!;
      fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 });
      expect(queryMenu()).not.toBeNull();
      expect(document.querySelector(".context-menu-header__label")).toBeNull();
    });

    // #3311: every item in the menu is a write, so a host that cannot write
    // (the VS Code webview before #3313) gets no menu at all.
    it("does not open the menu when the host is read-only", () => {
      const svg = `<div data-edge-from="A" data-edge-to="B" data-edge-kind="sync" data-edge-canonical-id="A->B"></div>`;
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} styleTargetPath="/style.krs.style" readOnly />,
      );
      const edge = container.querySelector("[data-edge-canonical-id]")!;
      expect(fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 })).toBe(true);
      expect(queryMenu()).toBeNull();
    });

    // #4501: an open `.svg` takes no direction, so the app passes no writer.
    it("does not open the menu when nothing takes the direction", () => {
      const svg = `<div data-edge-from="A" data-edge-to="B" data-edge-kind="sync" data-edge-canonical-id="A->B"></div>`;
      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg={svg}
          styleTargetPath="/style.krs.style"
          onPickEdgeDirection={undefined}
        />,
      );
      const edge = container.querySelector("[data-edge-canonical-id]")!;
      expect(fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 })).toBe(true);
      expect(queryMenu()).toBeNull();
    });

    it("does not open the menu on right-click outside an edge", () => {
      const svg = `<div data-node-id="svc"></div>`;
      const { container } = render(<PreviewPane {...baseProps()} svg={svg} />);
      const node = container.querySelector("[data-node-id='svc']")!;
      fireEvent.contextMenu(node, { clientX: 50, clientY: 60 });
      expect(queryMenu()).toBeNull();
    });

    it("calls onPickEdgeDirection when a direction is chosen", async () => {
      const user = userEvent.setup();
      const onPick = vi.fn<(id: string, direction: string) => void>();
      const svg = `<div data-edge-from="A" data-edge-to="B" data-edge-kind="sync" data-edge-canonical-id="criticalWrite"></div>`;
      const { container } = render(
        <PreviewPane
          {...baseProps()}
          svg={svg}
          styleTargetPath="/style.krs.style"
          onPickEdgeDirection={onPick}
        />,
      );
      const edge = container.querySelector("[data-edge-canonical-id]")!;
      fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 });
      const downItem = Array.from(queryItems()).find((b) =>
        b.textContent?.includes("Down"),
      ) as HTMLElement;
      // Radix DropdownMenuItem activates on the full pointer sequence — use
      // userEvent, not fireEvent.click (.claude/rules/testing.md).
      await user.click(downItem);
      expect(onPick).toHaveBeenCalledWith("criticalWrite", "down");
    });

    it("disables the direction items when no styleTargetPath is set", () => {
      const svg = `<div data-edge-from="A" data-edge-to="B" data-edge-kind="sync" data-edge-canonical-id="A->B"></div>`;
      const { container } = render(<PreviewPane {...baseProps()} svg={svg} />);
      const edge = container.querySelector("[data-edge-canonical-id]")!;
      fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 });
      const items = queryItems();
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        // Radix marks a disabled DropdownMenuItem with aria-disabled +
        // data-disabled (a `div` has no `.disabled` property).
        expect(item.getAttribute("aria-disabled")).toBe("true");
        expect(item.hasAttribute("data-disabled")).toBe(true);
      }
    });

    it("shows the resolved target path basename in the menu header", () => {
      const svg = `<div data-edge-from="A" data-edge-to="B" data-edge-kind="sync" data-edge-canonical-id="A->B"></div>`;
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} styleTargetPath="/project/site.krs.style" />,
      );
      const edge = container.querySelector("[data-edge-canonical-id]")!;
      fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 });
      const target = queryTarget();
      expect(target).not.toBeNull();
      // basename is shown inline; full path lives on the title attribute
      expect(target!.textContent).toContain("site.krs.style");
      expect(target!.getAttribute("title")).toBe("/project/site.krs.style");
    });

    it("omits the target path line when there is no styleTargetPath", () => {
      const svg = `<div data-edge-from="A" data-edge-to="B" data-edge-kind="sync" data-edge-canonical-id="A->B"></div>`;
      const { container } = render(<PreviewPane {...baseProps()} svg={svg} />);
      const edge = container.querySelector("[data-edge-canonical-id]")!;
      fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 });
      expect(queryTarget()).toBeNull();
    });
  });

  // #2632: every drawn edge carries a hit-line, so an edge with no canonical id
  // (a deploy edge, a ghost edge, an edge whose id a base collision cleared) now receives
  // the pane's delegated pointer events too. These pin what each of them does.
  describe("an edge without a canonical id (#2632)", () => {
    const unaddressed = (extra = "") =>
      `<g class="krs-edge" data-edge-from="A" data-edge-to="B" data-edge-kind="sync"${extra}>` +
      `<div class="krs-edge__hitline"></div></g>`;

    it("opens no menu on right-click and leaves the browser's own menu alone", () => {
      const { container } = render(
        <PreviewPane {...baseProps()} svg={unaddressed()} styleTargetPath="/style.krs.style" />,
      );
      const hitline = container.querySelector(".krs-edge__hitline")!;
      // `fireEvent` returns false when a handler called preventDefault.
      expect(fireEvent.contextMenu(hitline, { clientX: 50, clientY: 60 })).toBe(true);
      expect(document.querySelector(".edge-context-menu")).toBeNull();
    });

    it("closes an open detail panel on a click, as a click off any node does", () => {
      const domainEdges = [
        { fromDomainId: "C", fromDomainLabel: "Domain C", toDomainId: "D", toDomainLabel: "D" },
        { fromDomainId: "E", fromDomainLabel: "Domain E", toDomainId: "F", toDomainLabel: "F" },
      ];
      const svg = `<div data-domain-edges='${JSON.stringify(domainEdges)}'></div>${unaddressed()}`;
      const { container, queryByText } = render(<PreviewPane {...baseProps()} svg={svg} />);
      const previewContainer = container.querySelector<HTMLElement>(".preview-container")!;
      click(previewContainer, () => container.querySelector("[data-domain-edges]")!);
      expect(queryByText("2 domain edges")).toBeTruthy();

      // No cards to draw, so the focus canvas cannot open either (#3031).
      click(previewContainer, () => container.querySelector(".krs-edge__hitline")!);
      expect(queryByText("2 domain edges")).toBeNull();
      expect(container.querySelector(".node-detail-panel")).toBeNull();
      expect(container.querySelector(".focus-canvas")).toBeNull();
    });

    it("still opens its detail panel when it carries a description (#2543)", () => {
      const svg = unaddressed(' data-edge-description="At-least-once."');
      const { container } = render(<PreviewPane {...baseProps()} svg={svg} />);
      const previewContainer = container.querySelector<HTMLElement>(".preview-container")!;
      click(previewContainer, () => container.querySelector(".krs-edge__hitline")!);
      expect(container.querySelector(".node-detail-description")?.textContent).toContain(
        "At-least-once.",
      );
    });
  });

  // #1537: the zoom handler must be a native, non-passive wheel listener so
  // preventDefault actually suppresses page/ancestor scroll. React's synthetic
  // onWheel is passive (React 17+) and would silently drop the preventDefault.
  describe("wheel zoom (#1537)", () => {
    function dispatchWheel(el: Element, deltaY: number) {
      const event = new WheelEvent("wheel", { deltaY, cancelable: true, bubbles: true });
      act(() => {
        el.dispatchEvent(event);
      });
      return event;
    }

    it("calls preventDefault on the wheel event (listener is non-passive)", () => {
      const { container } = render(<PreviewPane {...baseProps()} svg="<div></div>" />);
      const previewContainer = container.querySelector(".preview-container")!;
      const event = dispatchWheel(previewContainer, 100);
      expect(event.defaultPrevented).toBe(true);
    });

    it("zooms out on scroll down and in on scroll up", () => {
      const { container } = render(<PreviewPane {...baseProps()} svg="<div></div>" />);
      const previewContainer = container.querySelector(".preview-container")!;
      const zoomLayer = () => previewContainer.querySelector(".preview-zoom-layer") as HTMLElement;

      dispatchWheel(previewContainer, 100); // scroll down → 0.9×
      expect(zoomLayer().style.transform).toContain("scale(0.9)");

      dispatchWheel(previewContainer, -100); // scroll up → back to ~1×
      expect(zoomLayer().style.transform).toContain("scale(0.99");
    });

    // #3178: zoom and pan chosen for one diagram carried into the next after a
    // drill-down, leaving it tiny or off screen.
    it("keeps the pan and zoom when the same diagram re-renders, and resets both for another diagram", () => {
      const { container, rerender } = render(
        <PreviewPane {...baseProps()} svg="<div>a</div>" diagramKey='["system",null,[]]' />,
      );
      const previewContainer = container.querySelector(".preview-container")!;
      const zoomLayer = () => previewContainer.querySelector(".preview-zoom-layer") as HTMLElement;

      // Pan by (50, 30), then zoom out, so both halves of the transform are non-zero.
      fireEvent.mouseDown(previewContainer, { button: 0, clientX: 10, clientY: 10 });
      fireEvent.mouseMove(previewContainer, { clientX: 60, clientY: 40 });
      fireEvent.mouseUp(previewContainer, { button: 0, clientX: 60, clientY: 40 });
      dispatchWheel(previewContainer, 100);
      expect(zoomLayer().style.transform).toBe("translate(45px, 27px) scale(0.9)");

      // An edit: new SVG, same diagram.
      rerender(
        <PreviewPane {...baseProps()} svg="<div>a edited</div>" diagramKey='["system",null,[]]' />,
      );
      expect(zoomLayer().style.transform).toBe("translate(45px, 27px) scale(0.9)");

      // A drill-down: another diagram.
      rerender(
        <PreviewPane
          {...baseProps()}
          svg="<div>b</div>"
          diagramKey='["system",null,["Payment"]]'
        />,
      );
      // jsdom 31 serializes `translate(0px, 0px)` in its short form `translate(0px)`. Accept
      // both, so the assertion checks the reset and not the CSS serializer.
      expect(zoomLayer().style.transform).toMatch(/^translate\(0px(, 0px)?\) scale\(1\)$/);
    });

    it("removes the wheel listener on unmount", () => {
      const { container, unmount } = render(<PreviewPane {...baseProps()} svg="<div></div>" />);
      const previewContainer = container.querySelector(".preview-container")!;
      unmount();
      // After unmount the detached node no longer mutates state; a dispatched
      // wheel event is simply not prevented (the listener was cleaned up).
      const event = new WheelEvent("wheel", { deltaY: 100, cancelable: true });
      previewContainer.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });

    // Regression guard: a native ancestor listener can't be stopped by a
    // descendant's React synthetic stopPropagation, so detail panels opt out
    // via data-wheel-zoom-ignore. Wheeling over a panel must scroll it, not
    // zoom the diagram (and must not preventDefault, which would cancel the
    // panel's own scroll).
    it("does not zoom when the wheel originates inside a detail panel (#1537)", () => {
      const svg = `<div data-node-id="leaf" data-has-children="false"></div>`;
      const metadata: NodeMetadata = {
        kind: "service",
        label: "Leaf",
        description: "",
        links: [],
        tags: [],
        annotations: [],
        hasChildren: false,
      };
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} nodeMetadata={new Map([["leaf", metadata]])} />,
      );
      const previewContainer = container.querySelector(".preview-container")!;
      // Open the node detail panel by clicking the leaf node.
      click(previewContainer as HTMLElement, () =>
        container.querySelector("[data-node-id='leaf']")!,
      );

      const panel = container.querySelector("[data-wheel-zoom-ignore]");
      expect(panel).not.toBeNull();
      const zoomLayer = () => previewContainer.querySelector(".preview-zoom-layer") as HTMLElement;
      const before = zoomLayer().style.transform;

      const event = new WheelEvent("wheel", { deltaY: 100, cancelable: true, bubbles: true });
      act(() => {
        panel!.dispatchEvent(event);
      });

      // Listener bailed: scroll not cancelled, scale unchanged.
      expect(event.defaultPrevented).toBe(false);
      expect(zoomLayer().style.transform).toBe(before);
    });
  });
});

describe("PreviewPane category collapse controls (#1821)", () => {
  it.each(["infra", "external"] as const)(
    "calls onCategoryToggle('%s') when its control is clicked",
    (category) => {
      const onCategoryToggle = vi.fn<(c: string) => void>();
      const svg = `<div data-collapse-category="${category}"></div>`;
      const { container } = render(
        <PreviewPane {...baseProps()} svg={svg} onCategoryToggle={onCategoryToggle} />,
      );
      const previewContainer = container.querySelector(".preview-container")!;
      click(previewContainer as HTMLElement, () =>
        container.querySelector(`[data-collapse-category='${category}']`)!,
      );
      expect(onCategoryToggle).toHaveBeenCalledWith(category);
    },
  );

  it("ignores an unknown category value", () => {
    const onCategoryToggle = vi.fn<(c: string) => void>();
    const svg = `<div data-collapse-category="bogus"></div>`;
    const { container } = render(
      <PreviewPane {...baseProps()} svg={svg} onCategoryToggle={onCategoryToggle} />,
    );
    const previewContainer = container.querySelector(".preview-container")!;
    click(previewContainer as HTMLElement, () =>
      container.querySelector(`[data-collapse-category='bogus']`)!,
    );
    expect(onCategoryToggle).not.toHaveBeenCalled();
  });
});

describe("PreviewPane group collapse controls (#1858)", () => {
  it("calls onGroupToggle with the team id when a group ⊖/⊕ control is clicked", () => {
    const onGroupToggle = vi.fn<(g: string) => void>();
    const svg = `<div data-collapse-group="payments"></div>`;
    const { container } = render(
      <PreviewPane {...baseProps()} svg={svg} onGroupToggle={onGroupToggle} />,
    );
    const previewContainer = container.querySelector(".preview-container")!;
    click(previewContainer as HTMLElement, () =>
      container.querySelector(`[data-collapse-group='payments']`)!,
    );
    expect(onGroupToggle).toHaveBeenCalledWith("payments");
  });
});

describe("PreviewPane in-place expansion controls (#1921)", () => {
  it("calls onExpandToggle with the service id when a ⊕/⊖ expand control is clicked", () => {
    const onExpandToggle = vi.fn<(s: string) => void>();
    const svg = `<div data-expand-node="OrderService"></div>`;
    const { container } = render(
      <PreviewPane {...baseProps()} svg={svg} onExpandToggle={onExpandToggle} />,
    );
    const previewContainer = container.querySelector(".preview-container")!;
    click(previewContainer as HTMLElement, () =>
      container.querySelector(`[data-expand-node='OrderService']`)!,
    );
    expect(onExpandToggle).toHaveBeenCalledWith("OrderService");
  });
});

describe("data-node-path resolves the clicked card (#2917)", () => {
  // Two cards share `data-node-id="Api"` on the multi-system root; each
  // carries its own `data-node-path`. The click must drill into, and open the
  // panel of, the card that was clicked — not the bare-id index winner.
  const svg = `
    <div data-node-id="Api" data-node-path="Shop.Api" data-has-children="true"></div>
    <div data-node-id="Api" data-node-path="Admin.Api" data-has-children="true"></div>
    <div data-node-id="Leaf" data-node-path="Admin.Leaf" data-has-children="false"></div>
    <div data-node-id="Leaf" data-node-path="Shop.Leaf" data-has-children="false"></div>
  `;
  const metadata = (label: string, viewPath: string[]): NodeMetadata => ({
    kind: "service",
    label,
    links: [],
    tags: [],
    annotations: [],
    hasChildren: false,
    viewPath,
  });
  const previewOf = (container: HTMLElement) =>
    container.querySelector(".preview-container") as HTMLElement;

  it("drills into the clicked card's own path, not the bare-id index winner", () => {
    const onDrillDown = vi.fn<(path: string[]) => void>();
    const nodeMetadata = new Map([["Api", metadata("Api", ["Shop", "Api"])]]);
    const { container } = render(
      <PreviewPane
        {...baseProps()}
        svg={svg}
        nodeMetadata={nodeMetadata}
        onDrillDown={onDrillDown}
      />,
    );
    click(previewOf(container), () => container.querySelector('[data-node-path="Admin.Api"]')!);
    expect(onDrillDown).toHaveBeenCalledWith(["Admin", "Api"]);
  });

  it("decodes a quoted path segment before drilling", () => {
    const onDrillDown = vi.fn<(path: string[]) => void>();
    const quoted = `<div data-node-id="www.example.com" data-node-path="Weird.&quot;www.example.com&quot;" data-has-children="true"></div>`;
    const { container } = render(
      <PreviewPane {...baseProps()} svg={quoted} onDrillDown={onDrillDown} />,
    );
    click(previewOf(container), () => container.querySelector("[data-node-path]")!);
    expect(onDrillDown).toHaveBeenCalledWith(["Weird", "www.example.com"]);
  });

  it("opens the detail panel with the clicked card's own metadata", () => {
    const nodeMetadata = new Map([
      ["Leaf", metadata("Leaf in Admin (index winner)", ["Admin", "Leaf"])],
    ]);
    const nodeMetadataByPath = new Map([
      ["Admin.Leaf", metadata("Leaf in Admin", ["Admin", "Leaf"])],
      ["Shop.Leaf", metadata("Leaf in Shop", ["Shop", "Leaf"])],
    ]);
    const { container, getByText, queryByText } = render(
      <PreviewPane
        {...baseProps()}
        svg={svg}
        nodeMetadata={nodeMetadata}
        nodeMetadataByPath={nodeMetadataByPath}
      />,
    );
    click(previewOf(container), () => container.querySelector('[data-node-path="Shop.Leaf"]')!);
    expect(getByText("Leaf in Shop")).toBeTruthy();
    expect(queryByText("Leaf in Admin (index winner)")).toBeNull();
  });

  it("opens no panel on a ghost without details, whose bare id is another node's (#2935)", () => {
    const { container } = render(
      <PreviewPane
        {...baseProps()}
        svg={`<div data-node-id="Leaf" data-source-node-path="Shop.Billing.Leaf"></div><div data-node-id="Leaf"></div>`}
        nodeMetadata={new Map([["Leaf", metadata("The user Leaf", ["Shop", "Leaf"])]])}
      />,
    );
    const cards = () => container.querySelectorAll("[data-node-id='Leaf']");
    click(previewOf(container), () => cards()[1]);
    expect(container.querySelector(".node-detail-panel")).not.toBeNull();
    click(previewOf(container), () => cards()[0]);
    expect(container.querySelector(".node-detail-panel")).toBeNull();
  });

  it("shows the clicked card's own annotation diff, not the bare-id winner's (#3126)", () => {
    const nodeMetadataByPath = new Map([
      ["Admin.Leaf", metadata("Leaf in Admin", ["Admin", "Leaf"])],
      ["Shop.Leaf", metadata("Leaf in Shop", ["Shop", "Leaf"])],
    ]);
    const diffOf = (added: string): NodeDiffMeta => ({
      state: "unchanged",
      changes: { annotations: { added: [added], removed: [] } },
    });
    const { container } = render(
      <PreviewPane
        {...baseProps()}
        svg={svg}
        nodeMetadataByPath={nodeMetadataByPath}
        nodeDiff={new Map([["Leaf", diffOf("admin_only")]])}
        nodeDiffByPath={
          new Map([
            ["Admin.Leaf", diffOf("admin_only")],
            ["Shop.Leaf", diffOf("shop_only")],
          ])
        }
      />,
    );
    click(previewOf(container), () => container.querySelector('[data-node-path="Shop.Leaf"]')!);
    const diffList = container.querySelector(".node-detail-annotation-diff-list")!;
    expect(diffList.textContent).toContain("@shop_only");
    expect(diffList.textContent).not.toContain("@admin_only");
  });

  it("falls back to the bare-id metadata for a card without a path", () => {
    const bare = `<div data-node-id="Leaf" data-has-children="false"></div>`;
    const nodeMetadata = new Map([["Leaf", metadata("Bare leaf", ["Leaf"])]]);
    const { container, getByText } = render(
      <PreviewPane {...baseProps()} svg={bare} nodeMetadata={nodeMetadata} />,
    );
    click(previewOf(container), () => container.querySelector('[data-node-id="Leaf"]')!);
    expect(getByText("Bare leaf")).toBeTruthy();
  });
});

describe("the ⊕/⊖ controls drawn inside the diagram have accessible names (#4027)", () => {
  const KRS = `system Shop {
  service Web { label "Web $& <\\"beta\\">"
    domain Cart {} }
  service Api { domain Orders {} }
  service Ext [external] {}
  database DB {}
}
organization Org { team Core { label "Core team" owns Web } }`;

  function Diagram(options: Parameters<typeof compile>[1]) {
    const emptyStateLabels = useEmptyStateLabels();
    const { svg } = compile(KRS, { ...options, interactive: true, emptyStateLabels });
    return <PreviewPane {...baseProps()} svg={svg} />;
  }

  it.each([
    [
      "en",
      [
        "Collapse external systems",
        "Collapse infrastructure",
        "Collapse Api",
        'Expand Web $& <"beta">',
      ],
      ["Expand Core team"],
      ["Collapse Core team"],
    ],
    [
      "ja",
      ["外部システム を畳む", "インフラ を畳む", "Api を畳む", 'Web $& <"beta"> を展開'],
      ["Core team を展開"],
      ["Core team を畳む"],
    ],
  ] as const)("%s", (locale, ungrouped, groupClosed, groupOpen) => {
    const names = (options: Parameters<typeof compile>[1]) => {
      const { container } = render(<Diagram {...options} />, locale);
      const found = [
        ...container.querySelectorAll(
          ".krs-expand-control, .krs-cat-collapse, .krs-group-collapse",
        ),
      ].map((el) => el.getAttribute("aria-label"));
      cleanup();
      return found.sort();
    };
    expect(names({ expandedContainers: new Set(["Api"]) })).toEqual([...ungrouped].sort());
    const team = (collapsed: string[]) =>
      names({ groupBy: "team", collapsedGroups: new Set(collapsed) });
    expect(team([])).toEqual(expect.arrayContaining([...groupOpen]));
    expect(team(["Core"])).toEqual(expect.arrayContaining([...groupClosed]));
  });
});

describe("a user beside the frame of a service (#4345)", () => {
  // The user shares its id with a domain of the service, so its card goes by a key.
  const USER = `user Order { label "Order desk" description "Takes the orders" } Order -> Sales`;
  const model = (user: string, domain: string) =>
    `system Shop { ${user} service Sales { domain Bill {} ${domain} } }`;
  const WITH_DOMAIN = model(USER, `domain Order { label "Order domain" }`);

  /**
   * Clicks a card in the view of `Sales`, or in its compare with `before`: the ⓘ of
   * a ghost, as the card itself opens another level (#4366).
   */
  async function clickCard(source: string, before?: string, attribute = 'data-node-kind="user"') {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/index.krs", source);
    const viewPath = ["Shop", "Sales"];
    const result = await compileProject("/p/index.krs", fs, { diagramType: "system", viewPath });
    if (result.diagramType !== "system") throw new Error("expected the system view");
    let { svg } = result;
    if (before !== undefined) {
      await fs.writeFile("/p/before.krs", before);
      const entries = { beforeEntryPath: "/p/before.krs", afterEntryPath: "/p/index.krs" };
      ({ svg } = await compileSystemDiff({ ...entries, fs, viewPath }));
    }
    const card = [...svg.matchAll(/<g( data-node-id="([^"]*)"[^>]*)>/g)].find((g) =>
      g[1].includes(attribute),
    )!;
    const onJumpToEditor = vi.fn<(nodeId: string, nodePath?: string | null) => void>();
    const { container, queryByText } = render(
      <PreviewPane
        {...baseProps()}
        svg={`<div${card[1]}><i data-info-button="${card[2]}"></i></div>`}
        viewPath={viewPath}
        nodeMetadata={result.nodeMetadata}
        nodeMetadataByPath={result.nodeMetadataByPath}
        onJumpToEditor={onJumpToEditor}
      />,
    );
    const preview = container.querySelector(".preview-container") as HTMLElement;
    const target = "[data-source-node-path] [data-info-button], [data-node-path]";
    click(preview, () => container.querySelector(target)!);
    return { id: card[2], container, queryByText, onJumpToEditor };
  }

  it("opens the user's own details, and jumps to the user", async () => {
    const { id, queryByText, onJumpToEditor } = await clickCard(WITH_DOMAIN);
    expect(id).toBe("Shop.Order");
    expect(queryByText("Takes the orders")).toBeTruthy();
    await userEvent.setup().click(queryByText(/Jump to editor/)!);
    expect(onJumpToEditor).toHaveBeenLastCalledWith("Shop.Order", "Shop.Order");
  });

  it("opens them in a compare where the domain of its id was removed (#4346)", async () => {
    const { id, queryByText } = await clickCard(model(USER, ""), WITH_DOMAIN);
    expect(id).toBe("Shop.Order");
    expect(queryByText("Takes the orders")).toBeTruthy();
  });

  it("opens none for a removed user, not even those of the domain of its id", async () => {
    const domain = `domain Order { label "Order domain" }`;
    const { container } = await clickCard(model("", domain), WITH_DOMAIN);
    expect(container.querySelector(".node-detail-panel")).toBeNull();
  });

  it("opens none for a removed domain, not even those of the user of its id (#4346)", async () => {
    const path = 'data-node-path="Shop.Sales.Order"';
    const { container } = await clickCard(model(USER, ""), WITH_DOMAIN, path);
    expect(container.querySelector("[data-node-path]")).not.toBeNull();
    expect(container.querySelector(".node-detail-panel")).toBeNull();
  });
});

describe("a ghost card without children (#2935)", () => {
  it.each([
    ["a domain of another service", "Shop.Billing.Invoice", "Billing's text"],
    ["a service of another system", "Mail.Post", "Mail's text"],
  ])("opens the details of the node it shows from its ⓘ: %s", async (_name, path, text) => {
    const fs = new InMemoryFileSystemProvider();
    // `Invoice` and `Post` are the ids of other nodes of the model too.
    await fs.writeFile(
      "/p/index.krs",
      `system Shop {
  service Post { description "Shop's text" }
  service Web { domain Invoice { description "Web's text" } }
  service Billing { domain Invoice { description "Billing's text" } }
  service Api { domain Order { Order -> Shop.Billing.Invoice } }
  Api -> Mail.Post
}
system Mail { service Post { description "Mail's text" } }`,
    );
    const viewPath = ["Shop", "Api"];
    const result = await compileProject("/p/index.krs", fs, { diagramType: "system", viewPath });
    if (result.diagramType !== "system") throw new Error("expected the system view");
    const cards = [...result.svg.matchAll(/<g( data-node-id="[^>]*)>/g)].map(([, tag]) => tag);
    const card = cards.find((tag) => tag.includes(`data-source-node-path="${path}"`))!;
    const id = /data-node-id="([^"]*)"/.exec(card)![1];
    const onGhostClick = vi.fn<(path: string) => void>();
    const { container, queryByText } = render(
      <PreviewPane
        {...baseProps()}
        svg={`<div${card}><i data-info-button="${id}"></i></div>`}
        onGhostClick={onGhostClick}
        viewPath={viewPath}
        nodeMetadata={result.nodeMetadata}
        nodeMetadataByPath={result.nodeMetadataByPath}
      />,
    );
    const preview = container.querySelector(".preview-container") as HTMLElement;
    click(preview, () => container.querySelector("[data-info-button]")!);
    expect(queryByText(text)).toBeTruthy();
    expect(onGhostClick).not.toHaveBeenCalled();
    // A click beside the button leaves the level, so the panel closes (#4366).
    click(preview, () => container.querySelector("[data-node-id]")!);
    expect(onGhostClick).toHaveBeenCalledExactlyOnceWith(path);
    expect(queryByText(text)).toBeNull();
  });

  it("goes to the deploy view by the id of the node, not by the card's key", async () => {
    const onDeployButtonClick = vi.fn<(id: string) => void>();
    const result = compile("service Post {} deploy p { oci b { realizes Post } }");
    if (result.diagramType !== "system") throw new Error("expected the system view");
    const meta = result.nodeMetadata.get("Post")!;
    expect(meta.hasDeployContainer).toBe(true);
    const { container, getByText } = render(
      <PreviewPane
        {...baseProps()}
        svg={`<div data-node-id="Mail.Post" data-source-node-path="Mail.Post"></div>`}
        nodeMetadataByPath={new Map([["Mail.Post", meta]])}
        onDeployButtonClick={onDeployButtonClick}
      />,
    );
    const preview = container.querySelector(".preview-container") as HTMLElement;
    click(preview, () => container.querySelector("[data-node-id]")!);
    await userEvent.setup().click(getByText(/deploy/i));
    expect(onDeployButtonClick).toHaveBeenCalledExactlyOnceWith("Post");
  });
});

it("opens no details for a removed card whose place another node took (#4346)", async () => {
  const fs = new InMemoryFileSystemProvider();
  const model = (c: string) => `system S { ${c} service D {} C -> D }`;
  await fs.writeFile("/p/before.krs", model(`user C { label "Old user" }`));
  await fs.writeFile("/p/index.krs", model(`service C { label "New service" domain X {} }`));
  const options = { viewPath: [], expandedContainers: new Set(["C"]) };
  const after = await compileProject("/p/index.krs", fs, { diagramType: "system", ...options });
  if (after.diagramType !== "system") throw new Error("expected the system view");
  const entries = { beforeEntryPath: "/p/before.krs", afterEntryPath: "/p/index.krs" };
  const { svg } = await compileSystemDiff({ ...entries, fs, ...options });
  const card = /<g( data-node-id="C" [^>]*data-diff-state="removed"[^>]*)>/.exec(svg)![1];
  expect(after.nodeMetadataByPath.get("S.C")?.label).toBe("New service");
  const { container } = render(
    <PreviewPane
      {...baseProps()}
      svg={`<div${card}></div>`}
      nodeMetadataByPath={after.nodeMetadataByPath}
    />,
  );
  const preview = container.querySelector(".preview-container") as HTMLElement;
  click(preview, () => container.querySelector("[data-node-id]")!);
  expect(container.querySelector(".node-detail-panel")).toBeNull();
});
