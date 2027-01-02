// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render as rtlRender, fireEvent, cleanup } from "@testing-library/react";
import type { ReactElement } from "react";
import { NodeDetailPanel } from "./NodeDetailPanel.js";
import { LocaleProvider } from "../i18n/index.js";
import type { NodeMetadata } from "@karasu-tools/core";
import { clearRegistry, registerBuiltinShapes, loadAndRegisterIcon } from "@karasu-tools/core";

function render(ui: ReactElement, initialLocale: "en" | "ja" = "en") {
  return rtlRender(<LocaleProvider initialLocale={initialLocale}>{ui}</LocaleProvider>);
}

// Minimal icon SVG with krs-pictogram for testing pictogram rendering
const MINIMAL_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100">
  <g class="krs-pictogram" transform="translate(6, 4)">
    <rect width="20" height="20" fill="{{color}}"/>
  </g>
  <text class="krs-label" x="30" y="19" text-anchor="start"/>
  <text class="krs-description" x="8" y="44" text-anchor="start"/>
</svg>`;

// Plain SVG without krs-pictogram group
const PLAIN_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <circle cx="12" cy="12" r="10" fill="red"/>
</svg>`;

afterEach(cleanup);

// Reset icon registry before each test so icon registration state is predictable
beforeEach(() => {
  clearRegistry();
  registerBuiltinShapes();
});

function baseMetadata(overrides: Partial<NodeMetadata> = {}): NodeMetadata {
  return {
    kind: "service",
    label: "My Service",
    description: "",
    links: [],
    tags: [],
    annotations: [],
    hasChildren: false,
    ...overrides,
  };
}

function baseProps(overrides: Partial<NodeMetadata> = {}) {
  return {
    nodeId: "test-node",
    metadata: baseMetadata(overrides),
    anchorX: 0,
    anchorY: 0,
    onClose: vi.fn<() => void>(),
  };
}

describe("NodeDetailPanel", () => {
  it("renders markdown description as HTML", () => {
    // Inline formatting triple from AT-0060 TC-1: bold / italic / inline code.
    const { container } = render(
      <NodeDetailPanel
        {...baseProps({ description: "**bold text** with *italic text* and `inline code`" })}
      />,
    );
    expect(container.querySelector("strong")).not.toBeNull();
    expect(container.querySelector("strong")?.textContent).toBe("bold text");
    expect(container.querySelector("em")?.textContent).toBe("italic text");
    expect(container.querySelector("code")?.textContent).toBe("inline code");
  });

  // Regression guards for marked v18 parser changes (trailing-blank trim on
  // block tokens, GFM table newline handling, heading/definition newline
  // handling, indented code block blank-line handling). See ADR #773.
  it("renders GFM tables without swallowing trailing newlines", () => {
    const md = "| a | b |\n|---|---|\n| 1 | 2 |\n\nafter";
    const { container } = render(<NodeDetailPanel {...baseProps({ description: md })} />);
    expect(container.querySelector("table")).not.toBeNull();
    expect(container.querySelector("td")?.textContent).toBe("1");
    expect(container.querySelector(".node-detail-description")?.textContent).toContain("after");
  });

  it("renders headings followed by blank lines", () => {
    const md = "# heading\n\n\nbody paragraph";
    const { container } = render(<NodeDetailPanel {...baseProps({ description: md })} />);
    expect(container.querySelector("h1")?.textContent).toBe("heading");
    expect(container.querySelector("p")?.textContent).toBe("body paragraph");
  });

  it("renders indented code blocks with embedded blank lines", () => {
    const md = "    line one\n\n    line three\n";
    const { container } = render(<NodeDetailPanel {...baseProps({ description: md })} />);
    const code = container.querySelector("pre code");
    expect(code).not.toBeNull();
    expect(code?.textContent).toContain("line one");
    expect(code?.textContent).toContain("line three");
  });

  it("sanitizes XSS in description — <script> tag is removed", () => {
    const { container } = render(
      <NodeDetailPanel {...baseProps({ description: "<script>alert(1)</script>safe text" })} />,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector(".node-detail-description")?.textContent).toContain("safe text");
  });

  it("click inside the panel does not propagate to parent", () => {
    const outerClick = vi.fn<() => void>();
    const { container } = render(
      <div onClick={outerClick}>
        <NodeDetailPanel {...baseProps()} />
      </div>,
    );
    fireEvent.click(container.querySelector(".node-detail-panel")!);
    expect(outerClick).not.toHaveBeenCalled();
  });

  // A named `region` landmark, the same contract as EdgeDetailPanel
  // (TPL-1399). Not `dialog`: an inline side panel that does not trap focus.
  // e2e finds the panel by this role (#3045).
  it("is a region landmark named after the node's label", () => {
    const { getByRole, queryByRole } = render(<NodeDetailPanel {...baseProps()} />);
    expect(getByRole("region", { name: "My Service" })).toBeTruthy();
    expect(queryByRole("dialog")).toBeNull();
  });

  it("clicking the Close button calls onClose", () => {
    const props = baseProps();
    const { getByRole } = render(<NodeDetailPanel {...props} />);
    fireEvent.click(getByRole("button", { name: "Close" }));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("renders a `store` deploy unit's type (and not a runtime line)", () => {
    const { container } = render(
      <NodeDetailPanel
        {...baseProps({
          kind: "store" as NodeMetadata["kind"],
          type: "Aurora PostgreSQL 15",
          realizes: ["OrderDB"],
        })}
      />,
    );
    expect(container.textContent).toContain("type: Aurora PostgreSQL 15");
    expect(container.textContent).toContain("realizes: OrderDB");
    expect(container.textContent).not.toContain("runtime:");
  });

  // Fences the spec-derived property-section visibility guard (Issue #2018
  // point 7): the guard is now `NODE_DETAIL_PROPERTY_FIELDS.reduce(...)`,
  // which must show the section when ANY single property field is populated
  // — here only `realizes`, the array-typed field the guard tests via
  // `?.length` rather than truthiness.
  it("shows the property section when only realizes is populated", () => {
    const { container } = render(<NodeDetailPanel {...baseProps({ realizes: ["OrderDB"] })} />);
    expect(container.querySelector(".node-detail-section")).not.toBeNull();
    expect(container.textContent).toContain("realizes: OrderDB");
  });

  // Complementary guard: no property field populated → no property section.
  // (`realizes` absent, not an empty array — the compiler never emits `[]`.)
  it("omits the property section when no property field is populated", () => {
    const { container } = render(<NodeDetailPanel {...baseProps()} />);
    // baseProps() sets no runtime/type/image/schedule/realizes, and the only
    // other section-producing fields (links/team/role/tags/…) are empty too.
    expect(container.querySelector(".node-detail-section")).toBeNull();
  });

  it("renders deploy navigation button when hasDeployContainer is true", () => {
    const onNavigateToDeploy = vi.fn<() => void>();
    const onClose = vi.fn<() => void>();
    const { getByText } = render(
      <NodeDetailPanel
        {...baseProps({ hasDeployContainer: true })}
        onClose={onClose}
        onNavigateToDeploy={onNavigateToDeploy}
      />,
    );
    const btn = getByText(/View in Deploy diagram/);
    fireEvent.click(btn);
    expect(onNavigateToDeploy).toHaveBeenCalledWith("test-node");
    expect(onClose).toHaveBeenCalled();
  });

  it("does not render deploy button when hasDeployContainer is false", () => {
    const { queryByText } = render(
      <NodeDetailPanel {...baseProps({ hasDeployContainer: false })} />,
    );
    expect(queryByText(/View in Deploy diagram/)).toBeNull();
  });

  it("renders org navigation button when team is set and onNavigateToOrg is provided", () => {
    const onNavigateToOrg = vi.fn<() => void>();
    const onClose = vi.fn<() => void>();
    const { getByText } = render(
      <NodeDetailPanel
        {...baseProps({ team: "ec-team" })}
        onClose={onClose}
        onNavigateToOrg={onNavigateToOrg}
      />,
    );
    const btn = getByText(/ec-team/);
    fireEvent.click(btn);
    expect(onNavigateToOrg).toHaveBeenCalledWith("ec-team", undefined);
    expect(onClose).toHaveBeenCalled();
  });

  it("shows the team label but navigates by the team id (#2157)", () => {
    const onNavigateToOrg = vi.fn<() => void>();
    const { getByText, queryByText } = render(
      <NodeDetailPanel
        {...baseProps({ team: "ec-team", teamLabel: "EC Team" })}
        onClose={vi.fn<() => void>()}
        onNavigateToOrg={onNavigateToOrg}
      />,
    );
    expect(queryByText(/ec-team/)).toBeNull();
    fireEvent.click(getByText(/EC Team/));
    expect(onNavigateToOrg).toHaveBeenCalledWith("ec-team", undefined);
  });

  it("link section title is '🔗 Links'", () => {
    const dummyLoc = {
      start: { line: 1, column: 1, offset: 0 },
      end: { line: 1, column: 30, offset: 29 },
    };
    const { getByText } = render(
      <NodeDetailPanel
        {...baseProps({ links: [{ url: "https://example.com", loc: dummyLoc }] })}
      />,
    );
    expect(getByText("🔗 Links")).not.toBeNull();
  });

  // Defense in depth for #1525: the parser drops unsafe links, but if one ever
  // reaches the panel (older compiled metadata, future bypass) it must not be
  // rendered as a clickable href — React does not block javascript: URLs.
  it("does not render a link whose URL has a disallowed scheme (#1525)", () => {
    const dummyLoc = {
      start: { line: 1, column: 1, offset: 0 },
      end: { line: 1, column: 30, offset: 29 },
    };
    const { container, queryByText, getByText } = render(
      <NodeDetailPanel
        {...baseProps({
          links: [
            { url: "https://example.com", label: "safe", loc: dummyLoc },
            { url: "javascript:alert(1)", label: "evil", loc: dummyLoc },
          ],
        })}
      />,
    );
    expect(getByText(/safe/)).not.toBeNull();
    expect(queryByText(/evil/)).toBeNull();
    const hrefs = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs.some((h) => h?.startsWith("javascript:"))).toBe(false);
  });

  it("renders 'Jump to editor' button when onJumpToEditor is provided", () => {
    const onJumpToEditor = vi.fn<() => void>();
    const { getByText } = render(
      <NodeDetailPanel {...baseProps()} onJumpToEditor={onJumpToEditor} />,
    );
    expect(getByText(/Jump to editor/)).not.toBeNull();
  });

  it("does not render 'Jump to editor' button when onJumpToEditor is not provided", () => {
    const { queryByText } = render(<NodeDetailPanel {...baseProps()} />);
    expect(queryByText(/Jump to editor/)).toBeNull();
  });

  it("clicking 'Jump to editor' calls onJumpToEditor", () => {
    const onJumpToEditor = vi.fn<() => void>();
    const { getByText } = render(
      <NodeDetailPanel {...baseProps()} onJumpToEditor={onJumpToEditor} />,
    );
    fireEvent.click(getByText(/Jump to editor/));
    expect(onJumpToEditor).toHaveBeenCalledOnce();
  });
});

describe("NodeDetailPanel — pictogram icon", () => {
  it("renders inline SVG pictogram when icon with krs-pictogram is registered", () => {
    // Register "service" icon — KIND_TO_ICON_NAME["service"] = "service"
    loadAndRegisterIcon("service", MINIMAL_ICON_SVG, true);

    const { container } = render(<NodeDetailPanel {...baseProps({ kind: "service" })} />);
    const iconEl = container.querySelector(".node-detail-icon");
    expect(iconEl?.querySelector("svg")).not.toBeNull();
  });

  it("rendered pictogram SVG has viewBox 0 0 20 20", () => {
    loadAndRegisterIcon("service", MINIMAL_ICON_SVG, true);

    const { container } = render(<NodeDetailPanel {...baseProps({ kind: "service" })} />);
    const svg = container.querySelector(".node-detail-icon svg");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 20 20");
  });

  it("rendered pictogram SVG has width and height of 18", () => {
    loadAndRegisterIcon("service", MINIMAL_ICON_SVG, true);

    const { container } = render(<NodeDetailPanel {...baseProps({ kind: "service" })} />);
    const svg = container.querySelector(".node-detail-icon svg");
    expect(svg?.getAttribute("width")).toBe("18");
    expect(svg?.getAttribute("height")).toBe("18");
  });

  it("pictogram contains the krs-pictogram path content (rect from MINIMAL_ICON_SVG)", () => {
    loadAndRegisterIcon("service", MINIMAL_ICON_SVG, true);

    const { container } = render(<NodeDetailPanel {...baseProps({ kind: "service" })} />);
    const iconEl = container.querySelector(".node-detail-icon");
    expect(iconEl?.querySelector("rect")).not.toBeNull();
  });

  it("falls back to '■' when icon has no krs-pictogram group", () => {
    // PLAIN_ICON_SVG has no <g class="krs-pictogram">, so pictogramBody is undefined
    loadAndRegisterIcon("service", PLAIN_ICON_SVG, true);

    const { container } = render(<NodeDetailPanel {...baseProps({ kind: "service" })} />);
    const iconEl = container.querySelector(".node-detail-icon");
    expect(iconEl?.querySelector("svg")).toBeNull();
    expect(iconEl?.textContent).toBe("■");
  });

  it("falls back to '■' when icon is not registered (no entry in registry)", () => {
    // No "service" icon registered → renderPictogram returns undefined
    const { container } = render(<NodeDetailPanel {...baseProps({ kind: "service" })} />);
    const iconEl = container.querySelector(".node-detail-icon");
    expect(iconEl?.querySelector("svg")).toBeNull();
    expect(iconEl?.textContent).toBe("■");
  });

  it("shows '🏗' emoji for 'system' kind (not in KIND_TO_ICON_NAME, uses KIND_FALLBACK_ICONS)", () => {
    // "system" has no entry in KIND_TO_ICON_NAME, so falls back to KIND_FALLBACK_ICONS["system"]
    const { container } = render(
      <NodeDetailPanel {...baseProps({ kind: "system" as NodeMetadata["kind"] })} />,
    );
    const iconEl = container.querySelector(".node-detail-icon");
    expect(iconEl?.querySelector("svg")).toBeNull();
    expect(iconEl?.textContent).toBe("🏗");
  });

  it("renders user-card icon for 'user' kind (KIND_TO_ICON_NAME mapping)", () => {
    // KIND_TO_ICON_NAME["user"] = "user-card" — ensures correct mapping is used
    loadAndRegisterIcon("user-card", MINIMAL_ICON_SVG, true);

    const { container } = render(<NodeDetailPanel {...baseProps({ kind: "user" })} />);
    const iconEl = container.querySelector(".node-detail-icon");
    expect(iconEl?.querySelector("svg")).not.toBeNull();
  });

  describe("annotation diff section (Issue #738)", () => {
    it("renders +/- rows when annotationDiff is provided", () => {
      const { container } = render(
        <NodeDetailPanel
          {...baseProps()}
          annotationDiff={{ added: ["deprecated"], removed: ["experimental"] }}
        />,
      );
      const items = container.querySelectorAll(".node-detail-annotation-diff-list li");
      expect(items).toHaveLength(2);
      expect(items[0].getAttribute("data-diff-state")).toBe("added");
      expect(items[0].textContent).toContain("@deprecated");
      expect(items[1].getAttribute("data-diff-state")).toBe("removed");
      expect(items[1].textContent).toContain("@experimental");
    });

    it("omits the annotation diff section when both lists are empty", () => {
      const { container } = render(
        <NodeDetailPanel {...baseProps()} annotationDiff={{ added: [], removed: [] }} />,
      );
      expect(container.querySelector(".node-detail-annotation-diff")).toBeNull();
    });

    it("does not render the annotation diff section outside diff mode", () => {
      const { container } = render(<NodeDetailPanel {...baseProps()} />);
      expect(container.querySelector(".node-detail-annotation-diff")).toBeNull();
    });
  });

  describe("storage resources section (Issue #914)", () => {
    it("lists every client.resource entry in declaration order", () => {
      const { container } = render(
        <NodeDetailPanel
          {...baseProps({
            kind: "client",
            resources: [
              {
                storageKind: "localStorage",
                name: "preferences",
                loc: {
                  start: { line: 1, column: 1, offset: 0 },
                  end: { line: 1, column: 1, offset: 0 },
                },
              },
              {
                storageKind: "indexedDB",
                name: "outbox",
                loc: {
                  start: { line: 2, column: 1, offset: 0 },
                  end: { line: 2, column: 1, offset: 0 },
                },
              },
              {
                storageKind: "keychain",
                name: "session-key",
                loc: {
                  start: { line: 3, column: 1, offset: 0 },
                  end: { line: 3, column: 1, offset: 0 },
                },
              },
            ],
          })}
        />,
      );
      const items = container.querySelectorAll(".node-detail-resource-item");
      expect(items).toHaveLength(3);
      expect(items[0].textContent).toContain("localStorage");
      expect(items[0].textContent).toContain("preferences");
      expect(items[1].textContent).toContain("indexedDB");
      expect(items[2].textContent).toContain("keychain");
    });

    it("omits the section when the client has no resources", () => {
      const { container } = render(
        <NodeDetailPanel {...baseProps({ kind: "client", resources: [] })} />,
      );
      expect(container.querySelector(".node-detail-resource-list")).toBeNull();
    });

    it("omits the section for non-client kinds even if resources is undefined", () => {
      const { container } = render(<NodeDetailPanel {...baseProps()} />);
      expect(container.querySelector(".node-detail-resource-list")).toBeNull();
    });
  });

  describe("client storage ids and references (#3794)", () => {
    const loc = {
      start: { line: 1, column: 1, offset: 0 },
      end: { line: 1, column: 1, offset: 0 },
    };

    it("shows a storage's id and the usecases that reference it", () => {
      const { container } = render(
        <NodeDetailPanel
          {...baseProps({
            kind: "client",
            resources: [
              {
                storageKind: "sessionStorage",
                id: "ApiKey",
                name: "karasu.ai.anthropic.apiKey",
                usecases: ["SaveApiKey", "ForgetApiKey"],
                loc,
              },
              { storageKind: "opfs", name: "/meta/projects.json", loc },
            ],
          })}
        />,
      );
      const items = container.querySelectorAll(".node-detail-resource-item");
      expect(items[0].querySelector(".node-detail-resource-id")?.textContent).toBe("ApiKey");
      expect(items[0].querySelector(".node-detail-resource-usecases")?.textContent).toBe(
        "used by SaveApiKey, ForgetApiKey",
      );
      expect(items[1].querySelector(".node-detail-resource-id")).toBeNull();
      expect(items[1].querySelector(".node-detail-resource-usecases")).toBeNull();
    });

    it("says which client storage a promoted resource names", () => {
      const { container } = render(
        <NodeDetailPanel
          {...baseProps({
            kind: "resource",
            clientStorage: {
              clientId: "WebApp",
              storageId: "ApiKey",
              storageKind: "sessionStorage",
              name: "karasu.ai.anthropic.apiKey",
            },
          })}
        />,
      );
      expect(container.querySelector(".node-detail-client-storage")?.textContent).toBe(
        'sessionStorage "karasu.ai.anthropic.apiKey" of client WebApp',
      );
    });

    it("words it in Japanese", () => {
      const { container } = render(
        <NodeDetailPanel
          {...baseProps({
            kind: "resource",
            clientStorage: {
              clientId: "WebApp",
              storageId: "ApiKey",
              storageKind: "sessionStorage",
              name: "k",
            },
          })}
        />,
        "ja",
      );
      expect(container.querySelector(".node-detail-client-storage")?.textContent).toBe(
        'client WebApp の sessionStorage "k"',
      );
    });
  });

  describe("capabilities section (#837)", () => {
    const loc = {
      start: { line: 1, column: 1, offset: 0 },
      end: { line: 1, column: 1, offset: 0 },
    };

    it("uses label as the primary title when present, falling back to name", () => {
      const { container } = render(
        <NodeDetailPanel
          {...baseProps({
            kind: "client",
            capabilities: [
              { name: "notification", loc },
              {
                name: "camera",
                label: "QR scanning",
                description: "Used to scan QR codes",
                loc,
              },
              { name: "geolocation", description: "Continuous tracking", loc },
            ],
          })}
        />,
      );
      const items = container.querySelectorAll(".node-detail-capability-item");
      expect(items).toHaveLength(3);
      // notification: no label → name shown as title
      expect(items[0].querySelector(".node-detail-capability-title")?.textContent).toBe(
        "notification",
      );
      // camera: label replaces name
      expect(items[1].querySelector(".node-detail-capability-title")?.textContent).toBe(
        "QR scanning",
      );
      expect(items[1].textContent).not.toContain("camera");
      expect(items[1].querySelector(".node-detail-capability-description")?.textContent).toBe(
        "Used to scan QR codes",
      );
      // geolocation: no label, description present
      expect(items[2].querySelector(".node-detail-capability-title")?.textContent).toBe(
        "geolocation",
      );
      expect(items[2].querySelector(".node-detail-capability-description")?.textContent).toBe(
        "Continuous tracking",
      );
    });

    it("omits the section when the client has no capabilities", () => {
      const { container } = render(
        <NodeDetailPanel {...baseProps({ kind: "client", capabilities: [] })} />,
      );
      expect(container.querySelector(".node-detail-capability-list")).toBeNull();
    });

    it("omits the section for non-client kinds", () => {
      const { container } = render(<NodeDetailPanel {...baseProps()} />);
      expect(container.querySelector(".node-detail-capability-list")).toBeNull();
    });

    // Regression guard for #1032: reopening the panel on the same nodeId
    // after the source has been edited (and metadata recomputed) must
    // surface the new capabilities. A future refactor of the metadata
    // pipeline that memoizes on `nodeId` alone — rather than on metadata
    // identity — would silently re-introduce the staleness.
    // Mirrors useSystemView.test.tsx (#891) at the panel layer.
    it("refreshes capabilities when reopened on same node after metadata update (#1032)", () => {
      const propsWith = (caps: { name: string; loc: typeof loc }[]) => ({
        ...baseProps({ kind: "client", capabilities: caps }),
        // Keep nodeId stable across renders to exercise the same-node path.
        nodeId: "client-1",
      });
      const { container, rerender } = render(
        <NodeDetailPanel {...propsWith([{ name: "notification", loc }])} />,
      );
      let items = container.querySelectorAll(".node-detail-capability-item");
      expect(items).toHaveLength(1);
      expect(items[0].querySelector(".node-detail-capability-title")?.textContent).toBe(
        "notification",
      );

      // Same nodeId, recomputed metadata with an additional capability.
      // `rerender` from RTL replaces the entire tree, so re-wrap with
      // LocaleProvider explicitly here.
      rerender(
        <LocaleProvider initialLocale="en">
          <NodeDetailPanel
            {...propsWith([
              { name: "notification", loc },
              { name: "camera", loc },
            ])}
          />
        </LocaleProvider>,
      );
      items = container.querySelectorAll(".node-detail-capability-item");
      expect(items).toHaveLength(2);
      expect(items[1].querySelector(".node-detail-capability-title")?.textContent).toBe("camera");
    });
  });

  // #1595 — surface interpreted migration-intent params (until / from).
  describe("migration intent", () => {
    it("shows a machine-usable until value with its kind", () => {
      const { container } = render(
        <NodeDetailPanel
          {...baseProps({
            migrationIntent: {
              until: {
                kind: "machine",
                precision: "quarter",
                sortKey: "2026-07-01",
                raw: "2026-Q3",
              },
              untilAnnotation: "deprecated",
            },
          })}
        />,
      );
      const until = container.querySelector(".node-detail-migration-until");
      expect(until).not.toBeNull();
      expect(until?.getAttribute("data-until-kind")).toBe("machine");
      expect(until?.querySelector("code")?.textContent).toBe("2026-Q3");
    });

    it("shows an opaque until value verbatim and marks it opaque", () => {
      const { container } = render(
        <NodeDetailPanel
          {...baseProps({
            migrationIntent: {
              until: { kind: "opaque", raw: "sometime next year" },
              untilAnnotation: "deprecated",
            },
          })}
        />,
      );
      const until = container.querySelector(".node-detail-migration-until");
      expect(until?.getAttribute("data-until-kind")).toBe("opaque");
      expect(until?.querySelector("code")?.textContent).toBe("sometime next year");
    });

    it("shows the migration source (from)", () => {
      const { container } = render(
        <NodeDetailPanel {...baseProps({ migrationIntent: { from: "LegacyMonolith" } })} />,
      );
      const from = container.querySelector(".node-detail-migration-from");
      expect(from?.querySelector("code")?.textContent).toBe("LegacyMonolith");
    });

    it("renders no migration section when the node carries no intent", () => {
      const { container } = render(<NodeDetailPanel {...baseProps()} />);
      expect(container.querySelector(".node-detail-migration")).toBeNull();
    });
  });
});

describe("NodeDetailPanel: the table of an entity (#4532)", () => {
  const loc = { start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 1, offset: 0 } };
  const sectionOf = (mappedTable: NodeMetadata["mappedTable"], locale: "en" | "ja" = "en") => {
    const { container } = render(
      <NodeDetailPanel {...baseProps({ kind: "entity", mappedTable })} />,
      locale,
    );
    return container.querySelector(".node-detail-mapped-table");
  };

  it("names the table and lists its documents and URLs", () => {
    const section = sectionOf({
      ref: "OrderDB.orders",
      status: "found",
      kind: "table",
      label: "Orders",
      links: [
        { url: "./t.md", label: "Definition", document: { path: "/t.md", status: "found" }, loc },
        { url: "https://example.com/t", loc },
      ],
    });
    expect(section?.querySelector(".node-detail-section-title")?.textContent).toBe("🗄 Table");
    expect(section?.querySelector(".node-detail-prop")?.textContent).toBe("OrderDB.orders Orders");
    expect(section?.querySelector("button")?.textContent).toBe("📖 Definition");
    expect(section?.querySelector("a")?.getAttribute("href")).toBe("https://example.com/t");
  });

  it("is not there without a `table`", () => {
    expect(sectionOf(undefined)).toBeNull();
  });

  it.each([
    ["found", "Db.t"],
    ["missing", "Db.t (not found in the model)"],
    ["external", "Db.t"],
  ] as const)("a reference that is %s reads %j", (status, text) => {
    const section = sectionOf({ ref: "Db.t", status, links: [] });
    expect(section?.querySelector(".node-detail-prop")?.textContent).toBe(text);
    expect(section?.querySelector("ul")).toBeNull();
  });

  it.each([
    ["queue-item", "🗄 Queue item", "🗄 対応するキューの項目"],
    ["bucket", "🗄 Bucket", "🗄 対応するバケット"],
  ] as const)("is headed by the kind: %s", (kind, en, ja) => {
    const table = { ref: "Files.in", status: "found", kind, links: [] } as const;
    const title = ".node-detail-section-title";
    expect(sectionOf(table)?.querySelector(title)?.textContent).toBe(en);
    cleanup();
    expect(sectionOf(table, "ja")?.querySelector(title)?.textContent).toBe(ja);
  });
});
