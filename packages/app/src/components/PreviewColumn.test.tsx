// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import {
  render as rtlRender,
  renderHook,
  screen,
  fireEvent,
  cleanup,
  act,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { compile, type Diagnostic, type Warning } from "@karasu-tools/core";
import { PreviewColumn, GROUP_BY_AXES } from "./PreviewColumn.js";
import { PreviewProvider, type PreviewContextValue } from "../state/preview-context.js";
import { LocaleProvider } from "../i18n/index.js";
import { CommandProvider, useCommandRegistry } from "../keyboard/command-context.js";
import { readSharedProjectFromHash } from "../utils/inline-share.js";
import { getAppSignals, resetAppSignals } from "../state/app-signals.js";
import { dismissReveal, requestReveal, useRevealRequest } from "../state/preview-reveal.js";
import { PreviewToolbarSlotContext, type PreviewToolbarSlot } from "./preview-toolbar-slot.js";

afterEach(cleanup);

function render(ui: ReactElement, initialLocale: "en" | "ja" = "en") {
  return rtlRender(<LocaleProvider initialLocale={initialLocale}>{ui}</LocaleProvider>);
}

function renderPreview(value: PreviewContextValue) {
  return render(
    <PreviewProvider value={value}>
      <PreviewColumn />
    </PreviewProvider>,
  );
}

/** Renders PreviewColumn under the command registry, exposing the registry. */
function renderPreviewWithRegistry(value: PreviewContextValue) {
  let registry!: ReturnType<typeof useCommandRegistry>;
  function RegistryProbe() {
    registry = useCommandRegistry();
    return null;
  }
  const result = render(
    <CommandProvider>
      <RegistryProbe />
      <PreviewProvider value={value}>
        <PreviewColumn />
      </PreviewProvider>
    </CommandProvider>,
  );
  return { ...result, getRegistry: () => registry };
}

const noop = () => {};
const emptySvg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
const emptyDiagnostics: Diagnostic[] = [];
const emptyWarnings: Warning[] = [];
const sysWarning: Warning = {
  kind: "domain-dispersal",
  params: { domainId: "sys-domain", services: ["sys-a", "sys-b"] },
};
const orgWarning: Warning = {
  kind: "domain-dispersal",
  params: { domainId: "org-domain", services: ["org-a", "org-b"] },
};

function entityViewOf(
  svg: string,
  diagnostics: Diagnostic[] = [],
): NonNullable<PreviewContextValue["entityView"]> {
  return { svg, diagnostics, nodeMetadata: new Map(), nodeMetadataByPath: new Map() };
}

function makeProps(overrides: Partial<PreviewContextValue> = {}): PreviewContextValue {
  return {
    activeView: "system" as const,
    hasDeployDiagram: true,
    onActiveViewChange: vi.fn<() => void>(),
    systemView: {
      settledEntryPath: "/index.krs",
      svg: emptySvg,
      diagnostics: emptyDiagnostics,
      viewPath: [],
      breadcrumbItems: [{ id: "root", label: "Root" }],
      warnings: emptyWarnings,
      onBreadcrumbNavigate: noop,
      systems: [],
      groupBy: "none" as const,
      onGroupByChange: vi.fn<() => void>(),
      hasTeamAxis: true,
      hasBoundaryAxis: false,
    },
    deployView: {
      settledEntryPath: "/index.krs",
      svg: emptySvg,
      diagnostics: emptyDiagnostics,
      warnings: emptyWarnings,
      highlightedNodeId: null,
      onClearHighlight: noop,
      onContainerClick: vi.fn<() => void>(),
    },
    orgView: {
      settledEntryPath: "/index.krs",
      svg: emptySvg,
      diagnostics: emptyDiagnostics,
      viewPath: [] as string[],
      breadcrumbItems: [{ id: "__org__", label: "Org" }],
      warnings: emptyWarnings,
      onBreadcrumbNavigate: noop,
    },
    nodeMetadata: new Map(),
    nodeMetadataByPath: new Map(),
    onExportSvg: vi.fn<() => void>(),
    isAllLayersOpen: false,
    onAllLayersToggle: vi.fn<() => void>(),
    getDrillDownSvg: undefined,
    getOrgDrillDownSvg: undefined,
    getAllViewsSvg: undefined,
    allLayersSvg: undefined,
    orgAllLayersSvg: undefined,
    // The bundles are built on demand (#2758); this flag is what the export
    // controls enable on. Tests that exercise an export turn it on.
    exportBundlesAvailable: false,
    previewFocused: false,
    onPreviewFocusToggle: vi.fn<() => void>(),
    isOrgTreeViewOpen: false,
    isTeamDependenciesOpen: false,
    onTeamDependenciesToggle: noop,
    hasTeamDependencyView: false,
    onOrgTreeViewToggle: vi.fn<() => void>(),
    isEntityViewOpen: false,
    onEntityViewToggle: vi.fn<() => void>(),
    hasEntityView: false,
    orgTreeSvg: undefined,
    onTeamToggle: vi.fn<() => void>(),
    orgTreeExportSvg: undefined,
    currentFilePath: null,
    displayRoot: null,
    ...overrides,
  };
}

describe("PreviewColumn", () => {
  describe("tab switching", () => {
    // shadcn migration (#1368): Radix Tabs.Trigger needs userEvent to fire
    // the full pointerdown→pointerup→click sequence; bare fireEvent.click
    // is silently dropped by the Radix dismissable layer.

    it("calls onActiveViewChange when System tab is clicked", async () => {
      const user = userEvent.setup();
      const props = makeProps({ activeView: "org" });
      const { getByRole } = renderPreview(props);
      await user.click(getByRole("tab", { name: /System/ }));
      expect(props.onActiveViewChange).toHaveBeenCalledWith("system");
    });

    it("calls onActiveViewChange when Deploy tab is clicked", async () => {
      const user = userEvent.setup();
      const props = makeProps({ activeView: "system" });
      const { getByRole } = renderPreview(props);
      await user.click(getByRole("tab", { name: /Deploy/ }));
      expect(props.onActiveViewChange).toHaveBeenCalledWith("deploy");
    });

    it("calls onActiveViewChange when Org tab is clicked", async () => {
      const user = userEvent.setup();
      const props = makeProps({ activeView: "system" });
      const { getByRole } = renderPreview(props);
      await user.click(getByRole("tab", { name: /Org/ }));
      expect(props.onActiveViewChange).toHaveBeenCalledWith("org");
    });
  });

  describe("system view", () => {
    it("shows system BreadcrumbBar when activeView=system", () => {
      const props = makeProps({ activeView: "system" });
      const { getByText } = renderPreview(props);
      expect(getByText("Root")).toBeTruthy();
    });

    it("shows system warnings", async () => {
      const props = makeProps({
        activeView: "system",
        systemView: {
          ...makeProps().systemView,
          warnings: [sysWarning],
        },
        orgView: {
          ...makeProps().orgView,
          warnings: [orgWarning],
        },
      });
      const { container } = renderPreview(props);
      await userEvent.setup().click(container.querySelector(".diagnostics-panel__header")!);
      // sysWarning is a domain-dispersal warning with domainId "sys-domain";
      // formatWarning renders that id into the message.
      expect(container.textContent).toContain("sys-domain");
      expect(container.textContent).not.toContain("org-domain");
    });
  });

  describe("deploy view", () => {
    it("hides BreadcrumbBar when activeView=deploy", () => {
      const props = makeProps({ activeView: "deploy" });
      const { queryByText } = renderPreview(props);
      // System breadcrumb items should not be visible (distinct from tab labels)
      expect(queryByText("Root")).toBeNull();
    });

    it("shows deploy warnings when deploy is active", async () => {
      const depWarning: Warning = { kind: "missing-runtime", params: { nodeId: "dep-node" } };
      const props = makeProps({
        activeView: "deploy",
        systemView: {
          ...makeProps().systemView,
          warnings: [sysWarning],
        },
        deployView: {
          ...makeProps().deployView,
          warnings: [depWarning],
        },
      });
      const { container } = renderPreview(props);
      await userEvent.setup().click(container.querySelector(".diagnostics-panel__header")!);
      // depWarning is a missing-runtime warning with nodeId "dep-node".
      expect(container.textContent).toContain("dep-node");
      expect(container.textContent).not.toContain("sys-domain");
    });
  });

  describe("org view", () => {
    it("shows org BreadcrumbBar when activeView=org", () => {
      // Use a label distinct from DiagramTabBar tab text
      const props = makeProps({
        activeView: "org",
        orgView: {
          ...makeProps().orgView,
          breadcrumbItems: [{ id: "__org__", label: "OrgRoot" }],
        },
      });
      const { getByText } = renderPreview(props);
      expect(getByText("OrgRoot")).toBeTruthy();
    });

    it("shows org warnings when activeView=org", async () => {
      const props = makeProps({
        activeView: "org",
        systemView: {
          ...makeProps().systemView,
          warnings: [sysWarning],
        },
        orgView: {
          ...makeProps().orgView,
          warnings: [orgWarning],
        },
      });
      const { container } = renderPreview(props);
      await userEvent.setup().click(container.querySelector(".diagnostics-panel__header")!);
      // orgWarning is a domain-dispersal warning with domainId "org-domain".
      expect(container.textContent).toContain("org-domain");
      expect(container.textContent).not.toContain("sys-domain");
    });
  });

  describe("SVG rendering", () => {
    it("renders system svg when activeView=system", () => {
      const sysSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="sys"></svg>';
      const depSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="dep"></svg>';
      const props = makeProps({
        activeView: "system",
        systemView: { ...makeProps().systemView, svg: sysSvg },
        deployView: { ...makeProps().deployView, svg: depSvg },
      });
      const { container } = renderPreview(props);
      expect(container.querySelector('[data-testid="sys"]')).toBeTruthy();
      expect(container.querySelector('[data-testid="dep"]')).toBeNull();
    });

    it("renders deploy svg when activeView=deploy", () => {
      const sysSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="sys"></svg>';
      const depSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="dep"></svg>';
      const props = makeProps({
        activeView: "deploy",
        systemView: { ...makeProps().systemView, svg: sysSvg },
        deployView: { ...makeProps().deployView, svg: depSvg },
      });
      const { container } = renderPreview(props);
      expect(container.querySelector('[data-testid="dep"]')).toBeTruthy();
      expect(container.querySelector('[data-testid="sys"]')).toBeNull();
    });

    it("renders org svg when activeView=org", () => {
      const sysSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="sys"></svg>';
      const orgSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="org"></svg>';
      const props = makeProps({
        activeView: "org",
        systemView: { ...makeProps().systemView, svg: sysSvg },
        orgView: { ...makeProps().orgView, svg: orgSvg },
      });
      const { container } = renderPreview(props);
      expect(container.querySelector('[data-testid="org"]')).toBeTruthy();
      expect(container.querySelector('[data-testid="sys"]')).toBeNull();
    });

    // #3178 (CodeRabbit on #3276): switching projects keeps AppShell and this
    // pane mounted, and the other project can open on the same view and drill
    // path. The project root is part of the diagram key, so the new project
    // starts at the initial zoom; an edit within one project keeps it.
    it("resets zoom when the project changes but keeps it on an edit", () => {
      const tree = (displayRoot: string, svg: string) => (
        <LocaleProvider initialLocale="en">
          <PreviewProvider
            value={makeProps({
              activeView: "system",
              displayRoot,
              systemView: { ...makeProps().systemView, svg },
            })}
          >
            <PreviewColumn />
          </PreviewProvider>
        </LocaleProvider>
      );
      const svgA = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="a"></svg>';
      const svgB = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="b"></svg>';
      const zoomLayer = (container: HTMLElement) =>
        container.querySelector<HTMLElement>(".preview-zoom-layer");

      const { container, rerender } = rtlRender(tree("/projects/shop", svgA));
      fireEvent.wheel(container.querySelector(".preview-container")!, { deltaY: -100 });
      expect(zoomLayer(container)?.style.transform).toContain("scale(1.1)");

      rerender(tree("/projects/shop", svgB));
      expect(container.querySelector('[data-testid="b"]')).toBeTruthy();
      expect(zoomLayer(container)?.style.transform).toContain("scale(1.1)");

      rerender(tree("/projects/blog", svgA));
      expect(container.querySelector('[data-testid="a"]')).toBeTruthy();
      expect(zoomLayer(container)?.style.transform).toContain("scale(1)");
    });
  });

  describe("Entity view sub-mode (#1907)", () => {
    const entitySvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="entity"></svg>';

    it("hides the Entities toggle when the drilled node has no entity view", () => {
      const { queryByRole } = renderPreview(
        makeProps({ activeView: "system", hasEntityView: false }),
      );
      expect(queryByRole("button", { name: /toggle entity view/i })).toBeNull();
    });

    it("shows the Entities toggle when the drilled domain has an entity view", () => {
      const { getByRole } = renderPreview(
        makeProps({
          activeView: "system",
          hasEntityView: true,
          entityView: entityViewOf(entitySvg),
        }),
      );
      const btn = getByRole("button", { name: /toggle entity view/i });
      expect(btn.getAttribute("aria-pressed")).toBe("false");
    });

    it("does not show the Entities toggle outside the system view", () => {
      const { queryByRole } = renderPreview(
        makeProps({ activeView: "org", hasEntityView: true, entityView: entityViewOf(entitySvg) }),
      );
      expect(queryByRole("button", { name: /toggle entity view/i })).toBeNull();
    });

    it("calls onEntityViewToggle when the toggle is clicked", async () => {
      const user = userEvent.setup();
      const onEntityViewToggle = vi.fn<() => void>();
      const { getByRole } = renderPreview(
        makeProps({
          activeView: "system",
          hasEntityView: true,
          entityView: entityViewOf(entitySvg),
          onEntityViewToggle,
        }),
      );
      await user.click(getByRole("button", { name: /toggle entity view/i }));
      expect(onEntityViewToggle).toHaveBeenCalledTimes(1);
    });

    it("renders the entity SVG (not the system svg) when the sub-mode is on", () => {
      const sysSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="sys"></svg>';
      const props = makeProps({
        activeView: "system",
        isEntityViewOpen: true,
        hasEntityView: true,
        entityView: entityViewOf(entitySvg),
        systemView: { ...makeProps().systemView, svg: sysSvg },
      });
      const { container } = renderPreview(props);
      expect(container.querySelector('[data-testid="entity"]')).toBeTruthy();
      expect(container.querySelector('[data-testid="sys"]')).toBeNull();
    });

    it("falls back to the system svg when the sub-mode is on but there is no entity view", () => {
      const sysSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="sys"></svg>';
      const props = makeProps({
        activeView: "system",
        isEntityViewOpen: true,
        hasEntityView: false,
        entityView: undefined,
        systemView: { ...makeProps().systemView, svg: sysSvg },
      });
      const { container } = renderPreview(props);
      expect(container.querySelector('[data-testid="sys"]')).toBeTruthy();
      expect(container.querySelector('[data-testid="entity"]')).toBeNull();
    });

    // #4533: the flag of the toggle is about the level on the view path, and the
    // drawing may still be the level before it.
    it("keeps the entity view on screen while the next level compiles, whatever that has", () => {
      const sysSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="sys"></svg>';
      const waiting = (hasEntityView: boolean, entityView?: PreviewContextValue["entityView"]) => {
        cleanup();
        const { container } = renderPreview(
          makeProps({
            activeView: "system",
            isEntityViewOpen: true,
            hasEntityView,
            entityView,
            systemView: { ...makeProps().systemView, svg: sysSvg },
          }),
        );
        return [...container.querySelectorAll("[data-testid=entity], [data-testid=sys]")].map((e) =>
          e.getAttribute("data-testid"),
        );
      };
      // From a domain up to its service, and from a service down to a domain.
      expect(waiting(false, entityViewOf(entitySvg))).toEqual(["entity"]);
      expect(waiting(true, undefined)).toEqual(["sys"]);
    });

    // #3083: only the entity view of the level on the view path covers the cards asked for.
    it.each([
      { to: "a level without one", isOpen: true, has: false, ended: 0 },
      { to: "the usecase view of a level with one", isOpen: false, has: true, ended: 0 },
      { to: "another entity view", isOpen: true, has: true, ended: 1 },
    ])("on the way to $to, ends a details request $ended times", ({ isOpen, has, ended }) => {
      const done = vi.fn<() => void>();
      const openLevel = vi.fn<() => void>();
      const request = { nodeId: "A", nodePath: "S.A", level: ["S"], returnTo: null };
      const pane = (overrides: Partial<PreviewContextValue>, viewPath: string[]) => (
        <LocaleProvider initialLocale="en">
          <PreviewProvider
            value={makeProps({
              activeView: "system",
              entityView: entityViewOf(entitySvg),
              systemView: { ...makeProps().systemView, viewPath, svgViewPath: ["S", "D"] },
              ...overrides,
            })}
          >
            <PreviewColumn />
          </PreviewProvider>
        </LocaleProvider>
      );
      const on = { isEntityViewOpen: true, hasEntityView: true };
      const { container, rerender } = rtlRender(pane(on, ["S", "D"]));
      rerender(pane({ isEntityViewOpen: isOpen, hasEntityView: has }, ["S", "E"]));
      const detailsRequest = { ...request, openLevel, done };
      rerender(pane({ isEntityViewOpen: isOpen, hasEntityView: has, detailsRequest }, ["S", "E"]));
      expect(container.querySelector('[data-testid="entity"]')).toBeTruthy();
      expect(done).toHaveBeenCalledTimes(ended);
    });

    describe("with foreign domains that fold (#4541)", () => {
      const foldable = (isEntityViewOpen: boolean) =>
        makeProps({
          activeView: "system",
          isEntityViewOpen,
          hasEntityView: true,
          entityView: entityViewOf(entitySvg),
          entityFolds: {
            toggleGroup: vi.fn<() => void>(),
            folds: {
              areDrawn: true,
              axis: undefined,
              unfold: vi.fn<() => void>(),
              cardState: () => undefined,
            },
            anyCollapsible: true,
            allCollapsed: true,
            onCollapseAllToggle: vi.fn<() => void>(),
            foreignPathOf: () => undefined,
            isOnScreen: true,
            markSeen: () => {},
            getExportSvg: () => "<svg>every entity</svg>",
          },
          systemView: {
            ...makeProps().systemView,
            anyCollapsible: true,
            allCollapsed: false,
            onCollapseAllToggle: vi.fn<() => void>(),
          },
        });

      it("expands all of the drawing on screen, and not of the other one", async () => {
        const user = userEvent.setup();
        const entities = foldable(true);
        renderPreview(entities);
        await user.click(screen.getByRole("button", { name: "Expand all" }));
        expect(entities.entityFolds!.onCollapseAllToggle).toHaveBeenCalledOnce();
        expect(entities.systemView.onCollapseAllToggle).not.toHaveBeenCalled();
        cleanup();
        const usecases = foldable(false);
        renderPreview(usecases);
        await user.click(screen.getByRole("button", { name: "Collapse all" }));
        expect(usecases.systemView.onCollapseAllToggle).toHaveBeenCalledOnce();
        expect(usecases.entityFolds!.onCollapseAllToggle).not.toHaveBeenCalled();
      });

      it("offers no bulk toggle for what only the usecase view folds", () => {
        const props = foldable(true);
        props.entityFolds!.anyCollapsible = false;
        renderPreview(props);
        expect(screen.queryByRole("button", { name: /Collapse all|Expand all/ })).toBeNull();
      });

      it("exports the picture with every domain open", async () => {
        const props = foldable(true);
        renderPreview(props);
        await userEvent.setup().click(screen.getByRole("button", { name: "Export SVG" }));
        expect(props.onExportSvg).toHaveBeenCalledExactlyOnceWith(
          "<svg>every entity</svg>",
          expect.stringMatching(/-entity\.svg$/),
        );
      });
    });

    it("has nothing to export from an entity view that an error left empty", () => {
      const { getByRole } = renderPreview(
        makeProps({
          activeView: "system",
          isEntityViewOpen: true,
          hasEntityView: true,
          entityView: entityViewOf(""),
        }),
      );
      expect(getByRole("button", { name: "Export SVG" }).hasAttribute("disabled")).toBe(true);
    });

    // #2800: the entity pane used to inject its SVG into a bare
    // `overflow: auto` div, which is why it was the one diagram with no
    // fit-to-pane and no zoom (#2799). The structural fence is that the SVG
    // sits inside `.preview-container` — the element the zoom listener is
    // attached to and the one `max-width/max-height: 100%` is scoped to.
    it("renders the entity SVG inside the shared preview container, keeping the pane marker", () => {
      const props = makeProps({
        activeView: "system",
        isEntityViewOpen: true,
        hasEntityView: true,
        entityView: entityViewOf(entitySvg),
      });
      const { container } = renderPreview(props);
      const pane = container.querySelector(".preview-pane--entity");
      expect(pane).toBeTruthy();
      expect(pane?.classList.contains("preview-pane")).toBe(true);
      expect(pane?.querySelector('.preview-container [data-testid="entity"]')).toBeTruthy();
    });

    // CodeRabbit on #2801: both panes sit in the same child slot, so an
    // unkeyed pair shares one PreviewPane instance and the entity view's zoom
    // leaks into the usecase view. Wheel-zoom one mode, flip the toggle, and
    // the other mode must start at scale(1) — in both directions.
    it("does not carry zoom across the usecase / entity toggle", () => {
      const sysSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-testid="sys"></svg>';
      const base = {
        activeView: "system" as const,
        hasEntityView: true,
        entityView: entityViewOf(entitySvg),
        systemView: { ...makeProps().systemView, svg: sysSvg },
      };
      const tree = (isEntityViewOpen: boolean) => (
        <LocaleProvider initialLocale="en">
          <PreviewProvider value={makeProps({ ...base, isEntityViewOpen })}>
            <PreviewColumn />
          </PreviewProvider>
        </LocaleProvider>
      );
      const zoomLayer = (container: HTMLElement) =>
        container.querySelector<HTMLElement>(".preview-zoom-layer");

      const { container, rerender } = rtlRender(tree(true));
      fireEvent.wheel(container.querySelector(".preview-container")!, { deltaY: -100 });
      expect(zoomLayer(container)?.style.transform).toContain("scale(1.1)");

      rerender(tree(false));
      expect(container.querySelector('[data-testid="sys"]')).toBeTruthy();
      expect(zoomLayer(container)?.style.transform).toContain("scale(1)");

      fireEvent.wheel(container.querySelector(".preview-container")!, { deltaY: -100 });
      rerender(tree(true));
      expect(container.querySelector('[data-testid="entity"]')).toBeTruthy();
      expect(zoomLayer(container)?.style.transform).toContain("scale(1)");
    });

    it("lists the entity view's own diagnostics under the diagram", async () => {
      const props = makeProps({
        activeView: "system",
        isEntityViewOpen: true,
        hasEntityView: true,
        // The real #2179 report the entity view feeds its diagnostic sink.
        entityView: entityViewOf(entitySvg, [
          {
            severity: "info",
            code: "boundary-membership-not-drawn",
            params: { nodeId: "Order", boundaryId: "core_data" },
          },
        ]),
      });
      const { container } = renderPreview(props);
      await userEvent.setup().click(container.querySelector(".diagnostics-panel__header")!);
      const list = container.querySelector(".diagnostics-panel__list");
      expect(list?.textContent).toContain("core_data");
      expect(list?.textContent).toContain("Order");
    });
  });

  // #3179: the matrix view draws no list, so its open state must not live there.
  it("keeps the diagnostics list as the reader left it across the matrix view", async () => {
    const error: Diagnostic = {
      severity: "error",
      code: "file-not-found",
      params: { filePath: "./missing.krs" },
    };
    const base = makeProps();
    const tree = (
      activeView: PreviewContextValue["activeView"],
      settledEntryPath: string | null = "/index.krs",
    ) => (
      <LocaleProvider initialLocale="en">
        <PreviewProvider
          value={makeProps({
            activeView,
            systemView: { ...base.systemView, diagnostics: [error], settledEntryPath },
          })}
        >
          <PreviewColumn />
        </PreviewProvider>
      </LocaleProvider>
    );
    const { container, rerender } = rtlRender(tree("system"));
    const header = () => container.querySelector(".diagnostics-panel__header");
    expect(header()?.getAttribute("aria-expanded")).toBe("true");

    // A pending compile keeps the very list, and with it its height and scroll.
    const list = container.querySelector(".diagnostics-panel__list");
    rerender(tree("system", null));
    expect(container.querySelector(".diagnostics-panel__list")).toBe(list);
    await userEvent.setup().click(header()!);

    rerender(tree("matrix"));
    expect(header()).toBeNull();
    rerender(tree("system"));
    expect(header()?.getAttribute("aria-expanded")).toBe("false");
  });

  describe("Docs dropdown", () => {
    it("groups the Reference and documentation-site links under a Docs menu", async () => {
      const user = userEvent.setup();
      const { getByRole } = renderPreview(makeProps());
      await user.click(getByRole("button", { name: /Documentation links/ }));
      // Both items live in the portalled menu (queried from document scope).
      expect(screen.getByRole("menuitem", { name: /Reference/ })).toBeTruthy();
      const siteLink = screen.getByRole("menuitem", { name: /documentation site/i });
      expect(siteLink.getAttribute("href")).toBe("https://kompiro.github.io/karasu/");
      expect(siteLink.getAttribute("target")).toBe("_blank");
      // noopener/noreferrer guards the new tab against window.opener access.
      expect(siteLink.getAttribute("rel")).toBe("noopener noreferrer");
    });

    it("opens the in-app reference when the Reference item is selected", async () => {
      const user = userEvent.setup();
      const openSpy = vi
        .spyOn(window, "open")
        .mockReturnValue({ focus: vi.fn<() => void>() } as unknown as Window);
      const { getByRole } = renderPreview(makeProps({ activeView: "deploy" }));
      await user.click(getByRole("button", { name: /Documentation links/ }));
      await user.click(screen.getByRole("menuitem", { name: /Reference/ }));
      expect(openSpy).toHaveBeenCalledOnce();
      const url = openSpy.mock.calls[0][0] as string;
      expect(url).toContain("reference=1");
      expect(url).toContain("view=deploy");
      openSpy.mockRestore();
    });

    it("uses the Japanese trigger label and the /ja/ docs URL when locale=ja", async () => {
      const user = userEvent.setup();
      const { getByRole } = render(
        <PreviewProvider value={makeProps()}>
          <PreviewColumn />
        </PreviewProvider>,
        "ja",
      );
      await user.click(getByRole("button", { name: /ドキュメントリンク/ }));
      const siteLink = screen.getByRole("menuitem", { name: /ドキュメントサイト/ });
      // Starlight serves the Japanese docs under the /ja/ locale prefix.
      expect(siteLink.getAttribute("href")).toBe("https://kompiro.github.io/karasu/ja/");
    });
  });

  describe("Reference command", () => {
    const findOpenReference = (registry: ReturnType<typeof useCommandRegistry>) =>
      registry.getCommands().find((c) => c.id === "view.openReference");

    it("registers a palette-only 'Open Reference' command (no keybinding)", () => {
      const { getRegistry } = renderPreviewWithRegistry(makeProps());
      const command = findOpenReference(getRegistry());
      expect(command?.title).toBe("Open Reference");
      expect(command?.keybinding).toBeUndefined();
    });

    it("opens the reference in a new window seeded with the active view", () => {
      const openSpy = vi
        .spyOn(window, "open")
        .mockReturnValue({ focus: vi.fn<() => void>() } as unknown as Window);
      const { getRegistry } = renderPreviewWithRegistry(makeProps({ activeView: "deploy" }));
      act(() => findOpenReference(getRegistry())?.run());
      expect(openSpy).toHaveBeenCalledOnce();
      const url = openSpy.mock.calls[0][0] as string;
      expect(url).toContain("reference=1");
      expect(url).toContain("view=deploy");
      // Stable window name so re-opening reuses/focuses the same window.
      expect(openSpy.mock.calls[0][1]).toBe("karasu-reference");
      openSpy.mockRestore();
    });

    it("unregisters the command when PreviewColumn unmounts", () => {
      let registry!: ReturnType<typeof useCommandRegistry>;
      function RegistryProbe() {
        registry = useCommandRegistry();
        return null;
      }
      function Tree({ show }: { show: boolean }) {
        return (
          <CommandProvider>
            <RegistryProbe />
            {show && (
              <PreviewProvider value={makeProps()}>
                <PreviewColumn />
              </PreviewProvider>
            )}
          </CommandProvider>
        );
      }
      const { rerender } = render(<Tree show />);
      expect(findOpenReference(registry)).toBeTruthy();
      rerender(<Tree show={false} />);
      expect(findOpenReference(registry)).toBeUndefined();
    });
  });

  // #2376: icon mode moved out of the main flow and now lives in the Settings
  // tab's Display section. The preview offers no control for it on any view —
  // the tests that used to press it here are replaced by
  // `SettingsPane.test.tsx`, which owns the switch now.
  describe("Icon Mode is no longer a preview control (#2376)", () => {
    it("offers no icon-mode control on any active view", () => {
      for (const activeView of ["system", "deploy", "org"] as const) {
        const { queryByRole, unmount } = renderPreview(makeProps({ activeView }));
        expect(queryByRole("button", { name: /icon mode/i })).toBeNull();
        unmount();
      }
    });
  });

  describe("Group-by selector (#1858)", () => {
    it("shows the Group-by selector only on the system view", () => {
      const sys = renderPreview(makeProps({ activeView: "system" }));
      expect(sys.getByLabelText("Group by")).toBeTruthy();
      sys.unmount();
      // Never on deploy / org / matrix (matrix early-returns before the toolbar).
      for (const activeView of ["deploy", "org", "matrix"] as const) {
        const { queryByLabelText, unmount } = renderPreview(makeProps({ activeView }));
        expect(queryByLabelText("Group by")).toBeNull();
        unmount();
      }
    });

    it("hides the selector when grouping is not meaningful (no org / compare mode)", () => {
      // Visibility is derived from the axis table (#2119): no axis has data, so
      // the selector would be a no-op and is not rendered.
      const props = makeProps({ activeView: "system" });
      props.systemView.hasTeamAxis = false;
      props.systemView.hasBoundaryAxis = false;
      const { queryByLabelText } = renderPreview(props);
      expect(queryByLabelText("Group by")).toBeNull();
    });

    it("calls onGroupByChange with the picked axis", async () => {
      const user = userEvent.setup();
      const props = makeProps({ activeView: "system" });
      const { getByLabelText } = renderPreview(props);
      await user.selectOptions(getByLabelText("Group by"), "team");
      expect(props.systemView.onGroupByChange).toHaveBeenCalledWith("team");
    });

    it("shows the team option only when the team axis has data (#1822 P2b)", () => {
      const props = makeProps({ activeView: "system" });
      props.systemView.hasTeamAxis = false;
      props.systemView.hasBoundaryAxis = true;
      const { getByLabelText } = renderPreview(props);
      const select = getByLabelText("Group by") as HTMLSelectElement;
      const values = Array.from(select.options).map((o) => o.value);
      expect(values).toEqual(["none", "boundary"]);
    });

    it("shows both axis options when both have data (#1822 P2b)", () => {
      const props = makeProps({ activeView: "system" });
      props.systemView.hasTeamAxis = true;
      props.systemView.hasBoundaryAxis = true;
      const { getByLabelText } = renderPreview(props);
      const select = getByLabelText("Group by") as HTMLSelectElement;
      const values = Array.from(select.options).map((o) => o.value);
      expect(values).toEqual(["none", "team", "boundary"]);
    });

    // The compile-time guard is the `satisfies Record<Exclude<GroupByMode,
    // "none">, …>` on `GROUP_BY_AXES` — a new axis that skips the table fails to
    // typecheck. This is its runtime companion: it pins that the render loop
    // actually emits one option per declared axis, so the table can't be
    // complete while the selector quietly stops reading it (#2119,
    // TPL-20260510-03).
    it("offers exactly one option per declared axis, plus none (#2119)", () => {
      const props = makeProps({ activeView: "system" });
      // Open every data gate so the offered set is the declared set.
      props.systemView.hasTeamAxis = true;
      props.systemView.hasBoundaryAxis = true;
      props.systemView.hasDomainAxis = true;
      const { getByLabelText } = renderPreview(props);
      const select = getByLabelText("Group by") as HTMLSelectElement;
      const values = Array.from(select.options).map((o) => o.value);
      expect(values).toEqual(["none", ...Object.keys(GROUP_BY_AXES)]);
      // Every option carries a resolved label, not a raw key or an empty node.
      for (const option of Array.from(select.options)) {
        expect(option.textContent?.trim()).not.toBe("");
        expect(option.textContent).not.toContain("preview.groupBy.");
      }
    });

    it("calls onGroupByChange with the boundary axis when picked (#1822 P2b)", async () => {
      const user = userEvent.setup();
      const props = makeProps({ activeView: "system" });
      props.systemView.hasBoundaryAxis = true;
      const { getByLabelText } = renderPreview(props);
      await user.selectOptions(getByLabelText("Group by"), "boundary");
      expect(props.systemView.onGroupByChange).toHaveBeenCalledWith("boundary");
    });
  });

  describe("Collapse all / Expand all control (#1872)", () => {
    // The control is gated on `anyCollapsible` (a team frame OR an external/infra
    // band exists), NOT on `groupBy === "team"` or `groupByAvailable` — so it
    // shows for category-only un-grouped views too, and another Group-by axis
    // needs no change here. See docs/adr/2120-group-by-bulk-collapse.md.
    const withCollapsibles = (over: Partial<PreviewContextValue["systemView"]> = {}) =>
      makeProps({
        activeView: "system",
        systemView: {
          ...makeProps().systemView,
          groupBy: "team" as const,
          anyCollapsible: true,
          allCollapsed: false,
          onCollapseAllToggle: vi.fn<() => void>(),
          ...over,
        },
      });

    it("is hidden when nothing is collapsible", () => {
      const { queryByRole } = renderPreview(makeProps({ activeView: "system" }));
      expect(queryByRole("button", { name: /Collapse all|Expand all/ })).toBeNull();
    });

    it("shows even when un-grouped / grouping unavailable, as long as something is collapsible", () => {
      // Un-grouped view (Group by: None, no org) that still has external/infra
      // category bands: anyCollapsible is true, so the bulk control appears.
      const props = withCollapsibles({
        groupBy: "none",
        hasTeamAxis: false,
        hasBoundaryAxis: false,
      });
      const { getByRole } = renderPreview(props);
      expect(getByRole("button", { name: /Collapse all/ })).toBeTruthy();
    });

    it("shows Collapse all when not everything is collapsed", () => {
      const { getByRole } = renderPreview(withCollapsibles({ allCollapsed: false }));
      const btn = getByRole("button", { name: /Collapse all/ });
      expect(btn.textContent).toContain("⊖ Collapse all");
      expect(btn.getAttribute("aria-pressed")).toBe("false");
    });

    it("shows Expand all with pressed state when everything is collapsed", () => {
      const { getByRole } = renderPreview(withCollapsibles({ allCollapsed: true }));
      const btn = getByRole("button", { name: /Expand all/ });
      expect(btn.textContent).toContain("⊕ Expand all");
      expect(btn.getAttribute("aria-pressed")).toBe("true");
    });

    it("calls onCollapseAllToggle when clicked", () => {
      const props = withCollapsibles();
      const { getByRole } = renderPreview(props);
      fireEvent.click(getByRole("button", { name: /Collapse all/ }));
      expect(props.systemView.onCollapseAllToggle).toHaveBeenCalled();
    });
  });

  describe("hasDeployDiagram=false", () => {
    it("still renders Deploy tab as clickable", async () => {
      const user = userEvent.setup();
      const props = makeProps({ hasDeployDiagram: false });
      const { getByRole } = renderPreview(props);
      const deployTab = getByRole("tab", { name: /Deploy/ });
      expect(deployTab.getAttribute("aria-disabled")).not.toBe("true");
      await user.click(deployTab);
      expect(props.onActiveViewChange).toHaveBeenCalledWith("deploy");
    });
  });

  describe("Fit to screen (#3883)", () => {
    const fitButton = () =>
      screen.getByRole<HTMLButtonElement>("button", { name: "Fit the whole diagram in the pane" });
    const transform = (container: HTMLElement) =>
      container.querySelector<HTMLElement>(".preview-zoom-layer")!.style.transform;
    const zoom = (container: HTMLElement) => {
      fireEvent.wheel(container.querySelector(".preview-container")!, { deltaY: -100 });
      expect(transform(container)).toContain("scale(1.1)");
    };

    const SUB_MODES: [string, Partial<PreviewContextValue>][] = [
      [
        "the entity view",
        { isEntityViewOpen: true, hasEntityView: true, entityView: entityViewOf("<svg></svg>") },
      ],
      ["the org tree", { activeView: "org", isOrgTreeViewOpen: true, orgTreeSvg: "<svg></svg>" }],
      [
        "the team dependencies",
        {
          activeView: "org",
          isTeamDependenciesOpen: true,
          hasTeamDependencyView: true,
          teamDependencySvg: "<svg></svg>",
        },
      ],
    ];

    // Every pane answers, the sub-modes included (TPL-2800).
    it.each<[string, Partial<PreviewContextValue>]>([["the diagram", {}], ...SUB_MODES])(
      "the button and the command both bring back the whole of %s",
      async (_pane, overrides) => {
        const user = userEvent.setup();
        const { container, getRegistry } = renderPreviewWithRegistry(makeProps(overrides));
        zoom(container);
        await user.click(fitButton());
        expect(transform(container)).toContain("scale(1)");

        zoom(container);
        const command = getRegistry().resolveChord("shift+1");
        expect(command?.id).toBe("view.fitToScreen");
        act(() => command!.run());
        expect(transform(container)).toContain("scale(1)");
      },
    );

    it("withdraws a tour step's hold on the view", async () => {
      const { result } = renderHook(() => useRevealRequest());
      renderPreview(makeProps());
      act(() => requestReveal("Orders"));
      expect(result.current?.nodeId).toBe("Orders");
      await userEvent.setup().click(fitButton());
      expect(result.current).toBeNull();
    });

    it("is off while all layers are shown, and the command does nothing there", () => {
      const { result } = renderHook(() => useRevealRequest());
      const { getRegistry } = renderPreviewWithRegistry(
        makeProps({
          isAllLayersOpen: true,
          allLayersSvg: "<svg>full</svg>",
          exportBundlesAvailable: true,
        }),
      );
      expect(fitButton().disabled).toBe(true);
      act(() => requestReveal("Orders"));
      act(() => getRegistry().resolveChord("shift+1")!.run());
      expect(result.current?.nodeId).toBe("Orders");
      act(() => dismissReveal());
    });

    it.each(SUB_MODES)("works in %s opened over the all-layers view", async (_pane, overrides) => {
      const { container } = renderPreview(
        makeProps({
          isAllLayersOpen: true,
          allLayersSvg: "<svg>full</svg>",
          orgAllLayersSvg: "<svg>full</svg>",
          exportBundlesAvailable: true,
          ...overrides,
        }),
      );
      zoom(container);
      await userEvent.setup().click(fitButton());
      expect(transform(container)).toContain("scale(1)");
    });
  });

  describe("Show All Layers button", () => {
    it("shows Show All Layers button on system tab", () => {
      const props = makeProps({
        activeView: "system",
        allLayersSvg: "<svg>full</svg>",
        exportBundlesAvailable: true,
      });
      const { getByRole } = renderPreview(props);
      expect(getByRole("button", { name: /Toggle all layers/ })).toBeTruthy();
    });

    it("Show All Layers button is disabled when no export bundle can be built", () => {
      const props = makeProps({ activeView: "system", exportBundlesAvailable: false });
      const { getByRole } = renderPreview(props);
      expect(getByRole("button", { name: /Toggle all layers/ })).toHaveProperty("disabled", true);
    });

    it("Show All Layers button is disabled on deploy tab", () => {
      const props = makeProps({
        activeView: "deploy",
        allLayersSvg: "<svg>full</svg>",
        exportBundlesAvailable: true,
      });
      const { getByRole } = renderPreview(props);
      expect(getByRole("button", { name: /Toggle all layers/ })).toHaveProperty("disabled", true);
    });

    it("Show All Layers button is enabled on org tab when orgAllLayersSvg is set", () => {
      const props = makeProps({
        activeView: "org",
        orgAllLayersSvg: "<svg>org-full</svg>",
        exportBundlesAvailable: true,
      });
      const { getByRole } = renderPreview(props);
      expect(getByRole("button", { name: /Toggle all layers/ })).toHaveProperty("disabled", false);
    });

    it("renders iframe with orgAllLayersSvg when isAllLayersOpen=true on org tab", () => {
      const props = makeProps({
        activeView: "org",
        isAllLayersOpen: true,
        orgAllLayersSvg: "<svg>org-full</svg>",
        exportBundlesAvailable: true,
      });
      const { container } = renderPreview(props);
      const iframe = container.querySelector("iframe");
      expect(iframe).toBeTruthy();
      expect(iframe?.title).toBe("Full diagram view");
    });

    it("calls onAllLayersToggle when clicked", () => {
      const onAllLayersToggle = vi.fn<() => void>();
      const props = makeProps({
        activeView: "system",
        allLayersSvg: "<svg>full</svg>",
        exportBundlesAvailable: true,
        onAllLayersToggle,
      });
      const { getByRole } = renderPreview(props);
      fireEvent.click(getByRole("button", { name: /Toggle all layers/ }));
      expect(onAllLayersToggle).toHaveBeenCalled();
    });

    it("renders iframe when isAllLayersOpen=true and allLayersSvg is set", () => {
      const props = makeProps({
        activeView: "system",
        isAllLayersOpen: true,
        allLayersSvg: "<svg>full</svg>",
        exportBundlesAvailable: true,
      });
      const { container } = renderPreview(props);
      const iframe = container.querySelector("iframe");
      expect(iframe).toBeTruthy();
      expect(iframe?.title).toBe("Full diagram view");
    });

    it("does not render iframe when isAllLayersOpen=false", () => {
      const props = makeProps({
        activeView: "system",
        isAllLayersOpen: false,
        allLayersSvg: "<svg>full</svg>",
        exportBundlesAvailable: true,
      });
      const { container } = renderPreview(props);
      expect(container.querySelector("iframe")).toBeNull();
    });
  });

  describe("Focus mode button", () => {
    it("shows Focus button when not in focus mode", () => {
      const props = makeProps({ previewFocused: false });
      const { getByRole } = renderPreview(props);
      const btn = getByRole("button", { name: /Enter focus mode/ });
      expect(btn.textContent).toContain("↗ Focus");
    });

    it("shows Exit Focus button when in focus mode", () => {
      const props = makeProps({ previewFocused: true });
      const { getByRole } = renderPreview(props);
      const btn = getByRole("button", { name: /Exit focus mode/ });
      expect(btn.textContent).toContain("↙ Exit Focus");
    });

    it("calls onPreviewFocusToggle when clicked", () => {
      const onPreviewFocusToggle = vi.fn<() => void>();
      const props = makeProps({ onPreviewFocusToggle });
      const { getByRole } = renderPreview(props);
      fireEvent.click(getByRole("button", { name: /focus mode/ }));
      expect(onPreviewFocusToggle).toHaveBeenCalled();
    });

    it("is in the pressed state when previewFocused is true", () => {
      // shadcn Button migration (#1368): toggle state moved from an
      // `active` CSS class to the semantic `aria-pressed` attribute.
      const props = makeProps({ previewFocused: true });
      const { getByRole } = renderPreview(props);
      const btn = getByRole("button", { name: /Exit focus mode/ });
      expect(btn.getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("Export SVG split button", () => {
    it("renders Export SVG main button and toggle button", () => {
      const props = makeProps({ activeView: "system" });
      const { getByRole } = renderPreview(props);
      expect(getByRole("button", { name: /Export SVG/ })).toBeTruthy();
      expect(getByRole("button", { name: /Export options/ })).toBeTruthy();
    });

    it("Export SVG exports current svg when isAllLayersOpen=false", () => {
      const onExportSvg = vi.fn<() => void>();
      const props = makeProps({ activeView: "system", isAllLayersOpen: false, onExportSvg });
      const { getByRole } = renderPreview(props);
      fireEvent.click(getByRole("button", { name: /Export SVG/ }));
      expect(onExportSvg).toHaveBeenCalledWith(emptySvg, expect.any(String));
    });

    it("Export SVG exports allLayersSvg with -all-layers suffix when isAllLayersOpen=true", () => {
      const onExportSvg = vi.fn<() => void>();
      const allLayersSvg = "<svg>full</svg>";
      const props = makeProps({
        activeView: "system",
        isAllLayersOpen: true,
        allLayersSvg,
        exportBundlesAvailable: true,
        onExportSvg,
      });
      const { getByRole } = renderPreview(props);
      fireEvent.click(getByRole("button", { name: /Export SVG/ }));
      expect(onExportSvg).toHaveBeenCalledWith(allLayersSvg, expect.stringContaining("all-layers"));
    });

    // The export options menu is a shadcn DropdownMenu (#1549): open it with
    // userEvent (Radix needs the full pointer sequence) and query the items
    // from `screen` (Radix portals the content to document.body). Disabled
    // items are `role="menuitem"` with `aria-disabled`, not <button disabled>.
    const openMenu = () => userEvent.click(screen.getByRole("button", { name: /Export options/ }));
    const menuItem = (name: string) => screen.getByRole("menuitem", { name });

    it("clicking toggle button opens export options menu with drill-down item", async () => {
      renderPreview(makeProps({ activeView: "system" }));
      await openMenu();
      expect(menuItem("Export Drill-down SVG")).toBeTruthy();
    });

    it("Export Drill-down SVG calls onExportSvg with -drilldown suffix", async () => {
      const onExportSvg = vi.fn<() => void>();
      const drillDownSvg = "<svg>drilldown</svg>";
      renderPreview(
        makeProps({
          activeView: "system",
          getDrillDownSvg: () => drillDownSvg,
          exportBundlesAvailable: true,
          onExportSvg,
        }),
      );
      await openMenu();
      await userEvent.click(menuItem("Export Drill-down SVG"));
      expect(onExportSvg).toHaveBeenCalledWith(drillDownSvg, expect.stringContaining("drilldown"));
    });

    it("Export Drill-down SVG is disabled on deploy tab", async () => {
      renderPreview(
        makeProps({
          activeView: "deploy",
          getDrillDownSvg: () => "<svg>drilldown</svg>",
          exportBundlesAvailable: true,
        }),
      );
      await openMenu();
      expect(menuItem("Export Drill-down SVG").getAttribute("aria-disabled")).toBe("true");
    });

    it("Export Drill-down SVG calls onExportSvg with -drilldown suffix on org tab", async () => {
      const onExportSvg = vi.fn<() => void>();
      const orgDrillDownSvg = "<svg>org-drilldown</svg>";
      renderPreview(
        makeProps({
          activeView: "org",
          getOrgDrillDownSvg: () => orgDrillDownSvg,
          exportBundlesAvailable: true,
          onExportSvg,
        }),
      );
      await openMenu();
      await userEvent.click(menuItem("Export Drill-down SVG"));
      expect(onExportSvg).toHaveBeenCalledWith(
        orgDrillDownSvg,
        expect.stringContaining("drilldown"),
      );
    });

    it("Export All Diagrams SVG is disabled when no export bundle can be built", async () => {
      renderPreview(makeProps({ activeView: "system", exportBundlesAvailable: false }));
      await openMenu();
      expect(menuItem("Export All Diagrams SVG").getAttribute("aria-disabled")).toBe("true");
    });

    it("Export All Diagrams SVG calls onExportSvg with all-diagrams.svg filename", async () => {
      const onExportSvg = vi.fn<() => void>();
      const allViewsSvg = "<svg>all-views</svg>";
      renderPreview(
        makeProps({
          activeView: "system",
          getAllViewsSvg: () => allViewsSvg,
          exportBundlesAvailable: true,
          onExportSvg,
        }),
      );
      await openMenu();
      await userEvent.click(menuItem("Export All Diagrams SVG"));
      expect(onExportSvg).toHaveBeenCalledWith(allViewsSvg, "all-diagrams.svg");
    });

    it("Export draw.io menu item is disabled when no onExportDrawio is wired", async () => {
      renderPreview(makeProps({ activeView: "system", onExportDrawio: undefined }));
      await openMenu();
      expect(menuItem("Export draw.io (mxGraph XML)").getAttribute("aria-disabled")).toBe("true");
    });

    it("Export draw.io menu item calls onExportDrawio with a .drawio filename", async () => {
      const onExportDrawio = vi
        .fn<(filename: string) => Promise<void>>()
        .mockResolvedValue(undefined);
      renderPreview(makeProps({ activeView: "system", onExportDrawio }));
      await openMenu();
      await userEvent.click(menuItem("Export draw.io (mxGraph XML)"));
      expect(onExportDrawio).toHaveBeenCalledWith(expect.stringMatching(/\.drawio$/));
    });

    it("surfaces draw.io export failures in an inline error banner", async () => {
      const onExportDrawio = vi
        .fn<(filename: string) => Promise<void>>()
        .mockRejectedValue(new Error("disk full"));
      const { getByRole, findByRole, queryByRole } = renderPreview(
        makeProps({ activeView: "system", onExportDrawio }),
      );
      await openMenu();
      await userEvent.click(menuItem("Export draw.io (mxGraph XML)"));
      const banner = await findByRole("alert");
      expect(banner.textContent).toContain("disk full");
      // a11y contract (#1399 / TPL-1399): the dismiss control is a
      // shadcn <Button> with a visible text label (not an icon-only button)
      // and an exact, descriptive accessible name.
      const dismiss = getByRole("button", { name: "Dismiss export error" });
      expect(dismiss.textContent).toBe("✕ Dismiss");
      // Dismiss button wipes the banner immediately.
      fireEvent.click(dismiss);
      expect(queryByRole("alert")).toBeNull();
    });
  });

  // Open All Views moved into the export menu when the toolbar split in two
  // (#2317): it produces the same artifact as "Export All Diagrams", just
  // opened instead of downloaded. It is a `role="menuitem"` now, so disabled
  // state reads from `aria-disabled` rather than the `disabled` property.
  describe("Open All Views (export menu item)", () => {
    const openExportMenu = () =>
      userEvent.click(screen.getByRole("button", { name: /Export options/ }));
    const openAllViewsItem = () =>
      screen.getByRole("menuitem", { name: /Open all views in new window/ });

    it("shows Open All Views in the export menu", async () => {
      renderPreview(makeProps());
      await openExportMenu();
      expect(openAllViewsItem()).toBeTruthy();
    });

    it("is disabled when no export bundle can be built", async () => {
      renderPreview(makeProps({ exportBundlesAvailable: false }));
      await openExportMenu();
      expect(openAllViewsItem().getAttribute("aria-disabled")).toBe("true");
    });

    it("is enabled when an export bundle can be built", async () => {
      renderPreview(
        makeProps({ getAllViewsSvg: () => "<svg>all-views</svg>", exportBundlesAvailable: true }),
      );
      await openExportMenu();
      expect(openAllViewsItem().getAttribute("aria-disabled")).not.toBe("true");
    });

    it("calls window.open with a blob URL and noopener when clicked (#1529)", async () => {
      const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-url");
      renderPreview(
        makeProps({ getAllViewsSvg: () => "<svg>all-views</svg>", exportBundlesAvailable: true }),
      );
      await openExportMenu();
      await userEvent.click(openAllViewsItem());
      expect(URL.createObjectURL).toHaveBeenCalled();
      // noopener severs the opened tab's window.opener back-reference.
      expect(openSpy).toHaveBeenCalledWith("blob:mock-url", "_blank", "noopener");
      openSpy.mockRestore();
    });

    it("revokes the blob URL after the grace period so it is not pinned (#1529)", async () => {
      const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
      const createSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-url");
      const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
      try {
        renderPreview(
          makeProps({ getAllViewsSvg: () => "<svg>all-views</svg>", exportBundlesAvailable: true }),
        );
        // Open the menu on real timers — Radix's pointer sequence needs them —
        // then switch before the click that schedules the revoke, so the fake
        // clock owns that timer.
        await openExportMenu();
        vi.useFakeTimers();
        fireEvent.click(openAllViewsItem());
        // Not revoked synchronously — the new tab still needs the blob to load.
        expect(revokeSpy).not.toHaveBeenCalled();
        vi.advanceTimersByTime(10_000);
        expect(revokeSpy).toHaveBeenCalledWith("blob:mock-url");
      } finally {
        vi.useRealTimers();
        openSpy.mockRestore();
        createSpy.mockRestore();
        revokeSpy.mockRestore();
      }
    });

    it("does not call window.open when no export bundle can be built", async () => {
      const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
      renderPreview(makeProps({ exportBundlesAvailable: false }));
      await openExportMenu();
      // The item is disabled; activating it anyway must stay a no-op, so this
      // fires the event directly rather than going through the pointer path
      // Radix blocks.
      fireEvent.click(openAllViewsItem());
      expect(openSpy).not.toHaveBeenCalled();
      openSpy.mockRestore();
    });
  });

  describe("matrix tab", () => {
    it("exposes a CRUD tab in the diagram tab bar", () => {
      const props = makeProps();
      const { getByRole } = renderPreview(props);
      expect(getByRole("tab", { name: /CRUD/ })).toBeTruthy();
    });

    it("renders the CRUD matrix panel when activeView is matrix", () => {
      const props = makeProps({ activeView: "matrix" });
      const { container } = renderPreview(props);
      expect(container.querySelector(".crud-matrix-panel")).toBeTruthy();
      // Toolbar (Icon Mode etc.) is hidden in matrix mode
      expect(container.querySelector(".preview-toolbar")).toBeNull();
    });
  });
});

describe("PreviewColumn — the toolbar measurement it publishes", () => {
  // #2492: the panel that floats below the toolbar read `--preview-toolbar-h`
  // — a height — as though it were an offset from the top of `.preview-column`.
  // The diagram tab bar sits in between, so the panel started inside the
  // toolbar. What is published now is the offset itself, and this test pins
  // that meaning: with a tab bar above it, the value must exceed the toolbar's
  // own height.
  const TAB_BAR_H = 36;
  const TOOLBAR_H = 61;

  function renderWithMeasuredToolbar() {
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const height = this.classList.contains("preview-toolbar") ? TOOLBAR_H : 0;
        return {
          height,
          width: 0,
          top: 0,
          left: 0,
          right: 0,
          bottom: height,
          x: 0,
          y: 0,
        } as DOMRect;
      });
    const offsetTop = vi
      .spyOn(HTMLElement.prototype, "offsetTop", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.classList.contains("preview-toolbar") ? TAB_BAR_H : 0;
      });
    const { container } = renderPreview(makeProps());
    return {
      column: container.querySelector(".preview-column") as HTMLElement,
      restore: () => {
        rect.mockRestore();
        offsetTop.mockRestore();
      },
    };
  }

  it("publishes the toolbar's bottom edge, which clears the tab bar above it", () => {
    const { column, restore } = renderWithMeasuredToolbar();
    try {
      expect(column.style.getPropertyValue("--preview-toolbar-bottom")).toBe(
        `${TAB_BAR_H + TOOLBAR_H}px`,
      );
    } finally {
      restore();
    }
  });

  it("publishes no bare height, so no consumer can read one as an offset", () => {
    const { column, restore } = renderWithMeasuredToolbar();
    try {
      expect(column.style.getPropertyValue("--preview-toolbar-h")).toBe("");
    } finally {
      restore();
    }
  });
});

/** What `karasu serve` puts in the toolbar slot (#3162). */
const HOSTED_SHARE_SLOT: PreviewToolbarSlot = { shareOrigin: "https://karasu.kompiro.dev" };

describe("PreviewColumn — Share (karasu-nest inline URL)", () => {
  const SAMPLE = 'system Shop {\n  service Api { label "API" }\n}';
  // One test moves the page to a file path; put it back even when it fails.
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("disables Share when there is no source", () => {
    const props = makeProps({ hasKrsSource: false });
    const { getByRole } = renderPreview(props);
    expect((getByRole("button", { name: /Share/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("flattens the project, copies the URL, and opens the dialog (round-trips)", async () => {
    // userEvent.setup() installs its own navigator.clipboard stub; assert via
    // its readText() rather than a hand-rolled mock it would shadow.
    const user = userEvent.setup();
    const props = makeProps({
      hasKrsSource: true,
      getShareBundle: async () => ({ krs: SAMPLE }),
    });
    renderPreview(props);

    await user.click(screen.getByRole("button", { name: /Share/ }));

    // The URLs are generated asynchronously (flatten); wait for the private field.
    const priv = (await screen.findByLabelText("Private shareable URL")) as HTMLInputElement;
    const copied = priv.value;
    expect(copied).toContain("/#s=");

    // The unfurlable (server-visible) link is offered alongside it.
    const unfurl = screen.getByLabelText("Shareable URL with preview") as HTMLInputElement;
    expect(unfurl.value).toContain("/s?s=");

    // The private URL round-trips back to the original project.
    const hash = copied.slice(copied.indexOf("#"));
    expect(readSharedProjectFromHash(hash)).toEqual({ payload: { krs: SAMPLE } });

    // Eager copy of the private link happened on the same gesture chain.
    expect(await navigator.clipboard.readText()).toBe(copied);
  });

  // #3162: `karasu serve` passes the public app's origin through the toolbar
  // slot, so the links open for someone who is not running serve. The page's
  // own path (a file name under serve) must not follow them there.
  it("builds both links on the slot's share origin, at its root, and says so", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/shop");
    const props = makeProps({
      hasKrsSource: true,
      getShareBundle: async () => ({ krs: SAMPLE }),
    });
    render(
      <PreviewToolbarSlotContext.Provider value={HOSTED_SHARE_SLOT}>
        <PreviewProvider value={props}>
          <PreviewColumn />
        </PreviewProvider>
      </PreviewToolbarSlotContext.Provider>,
    );

    await user.click(screen.getByRole("button", { name: /Share/ }));

    const priv = (await screen.findByLabelText("Private shareable URL")) as HTMLInputElement;
    expect(priv.value.startsWith("https://karasu.kompiro.dev/#s=")).toBe(true);
    const unfurl = screen.getByLabelText("Shareable URL with preview") as HTMLInputElement;
    expect(unfurl.value.startsWith("https://karasu.kompiro.dev/s?s=")).toBe(true);
    expect(priv.value).not.toContain("/shop");
    expect(screen.getByText(/These links open on karasu\.kompiro\.dev/)).toBeTruthy();
  });

  it("builds the links on this page, with no destination line, when no host sets an origin", async () => {
    const user = userEvent.setup();
    const props = makeProps({
      hasKrsSource: true,
      getShareBundle: async () => ({ krs: SAMPLE }),
    });
    renderPreview(props);

    await user.click(screen.getByRole("button", { name: /Share/ }));

    const priv = (await screen.findByLabelText("Private shareable URL")) as HTMLInputElement;
    expect(priv.value.startsWith(`${window.location.origin}/#s=`)).toBe(true);
    expect(screen.queryByText(/These links open on/)).toBeNull();
  });
});

const EMPTY_SLOT: PreviewToolbarSlot = {};
const HOST_SLOT: PreviewToolbarSlot = {
  extras: <button type="button">Host extra</button>,
  hide: ["share"],
};
const WEBVIEW_SLOT: PreviewToolbarSlot = { hide: ["export", "allLayers", "docs"] };

describe("PreviewColumn — toolbar slot (#2997)", () => {
  const toolbarButtons = (container: HTMLElement) =>
    Array.from(
      container.querySelectorAll(".preview-toolbar > button, .preview-toolbar > * > button"),
    )
      .map((button) => button.getAttribute("aria-label") ?? button.textContent)
      .filter(Boolean);

  it("leaves the app's toolbar unchanged when no host fills the slot", () => {
    const props = makeProps({ hasKrsSource: true, getShareBundle: async () => ({ krs: "" }) });
    const withoutSlot = renderPreview(props);
    const appButtons = toolbarButtons(withoutSlot.container);
    cleanup();

    // An empty slot value is what the context defaults to; the toolbar must be
    // identical to rendering with no provider at all.
    const withEmptySlot = render(
      <PreviewToolbarSlotContext.Provider value={EMPTY_SLOT}>
        <PreviewProvider value={props}>
          <PreviewColumn />
        </PreviewProvider>
      </PreviewToolbarSlotContext.Provider>,
    );
    expect(toolbarButtons(withEmptySlot.container)).toEqual(appButtons);
    expect(screen.getByRole("button", { name: /Share/ })).toBeTruthy();
  });

  it("appends a host's extras after the toolbar's own controls and can drop Share", () => {
    const props = makeProps({ hasKrsSource: true, getShareBundle: async () => ({ krs: "" }) });
    const { container } = render(
      <PreviewToolbarSlotContext.Provider value={HOST_SLOT}>
        <PreviewProvider value={props}>
          <PreviewColumn />
        </PreviewProvider>
      </PreviewToolbarSlotContext.Provider>,
    );
    expect(screen.queryByRole("button", { name: /Share/ })).toBeNull();
    const buttons = toolbarButtons(container);
    expect(buttons.at(-1)).toBe("Host extra");
  });

  // #3311: the VS Code webview leaves out export, the all-layers view and Docs.
  // Each name removes its own control and nothing else.
  it("omits exactly the controls a host lists in hide", () => {
    const props = makeProps({ hasKrsSource: true, getShareBundle: async () => ({ krs: "" }) });
    const names = ["Export SVG", "Export options", "Toggle all layers", "Documentation links"];
    renderPreview(props);
    for (const name of names) expect(screen.getByRole("button", { name })).toBeTruthy();
    cleanup();

    render(
      <PreviewToolbarSlotContext.Provider value={WEBVIEW_SLOT}>
        <PreviewProvider value={props}>
          <PreviewColumn />
        </PreviewProvider>
      </PreviewToolbarSlotContext.Provider>,
    );
    for (const name of names) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.getByRole("button", { name: /Share/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enter focus mode" })).toBeTruthy();
  });
});

describe("PreviewColumn — org tab team-dependency mode (#2636)", () => {
  const TEAM_DEP_SVG = '<svg data-view="team-dependencies"><g data-team-node="ec"/></svg>';

  function orgProps(overrides: Partial<PreviewContextValue> = {}): PreviewContextValue {
    return makeProps({
      activeView: "org",
      orgTreeSvg: '<svg data-view="org-tree"></svg>',
      teamDependencySvg: TEAM_DEP_SVG,
      hasTeamDependencyView: true,
      ...overrides,
    });
  }

  it("offers the mode as a toolbar toggle beside Tree View", () => {
    renderPreview(orgProps());
    expect(screen.getByRole("button", { name: "Toggle derived team dependencies" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Toggle org tree view" })).toBeTruthy();
  });

  it("wires the toggle to its own handler, not Tree View's", () => {
    // The control sits directly below the Tree View button it was modelled on,
    // so a copy-paste leaving `onOrgTreeViewToggle` on the click would toggle
    // the wrong mode while every other assertion here stayed green.
    const onTeamDependenciesToggle = vi.fn<() => void>();
    const onOrgTreeViewToggle = vi.fn<() => void>();
    const user = userEvent.setup();
    renderPreview(orgProps({ onTeamDependenciesToggle, onOrgTreeViewToggle }));
    return user
      .click(screen.getByRole("button", { name: "Toggle derived team dependencies" }))
      .then(() => {
        expect(onTeamDependenciesToggle).toHaveBeenCalledTimes(1);
        expect(onOrgTreeViewToggle).not.toHaveBeenCalled();
      });
  });

  it("reports its pressed state to assistive tech", () => {
    renderPreview(orgProps({ isTeamDependenciesOpen: true }));
    expect(
      screen
        .getByRole("button", { name: "Toggle derived team dependencies" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("does not offer the mode when the model declares no organization", () => {
    // ADR-766's stance on empty views: a control that can only draw a blank
    // canvas reads as a broken feature rather than as an empty model.
    renderPreview(orgProps({ hasTeamDependencyView: false }));
    expect(screen.queryByRole("button", { name: "Toggle derived team dependencies" })).toBeNull();
  });

  it("draws the derived graph when the mode is on", () => {
    const { container } = renderPreview(orgProps({ isTeamDependenciesOpen: true }));
    expect(container.querySelector(".preview-pane--team-dependencies")).toBeTruthy();
    expect(container.querySelector('[data-team-node="ec"]')).toBeTruthy();
  });

  it("leaves the grid mode drawn when the toggle is off", () => {
    const { container } = renderPreview(orgProps());
    expect(container.querySelector(".preview-pane--team-dependencies")).toBeNull();
    expect(container.querySelector(".preview-pane--org-tree")).toBeNull();
  });

  it("keeps Tree View winning when both flags are somehow set", () => {
    // The two are mutually exclusive at their owner (AppShell); this pins the
    // consumer's behaviour so a future writer that breaks the invariant gets a
    // defined view rather than two panes.
    const { container } = renderPreview(
      orgProps({ isOrgTreeViewOpen: true, isTeamDependenciesOpen: true }),
    );
    expect(container.querySelector(".preview-pane--org-tree")).toBeTruthy();
    expect(container.querySelector(".preview-pane--team-dependencies")).toBeNull();
  });

  it("exports the derived graph while the mode is on", async () => {
    const onExportSvg = vi.fn<(svg: string, filename: string) => void>();
    const user = userEvent.setup();
    renderPreview(orgProps({ isTeamDependenciesOpen: true, onExportSvg }));
    await user.click(screen.getByRole("button", { name: "Export SVG" }));
    expect(onExportSvg).toHaveBeenCalledWith(
      TEAM_DEP_SVG,
      expect.stringContaining("-team-dependencies.svg"),
    );
  });
});

// #2799: the org tab's two sub-modes were the last diagram surfaces outside
// `PreviewPane` — bare `overflow: auto` divs, so neither could be fitted,
// zoomed or panned, and neither showed the view's diagnostics. The fences here
// are structural (the SVG is inside `.preview-container`, which is what the
// wheel listener binds to and what the fit rules are scoped to) rather than
// "the diagram is drawn", which stayed true throughout the defect (TPL-2800).
describe("PreviewColumn — org tab panes go through the shared preview pane (#2799)", () => {
  const ORG_TREE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" data-view="org-tree">' +
    '<g data-team-id="Backend" data-node-id="Backend"><rect width="10" height="10" /></g>' +
    "</svg>";
  const TEAM_DEP_SVG = '<svg xmlns="http://www.w3.org/2000/svg"><g data-team-node="ec" /></svg>';
  // The org view's own report, which every org sub-mode is drawn from.
  const ORG_DIAGNOSTICS: Diagnostic[] = [
    { severity: "error", code: "app-org-parse-error", params: {} },
  ];

  function orgProps(overrides: Partial<PreviewContextValue> = {}): PreviewContextValue {
    return makeProps({
      activeView: "org",
      orgTreeSvg: ORG_TREE_SVG,
      teamDependencySvg: TEAM_DEP_SVG,
      hasTeamDependencyView: true,
      ...overrides,
    });
  }

  it("renders the org tree SVG inside the shared preview container, keeping the pane marker", () => {
    const { container } = renderPreview(orgProps({ isOrgTreeViewOpen: true }));
    const pane = container.querySelector(".preview-pane--org-tree");
    expect(pane).toBeTruthy();
    expect(pane?.classList.contains("preview-pane")).toBe(true);
    expect(pane?.querySelector('.preview-container [data-view="org-tree"]')).toBeTruthy();
  });

  it("renders the team-dependency SVG inside the shared preview container", () => {
    const { container } = renderPreview(orgProps({ isTeamDependenciesOpen: true }));
    const pane = container.querySelector(".preview-pane--team-dependencies");
    expect(pane).toBeTruthy();
    expect(pane?.classList.contains("preview-pane")).toBe(true);
    expect(pane?.querySelector('.preview-container [data-team-node="ec"]')).toBeTruthy();
  });

  it("still toggles a team's members when its card is clicked (AT-0044)", () => {
    // The click moved from the pane div's own onClick to PreviewPane's
    // mouseup dispatch, so this is the regression fence for the re-parent.
    //
    // Markup and event sequence follow PreviewPane.test.tsx: mouse events on
    // SVG elements do not bubble to HTML parents in jsdom, so the card is a
    // `<div>` carrying the same attributes the renderer puts on the team `<g>`;
    // and mouseDown lands on the container (that is what arms the click) while
    // mouseUp lands on the card, re-queried because the mouseDown re-render
    // replaces the injected children.
    const onTeamToggle = vi.fn<(teamId: string) => void>();
    const { container } = renderPreview(
      orgProps({
        isOrgTreeViewOpen: true,
        onTeamToggle,
        orgTreeSvg:
          '<div data-view="org-tree">' +
          '<div data-team-id="Backend" data-node-id="Backend">Backend</div>' +
          "</div>",
      }),
    );
    const pane = container.querySelector(".preview-pane--org-tree .preview-container");
    expect(pane).toBeTruthy();
    fireEvent.mouseDown(pane as Element, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.mouseUp(container.querySelector('[data-team-id="Backend"]') as Element, {
      button: 0,
      clientX: 10,
      clientY: 10,
    });
    expect(onTeamToggle).toHaveBeenCalledWith("Backend");
  });

  it("does not carry zoom between Tree View and Dependencies", () => {
    // The two panes share one child slot and `useOrgDisplayMode` switches
    // "tree" -> "dependencies" in a single update, so without distinct keys
    // React keeps one PreviewPane and its transform. Every other test here
    // renders one mode at a time, or switches from the keyed grid pane, so
    // only a direct switch between the two sub-modes exposes a missing key.
    const tree = (mode: "tree" | "dependencies") => (
      <LocaleProvider initialLocale="en">
        <PreviewProvider
          value={orgProps({
            isOrgTreeViewOpen: mode === "tree",
            isTeamDependenciesOpen: mode === "dependencies",
          })}
        >
          <PreviewColumn />
        </PreviewProvider>
      </LocaleProvider>
    );
    const zoomLayer = (container: HTMLElement) =>
      container.querySelector<HTMLElement>(".preview-zoom-layer");

    const { container, rerender } = rtlRender(tree("tree"));
    fireEvent.wheel(container.querySelector(".preview-container")!, { deltaY: -100 });
    expect(zoomLayer(container)?.style.transform).toContain("scale(1.1)");

    rerender(tree("dependencies"));
    expect(container.querySelector(".preview-pane--team-dependencies")).toBeTruthy();
    expect(zoomLayer(container)?.style.transform).toContain("scale(1)");

    fireEvent.wheel(container.querySelector(".preview-container")!, { deltaY: -100 });
    rerender(tree("tree"));
    expect(container.querySelector(".preview-pane--org-tree")).toBeTruthy();
    expect(zoomLayer(container)?.style.transform).toContain("scale(1)");
  });

  it("lists the org view's diagnostics under each sub-mode", () => {
    const withOrgDiagnostics = (overrides: Partial<PreviewContextValue>) =>
      orgProps({
        orgView: { ...makeProps().orgView, diagnostics: ORG_DIAGNOSTICS },
        ...overrides,
      });

    const tree = renderPreview(withOrgDiagnostics({ isOrgTreeViewOpen: true }));
    expect(tree.container.querySelector(".diagnostics-panel__item")?.textContent).toBeTruthy();
    cleanup();

    const deps = renderPreview(withOrgDiagnostics({ isTeamDependenciesOpen: true }));
    expect(deps.container.querySelector(".diagnostics-panel__item")?.textContent).toBeTruthy();
  });

  // #2715: a list that gets diagnostics but not the document context reads
  // every position as a line of the open document.
  it("names the file on a sub-mode's position from an imported document", () => {
    const located: Diagnostic[] = [
      {
        severity: "error",
        code: "app-org-parse-error",
        params: {},
        loc: {
          start: { line: 12, column: 3, offset: 0 },
          end: { line: 12, column: 3, offset: 0 },
          file: "/projects/shop/org/teams.krs",
        },
      },
    ];
    const withLocated = (overrides: Partial<PreviewContextValue>) =>
      orgProps({
        orgView: { ...makeProps().orgView, diagnostics: located },
        currentFilePath: "/projects/shop/index.krs",
        displayRoot: "/projects/shop",
        ...overrides,
      });

    // The path is the project-relative one, which is also what tells the
    // context apart from a list handed nulls: that one would print the full
    // `/projects/shop/...` path instead.
    const tree = renderPreview(withLocated({ isOrgTreeViewOpen: true }));
    expect(tree.container.querySelector(".diagnostics-panel__item")?.textContent).toMatch(
      /^\u2715KRS113 org\/teams\.krs:12: /,
    );
    cleanup();

    const deps = renderPreview(withLocated({ isTeamDependenciesOpen: true }));
    expect(deps.container.querySelector(".diagnostics-panel__item")?.textContent).toMatch(
      /^\u2715KRS113 org\/teams\.krs:12: /,
    );
  });
});

// Fence for #2317: the toolbar mixed t()-driven and hardcoded-English labels,
// so the `ja` locale rendered a half-translated row. Rather than asserting each
// Japanese string (which would break on any wording change), assert the
// property that was actually violated: under `ja`, no toolbar control renders
// its English label. A future control added with a literal string fails here.
describe("PreviewColumn — toolbar carries no English hardcodes under locale=ja", () => {
  // Every visible label and aria-label the preview's controls can render, in
  // `en` — including the ones that live inside a dropdown, which the scan below
  // opens rather than trusting a closed menu to be empty of English.
  // Icon Mode is absent since #2376 moved it to the Settings pane; the same
  // guard for its new home lives in `SettingsPane.test.tsx`.
  const EN_TOOLBAR_STRINGS = [
    "Tree View",
    "Toggle org tree view",
    "Dependencies",
    "Toggle derived team dependencies",
    "Entities",
    "Toggle entity view",
    "Show All Layers",
    "Toggle all layers",
    "Open All Views",
    "Open all views in new window",
    "Focus",
    "Enter focus mode",
    "Exit Focus",
    "Exit focus mode",
    "Group by",
    "Collapse all",
    "Facets",
  ];

  /**
   * The controls live on two surfaces since #2317 — the toolbar strip and the
   * drill path's row — so the scan covers both. Anything that renders on
   * either one is in scope; a control that moves between them must not slip
   * out of this guard on the way.
   */
  function renderJaToolbar(overrides: Partial<PreviewContextValue> = {}) {
    const { container } = render(
      <PreviewProvider value={makeProps(overrides)}>
        <PreviewColumn />
      </PreviewProvider>,
      "ja",
    );
    const surfaces = Array.from(
      container.querySelectorAll(".preview-toolbar, .preview-view-controls"),
    );
    expect(surfaces.length).toBe(2);
    const read = () => ({
      textContent: surfaces.map((el) => el.textContent ?? "").join(" | "),
      ariaLabels: surfaces.flatMap((el) =>
        Array.from(el.querySelectorAll("[aria-label]")).map(
          (node) => node.getAttribute("aria-label") ?? "",
        ),
      ),
      querySelector: (selector: string) =>
        surfaces.map((el) => el.querySelector(selector)).find((found) => found !== null) ?? null,
    });
    return { surfaces, read };
  }

  /**
   * Text and aria-labels of every open menu, read from `document` — Radix
   * portals menu content outside the render container. Half the controls now
   * live behind a dropdown (Open All Views, the export variants, the Docs
   * links), so a scan that only reads the two strips would pass on an English
   * literal inside any of them.
   */
  function openMenusAndRead(): string {
    const parts: string[] = [];
    for (const trigger of Array.from(
      document.querySelectorAll<HTMLElement>('[aria-haspopup="menu"]'),
    )) {
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
      fireEvent.click(trigger);
      for (const menu of Array.from(document.querySelectorAll('[role="menu"]'))) {
        parts.push(menu.textContent ?? "");
        parts.push(
          ...Array.from(menu.querySelectorAll("[aria-label]")).map(
            (node) => node.getAttribute("aria-label") ?? "",
          ),
        );
      }
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    }
    return parts.join(" | ");
  }

  it("system view with every conditional control present renders no English", () => {
    const { read } = renderJaToolbar({
      hasEntityView: true,
      allLayersSvg: emptySvg,
      systemView: {
        ...makeProps().systemView,
        hasBoundaryAxis: true,
        anyCollapsible: true,
        allCollapsed: false,
        facets: [{ id: "pii", label: "個人情報" }],
        selectedFacets: [],
        onFacetToggle: vi.fn<() => void>(),
      },
    });

    const surfaces = read();
    // Guard the guard: assert the conditional controls actually rendered, so
    // this test cannot pass by simply not showing them.
    expect(surfaces.textContent).toContain("ファセット");
    expect(surfaces.textContent).toContain("すべて畳む");
    expect(surfaces.textContent).toContain("エンティティ");

    const menus = openMenusAndRead();
    // Guard the guard, again: the menus really were opened and read.
    expect(menus).toContain("ドリルダウン");

    const rendered = [surfaces.textContent, ...surfaces.ariaLabels, menus].join(" | ");

    for (const english of EN_TOOLBAR_STRINGS) {
      expect(rendered).not.toContain(english);
    }
  });

  it("org view Tree View toggle renders no English", () => {
    const surfaces = renderJaToolbar({ activeView: "org" }).read();
    expect(surfaces.textContent).toContain("ツリー表示");
    expect(surfaces.textContent).not.toContain("Tree View");
    expect(surfaces.querySelector('[aria-label="Toggle org tree view"]')).toBeNull();
  });
});

// What a reader outside the preview (the first-run tour) learns from it (#3599).
describe("app signals", () => {
  // Other tests here share and export too, and the store is module-wide.
  beforeEach(() => resetAppSignals());
  afterEach(() => resetAppSignals());

  it("records an SVG export from the toolbar button, and none from the menu's other exports", async () => {
    renderPreview(
      makeProps({
        activeView: "system",
        getDrillDownSvg: () => "<svg>drilldown</svg>",
        exportBundlesAvailable: true,
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: /Export options/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Export Drill-down SVG" }));
    expect(getAppSignals().lastEvent["svg-exported"]).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: /Export SVG/ }));
    expect(getAppSignals().lastEvent["svg-exported"]).toBe(1);
  });

  it("records a share only once its link exists, not when the dialog opens", async () => {
    const user = userEvent.setup();
    let resolve: (payload: { krs: string }) => void = () => {};
    const bundle = new Promise<{ krs: string }>((r) => {
      resolve = r;
    });
    renderPreview(makeProps({ hasKrsSource: true, getShareBundle: () => bundle }));
    await user.click(screen.getByRole("button", { name: /Share/ }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(getAppSignals().lastEvent["share-opened"]).toBeUndefined();

    await act(async () => resolve({ krs: "system S {}" }));
    await screen.findByLabelText("Private shareable URL");
    expect(getAppSignals().lastEvent["share-opened"]).toBe(1);
  });

  it("says the team dependencies are showing only while the org tab draws them", () => {
    const deps = {
      teamDependencySvg: '<svg data-view="team-dependencies"><g data-team-node="ec"/></svg>',
      hasTeamDependencyView: true,
      isTeamDependenciesOpen: true,
    };
    const { rerender, unmount } = renderPreview(makeProps({ activeView: "org", ...deps }));
    expect(getAppSignals().showing.has("team-dependencies")).toBe(true);
    rerender(
      <LocaleProvider initialLocale="en">
        <PreviewProvider value={makeProps({ activeView: "system", ...deps })}>
          <PreviewColumn />
        </PreviewProvider>
      </LocaleProvider>,
    );
    expect(getAppSignals().showing.has("team-dependencies")).toBe(false);
    unmount();
  });

  it("keeps the details of a node open when its system is renamed (#4383)", () => {
    const valueOf = (id: string) => {
      const result = compile(`system ${id} { service Api { description "Answers" } }`);
      if (result.diagramType !== "system") throw new Error("expected the system view");
      const { svg, systems, nodeMetadata, nodeMetadataByPath } = result;
      const base = makeProps({ nodeMetadata, nodeMetadataByPath });
      return { ...base, systemView: { ...base.systemView, svg, systems } };
    };
    const { container, rerender } = renderPreview(valueOf("Shop"));
    const pane = container.querySelector(".preview-container")!;
    fireEvent.mouseDown(pane, { button: 0, clientX: 10, clientY: 10 });
    const at = { button: 0, clientX: 10, clientY: 10 };
    fireEvent.mouseUp(container.querySelector('[data-node-path="Shop.Api"] rect')!, at);
    expect(container.querySelector(".node-detail-panel")?.textContent).toContain("Answers");
    rerender(
      <LocaleProvider initialLocale="en">
        <PreviewProvider value={valueOf("Store")}>
          <PreviewColumn />
        </PreviewProvider>
      </LocaleProvider>,
    );
    expect(container.querySelector('[data-node-path="Store.Api"]')).not.toBeNull();
    expect(container.querySelector(".node-detail-panel")?.textContent).toContain("Answers");
  });
});
