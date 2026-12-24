// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render as rtlRender, screen, cleanup, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { getBuiltinStyleSheet, getReference, renderPictogram } from "@karasu-tools/core";
import { ReferenceContent } from "./ReferenceContent.js";
import { ReferenceWindow } from "./ReferenceWindow.js";
import { LocaleProvider } from "../i18n/index.js";
import { ThemeProvider, type ThemePreference } from "../theme/index.js";

afterEach(cleanup);

function render(
  ui: ReactElement,
  initialLocale: "en" | "ja" = "en",
  initialTheme: ThemePreference = "dark",
) {
  return rtlRender(
    <LocaleProvider initialLocale={initialLocale}>
      <ThemeProvider initialTheme={initialTheme}>{ui}</ThemeProvider>
    </LocaleProvider>,
  );
}

/** jsdom serializes an inline hex background as `rgb(r, g, b)`. */
function hexToRgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

// The reference content renders inline now (it lives in a dedicated window, not
// a portalled Dialog). Tabs are shadcn (Radix) — activate via userEvent.
function bodyText(): string {
  return document.querySelector(".reference-tab-body")?.textContent ?? "";
}

async function clickTab(name: string) {
  await userEvent.click(screen.getByRole("tab", { name }));
}

describe("ReferenceContent", () => {
  it("shows the Syntax tab with system node kinds by default", () => {
    render(<ReferenceContent />);
    const body = bodyText();
    expect(body).toContain("Node Kinds");
    expect(body).toContain("service");
  });

  it("clicking a tab shows that tab's content", async () => {
    render(<ReferenceContent />);
    await clickTab("Styles");
    expect(bodyText()).toContain("Style Properties");
    expect(bodyText()).not.toContain("Node Kinds");
  });

  it("Syntax tab documents resource operations (CRUD) and the optional edge id", () => {
    render(<ReferenceContent />);
    const body = bodyText();
    expect(body).toContain("Resource Operations");
    expect(body).toContain("operations create, read");
    expect(body).toContain("enqueue:create");
    expect(body).toContain("#criticalWrite");
  });

  it("Syntax tab reaches boundary and facet, and says how membership is written (#2316)", () => {
    render(<ReferenceContent />);
    const body = bodyText();
    expect(body).toContain("Grouping & Membership");
    expect(body).toContain("boundary");
    expect(body).toContain("facet");
    // The point of the table: `facets` is listed on every node kind, so the
    // panel has to be able to say what it points at.
    expect(body).toContain("facets");
    expect(body).toContain("contains");
  });

  it("marks the experimental Syntax sections with a badge, and only those", () => {
    const { container } = render(<ReferenceContent />);
    const badges = container.querySelectorAll(".reference-experimental-badge");
    // One badge per flagged section of the data the panel renders. Since
    // language v2.0 no shipped notation is experimental (#2677, #2678), so the
    // count is zero today; the badge comes back as soon as a section is flagged.
    const flagged = getReference("en").syntaxByView.system.filter((s) => s.experimental);
    expect(badges.length).toBe(flagged.length);
    for (const badge of badges) {
      expect(badge.textContent).toBe("experimental");
      // The badge belongs to a heading, so a reader cannot see the notation
      // without also seeing the caveat.
      expect(badge.parentElement?.tagName).toBe("H3");
    }
    // Node Kinds is v1.0-stable — it must not pick up the badge.
    const headings = Array.from(container.querySelectorAll("h3"));
    const nodeKinds = headings.find((h) => h.textContent?.startsWith("Node Kinds"));
    expect(nodeKinds?.querySelector(".reference-experimental-badge")).toBeNull();
  });

  it("Syntax tab documents the import forms (#2316)", () => {
    render(<ReferenceContent />);
    const body = bodyText();
    expect(body).toContain("Multi-file (import)");
    expect(body).toContain('@import "theme.krs.style"');
    expect(body).toContain('import { Foo, Bar.Baz } from "p.krs"');
  });

  it("Syntax tab shows deploy unit kinds when activeView=deploy", () => {
    render(<ReferenceContent activeView="deploy" />);
    const body = bodyText();
    expect(body).toContain("oci");
    expect(body).toContain("jar");
    expect(body).toContain("lambda");
  });

  it("Syntax tab shows org kinds when activeView=org", () => {
    render(<ReferenceContent activeView="org" />);
    const body = bodyText();
    expect(body).toContain("organization");
    expect(body).toContain("team");
    expect(body).toContain("member");
  });

  it("Tags tab shows tags list for system view", async () => {
    render(<ReferenceContent />);
    await clickTab("Tags & Annotations");
    const body = bodyText();
    expect(body).toContain("external");
    expect(body).toContain("deprecated");
  });

  // #2482: the swatch is the documentation surface for the vocabulary, so it
  // has to show the color the diagram will actually draw under the active
  // theme — it painted the dark palette in both before.
  it.each([
    ["dark", "#EF4444"],
    ["light", "#DC2626"],
  ] as const)("Tags tab paints the %s badge swatch with that theme's color", async (theme, hex) => {
    const { container } = render(<ReferenceContent />, "en", theme);
    await clickTab("Tags & Annotations");
    const swatch = container.querySelector<HTMLElement>(".reference-badge-preview");
    expect(swatch?.textContent).toContain("Deprecated");
    expect(swatch?.style.backgroundColor).toBe(hexToRgb(hex));
  });

  it("Tags tab swatches agree with the builtin sheet's badge-color per theme", async () => {
    for (const theme of ["dark", "light"] as const) {
      const sheet = getBuiltinStyleSheet(theme);
      const { container } = render(<ReferenceContent />, "en", theme);
      await clickTab("Tags & Annotations");
      const swatches = container.querySelectorAll<HTMLElement>(".reference-badge-preview");
      const annotations = getReference("en").annotations;
      expect(swatches.length).toBe(annotations.length);
      annotations.forEach((a, i) => {
        const rule = sheet.rules.find((r) => r.selector.annotations.includes(a.name));
        expect(swatches[i].style.backgroundColor, `@${a.name} (${theme})`).toBe(
          hexToRgb(rule?.properties["badge-color"] as string),
        );
      });
      cleanup();
    }
  });

  it("Tags tab shows unsupported message for non-system views", async () => {
    render(<ReferenceContent activeView="deploy" />);
    await clickTab("Tags & Annotations");
    expect(document.querySelector(".reference-unsupported")).toBeTruthy();
  });

  it.each([
    ["en", "Built-in icons"],
    ["ja", "組み込みアイコン"],
  ] as const)("Styles tab lists every built-in icon name (%s, #2858)", async (locale, heading) => {
    render(<ReferenceContent />, locale);
    await clickTab("Styles");
    const table = screen.getByRole("heading", { name: heading }).nextElementSibling!;
    const rows = [...table.querySelectorAll("tbody tr")].map((tr) =>
      [...tr.querySelectorAll("td code")].map((code) => code.textContent),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows).toEqual(getReference(locale).builtinIcons.map((i) => [i.name, i.example]));
  });

  it("Styles tab draws each built-in icon beside its name, with every placeholder filled", async () => {
    render(<ReferenceContent />);
    await clickTab("Styles");
    const table = screen.getByRole("heading", { name: "Built-in icons" }).nextElementSibling!;
    const drawings = [...table.querySelectorAll("tbody tr")].map((tr) => ({
      name: tr.querySelector("code")!.textContent!,
      svg: tr.querySelector("td:first-child svg")?.outerHTML ?? "",
    }));
    expect(drawings.length).toBeGreaterThan(0);
    expect(drawings.filter((d) => !d.svg.includes("currentColor") || d.svg.includes("{{"))).toEqual(
      [],
    );
    // The drawing is the one core has under the row's own name.
    const parsed = (html: string) =>
      new DOMParser().parseFromString(html, "text/html").body.innerHTML.trim();
    expect(drawings.map((d) => d.svg)).toEqual(
      drawings.map((d) => parsed(renderPictogram(d.name, "currentColor", 20, "var(--bg-raised)")!)),
    );
  });

  it("Styles tab lists the edge / layout style properties from the spec", async () => {
    render(<ReferenceContent />);
    await clickTab("Styles");
    const body = bodyText();
    for (const prop of ["direction", "label-position", "label-offset", "column"]) {
      expect(body).toContain(prop);
    }
  });

  it("Styles tab includes the edge#<id> selector (specificity 101) and a direction example", async () => {
    render(<ReferenceContent />);
    await clickTab("Styles");
    const edgeIdRow = Array.from(document.querySelectorAll(".reference-table tr")).find(
      (tr) => tr.querySelector("td")?.textContent === "Edge ID",
    );
    expect(edgeIdRow?.textContent).toContain("edge#criticalWrite");
    expect(edgeIdRow?.textContent).toContain("101");
    expect(bodyText()).toContain("direction: down");
  });

  it("Styles tab shows deploy selector examples when activeView=deploy", async () => {
    render(<ReferenceContent activeView="deploy" />);
    await clickTab("Styles");
    expect(bodyText()).toContain("deploy diagram selectors");
  });

  it("Styles tab shows org selector examples when activeView=org", async () => {
    render(<ReferenceContent activeView="org" />);
    await clickTab("Styles");
    expect(bodyText()).toContain("org diagram selectors");
  });

  it("Samples tab shows the all-views Getting Started sample for the system view", async () => {
    render(<ReferenceContent />);
    await clickTab("Samples");
    const body = bodyText();
    expect(body).toContain("system");
    expect(body).toContain("deploy");
    expect(body).toContain("organization");
  });

  it("Samples tab follows the active view (deploy → deploy-only, org → org-only)", async () => {
    const deploy = render(<ReferenceContent activeView="deploy" />);
    await clickTab("Samples");
    let body = bodyText();
    expect(body).toContain("deploy-only/index.krs");
    expect(body).toContain("order-handler");
    expect(body).not.toContain("organization Acme");
    deploy.unmount();

    render(<ReferenceContent activeView="org" />);
    await clickTab("Samples");
    body = bodyText();
    expect(body).toContain("org-only/index.krs");
    expect(body).toContain("organization Acme");
    expect(body).not.toContain("deploy Production");
  });

  it("Copy button shows 'Copied!' after click and reverts after 2 seconds", async () => {
    const writeText = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      writable: true,
      configurable: true,
    });

    render(<ReferenceContent />);
    await userEvent.click(screen.getByRole("tab", { name: "Built-in Theme" }));

    const copyBtn = document.querySelector(".reference-copy-btn")!;
    expect(copyBtn.textContent).toBe("Copy");

    vi.useFakeTimers();
    fireEvent.click(copyBtn);
    await act(async () => {});
    expect(copyBtn.textContent).toBe("Copied!");
    act(() => vi.advanceTimersByTime(2000));
    expect(copyBtn.textContent).toBe("Copy");
    vi.useRealTimers();
  });
});

// The signpost is the reference's only route to the material that says *when*
// you would write a form and what it renders as (#2350). It has to survive tab
// switches and, above all, be present in the pop-out — the mode the reference
// was designed for is the one with no toolbar to fall back on.
describe("ReferenceContent signpost", () => {
  // The pop-out case below needs `?reference=1` in the URL. Restore it from a
  // hook rather than inline, so a failing assertion cannot leak the query string
  // into the tests that follow.
  const originalSearch = window.location.search;
  afterEach(() => window.history.replaceState({}, "", originalSearch || "/"));

  function signpostLinks(): HTMLAnchorElement[] {
    return [...document.querySelectorAll<HTMLAnchorElement>(".reference-signpost a")];
  }

  it("frames the tables as 'what you can write' and points at the guides and the gallery", () => {
    render(<ReferenceContent />);
    const signpost = document.querySelector(".reference-signpost");
    expect(signpost?.textContent).toContain("what you can write");
    expect(signpostLinks().map((a) => a.textContent?.trim())).toEqual([
      "Guides ↗",
      "Notation cookbook ↗",
      "Examples gallery ↗",
    ]);
  });

  it("announces that each link opens a new tab", () => {
    render(<ReferenceContent />);
    expect(signpostLinks().map((a) => a.getAttribute("aria-label"))).toEqual([
      "Open the guides in a new tab",
      "Open the notation cookbook in a new tab",
      "Open the examples gallery in a new tab",
    ]);
  });

  it("keeps the ↗ inside the translated label, so a locale can move it", () => {
    render(<ReferenceContent />, "ja");
    expect(signpostLinks().map((a) => a.textContent?.trim())).toEqual([
      "ガイド ↗",
      "記法クックブック ↗",
      "Examples ギャラリー ↗",
    ]);
  });

  it("links to published docs-site pages, page-level and without an anchor", () => {
    render(<ReferenceContent />);
    expect(signpostLinks().map((a) => a.getAttribute("href"))).toEqual([
      "https://kompiro.github.io/karasu/guide/",
      "https://kompiro.github.io/karasu/guide/notation-cookbook/",
      "https://kompiro.github.io/karasu/examples/",
    ]);
    for (const link of signpostLinks()) {
      expect(link.getAttribute("href")).not.toContain("#");
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
  });

  it("follows the locale into the /ja/ prefix", () => {
    render(<ReferenceContent />, "ja");
    expect(signpostLinks().map((a) => a.getAttribute("href"))).toEqual([
      "https://kompiro.github.io/karasu/ja/guide/",
      "https://kompiro.github.io/karasu/ja/guide/notation-cookbook/",
      "https://kompiro.github.io/karasu/ja/examples/",
    ]);
  });

  it("stays visible on every tab", async () => {
    render(<ReferenceContent />);
    for (const tab of ["Styles", "Tags & Annotations", "Built-in Theme", "Samples", "Syntax"]) {
      await clickTab(tab);
      expect(signpostLinks()).toHaveLength(3);
    }
  });

  it("is carried by the pop-out window, which has no toolbar to fall back on", () => {
    window.history.replaceState({}, "", "/?reference=1&view=system");
    render(<ReferenceWindow />);
    expect(signpostLinks()).toHaveLength(3);
  });
});

describe("ReferenceWindow", () => {
  const originalSearch = window.location.search;
  beforeEach(() => {
    window.history.replaceState({}, "", "/?reference=1&view=org");
  });
  afterEach(() => window.history.replaceState({}, "", originalSearch || "/"));

  it("seeds the view selector from the `view` query param", () => {
    render(<ReferenceWindow />);
    const select = screen.getByLabelText("Diagram view") as HTMLSelectElement;
    expect(select.value).toBe("org");
    expect(bodyText()).toContain("organization");
  });

  it("switching the view selector updates the reference content", async () => {
    render(<ReferenceWindow />);
    const select = screen.getByLabelText("Diagram view");
    await userEvent.selectOptions(select, "deploy");
    expect(bodyText()).toContain("oci");
  });

  it("falls back to system for an unknown/absent view param", () => {
    window.history.replaceState({}, "", "/?reference=1&view=matrix");
    render(<ReferenceWindow />);
    expect((screen.getByLabelText("Diagram view") as HTMLSelectElement).value).toBe("system");
  });
});
