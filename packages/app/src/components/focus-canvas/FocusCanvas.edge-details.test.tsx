// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render as rtlRender } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { compile } from "@karasu-tools/core";
import { LocaleProvider } from "../../i18n/index.js";
import { PreviewPane } from "../PreviewPane.js";

afterEach(cleanup);

// An edge's description, links and breakdown, from the focus canvas and back to it (#3058).

const interactive = { interactive: true, nodeControls: true };
const model = (extra = "") => `system Shop {
  service Web {}
  service Orders { domain Ordering { Ordering -> Counting } domain Billing { Billing -> Counting } }
  service Stock { domain Counting {} }
  Web -> Orders "places" {
    description "At least once."
    link "https://runbook.example.com/x" "Runbook"
  }
  Orders -> Web "replies"
  ${extra}
}`;

const svgOf = (krs: string) => compile(krs, interactive).svg;

function pane(svg: string, ...systems: string[]) {
  return (
    <LocaleProvider initialLocale="en">
      <PreviewPane
        svg={svg}
        diagnostics={[]}
        nodeMetadata={new Map()}
        systemIds={new Set(systems.length > 0 ? systems : ["Shop"])}
      />
    </LocaleProvider>
  );
}

function open(svg = svgOf(model())) {
  const user = userEvent.setup();
  const view = rtlRender(pane(svg));
  const root = view.container;
  const infos = () => [...root.querySelectorAll<SVGElement>(".focus-canvas [data-focus-edge]")];
  const press = (target: Element) => {
    fireEvent.mouseDown(target, { button: 0 });
    fireEvent.mouseUp(target, { button: 0 });
    fireEvent.click(target);
  };
  return {
    root,
    user,
    press,
    show: (next: string, ...systems: string[]) => view.rerender(pane(next, ...systems)),
    /** Opens the canvas of a node from its pill. */
    relations: (id: string) => {
      fireEvent.mouseOver(
        root.querySelector(`.preview-container svg [data-node-id="${id}"] rect`)!,
      );
      press(root.querySelector(".node-focus-pill")!);
    },
    /** A press on the drawn edge of the main canvas. */
    edge: (from: string, to: string) =>
      root.querySelector(`.krs-edge[data-edge-from="${from}"][data-edge-to="${to}"]`)!,
    title: () => root.querySelector(".focus-canvas__title")?.textContent,
    lanes: () => root.querySelectorAll(".focus-canvas__lane").length,
    infos,
    info: (name: string) =>
      infos().find((el) => el.getAttribute("aria-label") === `Details of ${name}`),
    panel: () => root.querySelector<HTMLElement>(".node-detail-panel"),
    button: () =>
      [...root.querySelectorAll<HTMLElement>(".node-detail-panel button")].find((b) =>
        b.textContent?.startsWith("⇄"),
      ),
  };
}

const PLACES = "Web → Orders: places";

describe("from an edge's panel to the focus canvas", () => {
  it("opens the canvas of the edge's cards, with as many lanes as the button says", async () => {
    const v = open();
    v.press(v.edge("Web", "Orders"));
    expect(v.panel()?.textContent).toContain("At least once.");
    expect(v.button()?.textContent).toBe("⇄ Relations 2");
    await v.user.click(v.button()!);
    expect(v.panel()).toBeNull();
    expect(v.title()).toBe("Web → Orders");
    expect(v.lanes()).toBe(2);
  });

  it("is on the panel of an aggregated edge too, whose text its lane has", async () => {
    const v = open();
    v.press(v.root.querySelector("[data-domain-edges] text")!);
    expect(v.panel()?.textContent).toContain("Ordering → Counting");
    await v.user.click(v.button()!);
    expect(v.title()).toBe("Orders → Stock");
    expect(v.root.querySelector(".focus-canvas__label")?.textContent).toBe("2 domain edges");
  });

  it("counts again after an edit, and goes while the pair is not drawn", () => {
    const v = open();
    v.press(v.edge("Web", "Orders"));
    v.show(svgOf(model(`Web -> Orders "cancels"`)));
    expect(v.button()?.textContent).toBe("⇄ Relations 3");
    v.show(svgOf(`system Shop { service Web {} }`));
    expect(v.panel()).not.toBeNull();
    expect(v.button()).toBeUndefined();
    v.show(svgOf(model()));
    expect(v.button()?.textContent).toBe("⇄ Relations 2");
  });

  it("follows the pair from edit to edit, past another system that takes the old id", () => {
    const pair = (id: string, more = "") =>
      `system ${id} { service Web {} service Orders {} Web -> Orders "places" { description "Once." } ${more} }`;
    const back = `Orders -> Web "replies"`;
    const v = open(svgOf(pair("Shop", back)));
    v.press(v.edge("Web", "Orders"));
    v.show(svgOf(pair("Store", back)), "Store");
    expect(v.button()?.textContent).toBe("⇄ Relations 2");
    v.show(svgOf(`${pair("Shop")}\n${pair("Store", back)}`), "Store", "Shop");
    expect(v.root.querySelectorAll('.preview-zoom-layer [data-edge-label="places"]')).toHaveLength(
      2,
    );
    expect(v.button()?.textContent).toBe("⇄ Relations 2");
  });

  it("follows the pair through an edit that takes its edge away", () => {
    const system = (id: string, edges = "") =>
      `system ${id} { service Web {} service Orders {} ${edges} }`;
    const places = `Web -> Orders "places" { description "Once." }`;
    const v = open(svgOf(system("Shop", places)));
    v.press(v.edge("Web", "Orders"));
    // Renamed with its edge gone, and then others at the old paths.
    v.show(svgOf(system("Store")), "Store");
    expect(v.button()).toBeUndefined();
    v.show(svgOf(`${system("Store")}\n${system("Shop", places)}`), "Store", "Shop");
    expect(v.button()).toBeUndefined();
    v.show(
      svgOf(`${system("Store", `${places} Orders -> Web "replies"`)}\n${system("Shop", places)}`),
      "Store",
      "Shop",
    );
    expect(v.button()?.textContent).toBe("⇄ Relations 2");
  });

  describe("where the node has another ghost", () => {
    const drawn = (paid: string, system = "Shop") =>
      compile(
        `system ${system} {
  service Sales { domain Order {} Sales -> ${system}.Bill.Card "charge" { description "Why." } }
  service Bill { domain Card { ${paid} } }
}`,
        { ...interactive, viewPath: ["Sales"] },
      ).svg;
    const paid = (system = "Shop") => `Card -> ${system}.Sales.Order "paid" { description "Why." }`;
    const openPaid = () => {
      const v = open(drawn(paid()));
      const ghosts = () => v.root.querySelectorAll('[data-node-id$="Card"]').length;
      expect(ghosts()).toBe(2);
      v.press(v.root.querySelector('[data-edge-label="paid"]')!);
      expect(v.button()?.textContent).toBe("⇄ Relations 1");
      return { ...v, ghosts };
    };

    it("comes back with the edge", () => {
      const v = openPaid();
      v.show(drawn(""));
      expect(v.ghosts()).toBe(1);
      expect(v.button()).toBeUndefined();
      v.show(drawn(paid()));
      expect(v.button()?.textContent).toBe("⇄ Relations 1");
    });

    it("comes back with the edge after the system was renamed", () => {
      const v = openPaid();
      v.show(drawn("", "Store"), "Store");
      expect(v.ghosts()).toBe(1);
      expect(v.button()).toBeUndefined();
      v.show(drawn(paid("Store"), "Store"), "Store");
      expect(v.button()?.textContent).toBe("⇄ Relations 1");
    });
  });

  it("is not on the panel of an edge from a node to itself", () => {
    const v = open(svgOf(model(`Stock -> Stock "recounts" { description "Nightly." }`)));
    v.press(v.edge("Stock", "Stock"));
    expect(v.panel()?.textContent).toContain("Nightly.");
    expect(v.button()).toBeUndefined();
  });

  const expanded = (domain: string) =>
    compile(
      `system Shop {
  user Buyer { label "The buyer" }
  service Pay {}
  service Order { domain Other {} domain ${domain} { ${domain} -> Other "inside" { description "Between domains." } } }
  Buyer -> Order "buys" { description "On the frame." }
  Buyer -> Pay "pays" { description "By card." }
}`,
      { ...interactive, expandedContainers: new Set(["Order"]) },
    ).svg;

  it("opens the cards of the edge that was pressed, where another card has the same id", async () => {
    const v = open(expanded("Buyer"));
    const byText = (text: string) => v.root.querySelector(`[data-edge-label="${text}"]`)!;
    v.press(byText("inside"));
    expect(v.panel()?.textContent).toContain("Between domains.");
    await v.user.click(v.button()!);
    expect(v.title()).toBe("Buyer → Other");
    await v.user.keyboard("{Escape}");
    v.press(byText("pays"));
    await v.user.click(v.button()!);
    expect(v.title()).toBe("The buyer → Pay");
  });

  it("is not on the panel of an edge that ends on a frame", () => {
    const v = open(expanded("Order"));
    v.press(v.root.querySelector('[data-edge-label="buys"]')!);
    expect(v.panel()?.textContent).toContain("On the frame.");
    expect(v.button()).toBeUndefined();
  });
});

describe("from a line of the focus canvas to its details", () => {
  it("has an ⓘ on the lines with something to read, on a node's canvas and on a pair's", () => {
    const v = open();
    v.relations("Orders");
    expect(v.infos().map((el) => el.getAttribute("aria-label"))).toEqual([
      `Details of ${PLACES}`,
      "Details of Orders → Stock: 2 domain edges",
    ]);
    v.press(v.info(PLACES)!);
    expect(v.panel()?.closest(".canvas-panel-layer")).not.toBeNull();
    expect(v.panel()?.textContent).toContain("At least once.");
    expect(v.panel()?.querySelector("a")?.getAttribute("href")).toBe(
      "https://runbook.example.com/x",
    );
    // The next click closes the panel only, and the one after it moves to the pair.
    const line = v.root.querySelector('.focus-canvas__lane[data-focus-from="Web"]')!;
    v.press(line);
    expect(v.panel()).toBeNull();
    expect(v.title()).toBe("Orders");
    v.press(line);
    expect(v.title()).toBe("Web → Orders");
    v.press(v.info(PLACES)!);
    expect(v.panel()?.textContent).toContain("At least once.");
    // The reader is on that canvas already.
    expect(v.button()).toBeUndefined();
  });

  it("reads the breakdown of an aggregated edge, and moves to its pair, which Back undoes", async () => {
    const v = open();
    v.relations("Orders");
    v.press(v.info("Orders → Stock: 2 domain edges")!);
    expect(v.panel()?.querySelectorAll(".edge-detail-item")).toHaveLength(2);
    await v.user.click(v.button()!);
    expect(v.panel()).toBeNull();
    expect(v.title()).toBe("Orders → Stock");
    await v.user.click(v.root.querySelector(".focus-canvas__back")!);
    expect(v.title()).toBe("Orders");
  });

  it("keeps focus in the panel, and gives it back to the ⓘ of the same line after an edit", async () => {
    const twice = `Web -> Orders "again" { description "One." }\n Web -> Orders "again" { description "Two." }`;
    const v = open(svgOf(model(twice)));
    v.relations("Orders");
    const name = "Details of Web → Orders: again";
    const second = () => v.infos().filter((el) => el.getAttribute("aria-label") === name)[1];
    second().focus();
    await v.user.keyboard("{Enter}");
    expect(document.activeElement).toBe(v.panel());
    expect(v.panel()?.textContent).toContain("Two.");
    const old = second();
    v.show(svgOf(model(`Stock -> Orders "restocks" { description "Weekly." }\n ${twice}`)));
    expect(old.isConnected).toBe(false);
    await v.user.keyboard("{Escape}");
    expect(document.activeElement).toBe(second());
    // The line is gone: the canvas takes focus.
    await v.user.keyboard(" ");
    expect(document.activeElement).toBe(v.panel());
    v.show(svgOf(model()));
    await v.user.keyboard("{Escape}");
    expect(document.activeElement).toBe(v.root.querySelector(".focus-canvas__panel"));
  });

  it("follows a line whose cards are called something else after an edit", async () => {
    const v = open();
    v.relations("Orders");
    v.info(PLACES)!.focus();
    await v.user.keyboard("{Enter}");
    // The system has another id, and so have the paths of its nodes.
    v.show(svgOf(model().replace("system Shop", "system Store")), "Store");
    expect(v.button()?.textContent).toBe("⇄ Relations 2");
    await v.user.keyboard("{Escape}");
    expect(document.activeElement).toBe(v.info(PLACES));
  });

  it("finds the ⓘ again after an edit gave a card of its line another key", async () => {
    // The domain is `Buyer` while its id is its own, and `Order/Buyer` beside a user Buyer.
    const drawn = (users: string, system = "Shop") =>
      compile(
        `system ${system} {
  ${users}
  service Order { domain Other {} domain Buyer { Buyer -> Other "inside" { description "Between domains." } } }
}`,
        { ...interactive, expandedContainers: new Set(["Order"]) },
      ).svg;
    const inside = "Buyer → Other: inside";
    const v = open(drawn(""));
    v.relations("Other");
    v.info(inside)!.focus();
    await v.user.keyboard("{Enter}");
    v.show(drawn("user Buyer {}", "Store"), "Store");
    expect(v.root.querySelector('[data-node-key="Order/Buyer"]')).not.toBeNull();
    expect(v.button()?.textContent).toBe("⇄ Relations 1");
    await v.user.keyboard("{Escape}");
    expect(document.activeElement).toBe(v.info(inside));
  });

  it("shows a description of several lines as the panel opened from the diagram does", async () => {
    const prose = '"""\nRetried:\n\n- twice\n- then "parked"\n"""';
    const v = open(
      svgOf(`system Shop {
  service Web {}
  service Orders {}
  Web -> Orders "places" { description ${prose} }
}`),
    );
    const html = () => v.root.querySelector(".node-detail-description")!.innerHTML;
    v.press(v.edge("Web", "Orders"));
    const fromDiagram = html();
    expect(fromDiagram.match(/<li>/g)).toHaveLength(2);
    await v.user.click(v.button()!);
    v.press(v.info(PLACES)!);
    expect(html()).toBe(fromDiagram);
  });

  it("offers no way to the canvas the reader is on, from a line the other way either", () => {
    const v = open(
      svgOf(`system Shop {
  service Web {}
  service Orders {}
  Web -> Orders "places"
  Orders -> Web "replies" { description "In order." }
}`),
    );
    v.press(v.edge("Web", "Orders").querySelector("text")!);
    expect(v.title()).toBe("Web → Orders");
    v.press(v.info("Orders → Web: replies")!);
    expect(v.panel()?.textContent).toContain("In order.");
    expect(v.button()).toBeUndefined();
  });

  it("has none for a line whose only link is not allowed", () => {
    const v = open(
      svgOf(`system Shop {
  service Web {}
  service Orders {}
  Web -> Orders "places" { link "javascript:alert(1)" "Nope" }
  Orders -> Web "replies" { link "javascript:alert(1)" "Nope" link "https://ok.example.com" "Fine" }
}`),
    );
    v.relations("Orders");
    expect(v.infos().map((el) => el.getAttribute("aria-label"))).toEqual([
      "Details of Orders → Web: replies",
    ]);
    v.press(v.infos()[0]);
    expect(v.panel()?.textContent).toContain("Fine");
    expect(v.panel()?.textContent).not.toContain("Nope");
  });

  it("shows what is written and the breakdown together on a line with both", () => {
    const domain = (id: string) => ({
      fromDomainId: id,
      fromDomainLabel: id,
      toDomainId: "C",
      toDomainLabel: "C",
    });
    const rows = JSON.stringify([domain("A"), domain("B")]).replaceAll('"', "&quot;");
    const card = (id: string, x: number) =>
      `<g data-node-id="${id}"><rect x="${x}" y="0" width="100" height="40"/><text>${id}</text></g>`;
    const v = open(
      `<svg xmlns="http://www.w3.org/2000/svg">${card("Orders", 0)}${card("Stock", 300)}` +
        `<g class="krs-edge" data-edge-from="Orders" data-edge-to="Stock" data-edge-label="reserves stock for a day" data-edge-description="At night.">` +
        `<path d="M 100 20 L 300 20" stroke="#999"/>` +
        `<g data-domain-edges="${rows}"><text>reserves…</text></g></g></svg>`,
    );
    v.relations("Orders");
    v.press(v.info("Orders → Stock: reserves stock for a day")!);
    const text = v.panel()!.textContent!;
    const at = ["reserves stock for a day", "At night.", "2 domain edges", "A → C", "B → C"].map(
      (s) => text.indexOf(s),
    );
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    // On the diagram, the label opens the breakdown and the line what is written.
    fireEvent.keyDown(document.body, { key: "Escape" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    v.press(v.root.querySelector("[data-domain-edges] text")!);
    expect(v.panel()?.textContent).not.toContain("At night.");
    v.press(v.root.querySelector(".krs-edge path")!);
    expect(v.panel()?.textContent).toContain("At night.");
    expect(v.panel()?.textContent).not.toContain("A → C");
  });

  it.each([
    ["label", '-> Orders "places"', '-> Orders "sends"', "Details of Web → Orders: sends"],
    ["kind", '-> Orders "places"', '--> Orders "places"', "Details of Web → Orders: places"],
  ])("leaves the Tab stop on a line's ⓘ through an edit of its %s (#4523)", (_, was, now, name) => {
    // One more ⓘ comes first, so the stop on the first control is not the line's.
    const krs = model('Stock -> Orders "first" { description "x" }');
    const v = open(svgOf(krs));
    v.relations("Orders");
    act(() => v.info("Web → Orders: places")!.focus());
    v.show(svgOf(krs.replace(was, now)));
    const stops = [...v.root.querySelectorAll('.focus-canvas__body [tabindex="0"]')];
    expect(stops.map((el) => el.getAttribute("aria-label"))).toEqual([name]);
    expect(stops[0]!.hasAttribute("data-focus-edge")).toBe(true);
  });
});
