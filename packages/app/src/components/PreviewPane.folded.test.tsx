// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { compile } from "@karasu-tools/core";
import { LocaleProvider } from "../i18n/index.js";
import { useEmptyStateLabels } from "../i18n/use-empty-state-labels.js";
import type { Locale } from "../i18n/locale.js";
import { diagramRows } from "../keyboard/control-rows.js";
import { stripInteractiveChrome } from "../utils/download-svg.js";
import { buttonLabelProblem } from "../test-guards/button-label.js";
import { readFocusSource } from "./focus-canvas/build.js";
import { PreviewPane } from "./PreviewPane.js";

afterEach(cleanup);

// A `database` canvas with folded groups (#4539), pressed in the preview.

const KRS = `system Shop {
  database Db {
    table orders { label "Orders" } table refunds {} table customers { label "Customers" } table addresses {}
    orders -> customers "placed by"
    orders -> addresses [inferred]
    refunds -> customers [projected]
    refunds -> orders
    boundary sales { contains orders contains refunds }
    boundary people { contains customers contains addresses }
  }
}`;

const NO_METADATA = new Map();

function Pane({ folded, krs = KRS }: { folded: string[]; krs?: string }) {
  const [collapsed, setCollapsed] = useState(new Set(folded));
  const emptyStateLabels = useEmptyStateLabels();
  const result = compile(krs, {
    interactive: true,
    viewPath: ["Shop", "Db"],
    groupBy: "boundary",
    collapsedGroups: collapsed,
    emptyStateLabels,
  });
  if (result.diagramType !== "system") throw new Error("expected the system view");
  return (
    <PreviewPane
      svg={result.svg}
      diagnostics={[]}
      nodeMetadata={NO_METADATA}
      onGroupToggle={(id) =>
        setCollapsed((was) => {
          const next = new Set(was);
          if (!next.delete(id)) next.add(id);
          return next;
        })
      }
    />
  );
}

const groupKeys = (() => {
  const unfolded = compile(KRS, {
    interactive: true,
    viewPath: ["Shop", "Db"],
    groupBy: "boundary",
  }).svg;
  const doc = new DOMParser().parseFromString(unfolded, "image/svg+xml");
  return [...doc.querySelectorAll("[data-collapse-group]")].map((el) =>
    el.getAttribute("data-collapse-group")!,
  );
})();

function open(locale: Locale = "en") {
  const page = (krs?: string) => (
    <LocaleProvider initialLocale={locale}>
      <Pane folded={groupKeys} krs={krs} />
    </LocaleProvider>
  );
  const view = render(page());
  const pane = view.container.querySelector<HTMLElement>(".preview-container")!;
  return {
    ...view,
    edit: (krs: string) => view.rerender(page(krs)),
    drawing: () => view.container.querySelector(".preview-zoom-layer svg")!,
    panel: () => view.container.querySelector<HTMLElement>(".node-detail-panel"),
    press: (target: Element) => {
      fireEvent.mouseDown(pane, { button: 0, clientX: 5, clientY: 5 });
      fireEvent.mouseUp(target, { button: 0, clientX: 5, clientY: 5 });
    },
  };
}

it("names the two groups of the fixture", () => {
  expect(groupKeys).toHaveLength(2);
});

describe("a merged line", () => {
  it.each(["text", ".krs-edge__hitline"])(
    "lists its relations in full when its %s is pressed (AC-3)",
    (part) => {
      const { drawing, press, panel, queryByText } = open();
      const line = drawing().querySelector("[data-folded-relations]")!.closest(".krs-edge")!;
      press(line.querySelector(part)!);
      expect(queryByText("3 relations")).not.toBeNull();
      const items = within(panel()!).getAllByRole("listitem");
      expect(items.map((item) => item.textContent)).toEqual([
        'Orders → Customers"placed by"',
        "Orders → addresses [inferred]",
        "refunds → Customers [projected]",
      ]);
    },
  );

  it.each([
    ["en", "Relations from sales (2) to people (2): 3"],
    ["ja", "sales (2) から people (2) への関連: 3"],
  ] as const)("has a named button for its label: %s", (locale, name) => {
    const { getByRole } = open(locale);
    expect(buttonLabelProblem(getByRole("button", { name }))).toBeNull();
  });

  it.each(["Enter", " "])("lists its relations with the key %j, and gives focus back", (key) => {
    const { getByRole, panel } = open();
    const label = getByRole("button", { name: /^Relations from/ });
    label.focus();
    fireEvent.keyDown(label, { key });
    expect(document.activeElement).toBe(panel());
    expect(within(panel()!).getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(within(panel()!).getByRole("button", { name: "Close" }));
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(label);
  });

  it("gives focus to the label that stands for the one pressed after a redraw", () => {
    const { getByRole, panel, edit } = open();
    const label = getByRole("button", { name: /^Relations from/ });
    label.focus();
    fireEvent.keyDown(label, { key: "Enter" });
    const list = panel()!;
    edit(KRS.replace("[inferred]", ""));
    expect(label.isConnected).toBe(false);
    fireEvent.click(within(list).getByRole("button", { name: "Close" }));
    expect(document.activeElement).toBe(getByRole("button", { name: /^Relations from/ }));
  });

  it("comes after the cards for the arrow keys", () => {
    const { container } = open();
    const layer = container.querySelector(".preview-zoom-layer")!;
    const names = diagramRows(layer).map(([control]) => control.getAttribute("aria-label"));
    expect(names).toEqual([
      "Expand sales (2)",
      "Expand people (2)",
      "Relations from sales (2) to people (2): 3",
    ]);
  });

  it("has its relations on the Relations canvas too", () => {
    const { drawing } = open();
    const [edge] = readFocusSource(drawing().outerHTML).edges;
    expect(edge.label).toBe("3");
    expect(edge.details?.foldedRelations).toHaveLength(3);
  });
});

it("an aggregated edge has the same button for its label", () => {
  const krs = `system Shop {
    service A {
      domain X { X -> Z }
      domain Y { Y -> Z }
    }
    service B { domain Z {} }
  }`;
  const svgOf = (interactive: boolean) => compile(krs, { interactive, viewPath: ["Shop"] }).svg;
  const view = render(
    <LocaleProvider initialLocale="en">
      <PreviewPane svg={svgOf(true)} diagnostics={[]} nodeMetadata={NO_METADATA} />
    </LocaleProvider>,
  );
  const label = view.getByRole("button", { name: /^Relations from A to B: / });
  label.focus();
  fireEvent.keyDown(label, { key: "Enter" });
  expect(
    within(view.container.querySelector<HTMLElement>(".node-detail-panel")!).getAllByRole(
      "listitem",
    ),
  ).toHaveLength(2);
  // A static drawing has no buttons, and neither does an exported file.
  expect(svgOf(false)).toContain("data-domain-edges");
  expect(svgOf(false)).not.toMatch(/data-domain-edges="[^"]*" role=/);
  const exported = stripInteractiveChrome(svgOf(true));
  expect(exported).not.toMatch(/data-domain-edges="[^"]*" role=/);
});

describe("a folded card", () => {
  it.each([
    ["en", "Expand sales (2)", "Relations inside: 1"],
    ["ja", "sales (2) を展開", "内側の関連: 1 本"],
  ] as const)("is a named button with what is inside it: %s", (locale, name, title) => {
    const { getByRole, getByText } = open(locale);
    const card = getByRole("button", { name });
    expect(getByText(title).closest('[role="button"]')).toBe(card);
    expect(buttonLabelProblem(card)).toBeNull();
  });

  it("opens its group when it is pressed anywhere (AC-5)", () => {
    const { drawing, getByRole, press } = open();
    press(getByRole("button", { name: "Expand sales (2)" }).querySelector("text")!);
    expect(drawing().querySelector('[data-node-id="refunds"]')).not.toBeNull();
    expect(drawing().querySelector('[data-node-id="customers"]')).toBeNull();
  });

  it("opens with Enter, and leaves the reader on the ⊖ of the group", () => {
    const { getByRole } = open();
    const card = getByRole("button", { name: "Expand sales (2)" });
    card.focus();
    fireEvent.keyDown(card, { key: "Enter" });
    expect(document.activeElement).toBe(getByRole("button", { name: "Collapse sales" }));
  });

  it("is a card and no button in an exported file", () => {
    const { drawing } = open();
    const out = stripInteractiveChrome(drawing().outerHTML);
    expect(out).toContain("sales (2)");
    expect(out).toContain("Relations inside: 1");
    for (const chrome of ['role="button"', "tabindex", "aria-label=", "krs-group-controls"]) {
      expect(out).not.toContain(chrome);
    }
  });
});
