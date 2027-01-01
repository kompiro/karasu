// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { compile } from "@karasu-tools/core";
import { LocaleProvider } from "../i18n/index.js";
import { useEmptyStateLabels } from "../i18n/use-empty-state-labels.js";
import type { Locale } from "../i18n/locale.js";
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

function Pane({ folded }: { folded: string[] }) {
  const [collapsed, setCollapsed] = useState(new Set(folded));
  const emptyStateLabels = useEmptyStateLabels();
  const result = compile(KRS, {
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
  const view = render(
    <LocaleProvider initialLocale={locale}>
      <Pane folded={groupKeys} />
    </LocaleProvider>,
  );
  const pane = view.container.querySelector<HTMLElement>(".preview-container")!;
  return {
    ...view,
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

  it("has its relations on the Relations canvas too", () => {
    const { drawing } = open();
    const [edge] = readFocusSource(drawing().outerHTML).edges;
    expect(edge.label).toBe("3");
    expect(edge.details?.foldedRelations).toHaveLength(3);
  });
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
