// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render as rtlRender, fireEvent, cleanup, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import {
  compile,
  compileProject,
  compileSystemDiff,
  InMemoryFileSystemProvider,
  type CompileOptions,
  type NodeMetadata,
} from "@karasu-tools/core";
import { PreviewPane } from "../PreviewPane.js";
import { LocaleProvider } from "../../i18n/index.js";
import { edgesOf, readFocusSource } from "./build.js";
import { pathNow } from "./use-focus-trail.js";
import { CommandProvider, useCommandRegistry } from "../../keyboard/command-context.js";

afterEach(cleanup);

// The preview with a real diagram: the focus canvas reads the cards and edges
// of the SVG the pane shows (#3031).
const dense = readFileSync(
  resolve(__dirname, "../../../../core/src/renderer/fixtures/dense-domain-canvas.krs"),
  "utf8",
);
const denseSvg = compile(dense, { viewPath: ["Umami", "UmamiApp"] }).svg;
const source = readFocusSource(denseSvg);

function render(ui: ReactElement) {
  const wrap = (node: ReactElement) => <LocaleProvider initialLocale="en">{node}</LocaleProvider>;
  const result = rtlRender(wrap(ui));
  return { ...result, rerender: (next: ReactElement) => result.rerender(wrap(next)) };
}

const pane = (svg = denseSvg) => (
  <PreviewPane svg={svg} diagnostics={[]} nodeMetadata={new Map()} />
);

/** The pane with the details of the nodes, which a click on a card opens by its path. */
const paneWithDetails = (model: string, options: CompileOptions = {}) => {
  const result = compile(model, options);
  if (result.diagramType !== "system") throw new Error("expected the system view");
  return (
    <PreviewPane
      svg={result.svg}
      diagnostics={[]}
      nodeMetadata={result.nodeMetadata}
      nodeMetadataByPath={result.nodeMetadataByPath}
      systemIds={new Set(result.systems.map(({ id }) => id))}
    />
  );
};
const container = (root: HTMLElement) => root.querySelector<HTMLElement>(".preview-container")!;

/** A press and release without movement: what the pane counts as a click. */
function click(root: HTMLElement, target: Element) {
  fireEvent.mouseDown(container(root), { button: 0, clientX: 10, clientY: 10 });
  fireEvent.mouseUp(target, { button: 0, clientX: 10, clientY: 10 });
}

const edgeGroup = (root: HTMLElement, from: string, to: string) =>
  root.querySelector(
    `.preview-container svg .krs-edge[data-edge-from="${from}"][data-edge-to="${to}"]`,
  )!;

const canvas = (root: HTMLElement) => root.querySelector(".focus-canvas");
const title = (root: HTMLElement) => root.querySelector(".focus-canvas__title")?.textContent;
/** A lane's label, its wrapped lines joined back into one. */
const laneText = (lane: Element | null) =>
  [...(lane?.querySelectorAll("tspan") ?? [])].map((t) => t.textContent).join(" ");
const words = (s: string) => s.split(/\s+/).join(" ");

/** Hover a card, then press the pill that appears on it. */
async function openNode(root: HTMLElement, id: string) {
  const card = root.querySelector(`.preview-container svg [data-node-id="${id}"] rect`)!;
  fireEvent.mouseOver(card);
  const pill = root.querySelector<HTMLButtonElement>(".node-focus-pill")!;
  expect(pill.hidden).toBe(false);
  await userEvent.setup().click(pill);
}

describe("the focus canvas in the preview", () => {
  const edge = source.edges.find((e) => e.from === "Analytics" && e.to === "Identity")!;

  it("opens on an edge click, with its two cards and every edge between them", () => {
    const { container: root } = render(pane());
    click(root, edgeGroup(root, edge.from, edge.to).querySelector(".krs-edge__hitline")!);

    expect(canvas(root)).not.toBeNull();
    expect(title(root)).toBe("Analytics → Identity & access");
    const lanes = [...root.querySelectorAll(".focus-canvas .focus-canvas__lane")];
    const between = source.edges.filter(
      (e) =>
        (e.from === edge.from && e.to === edge.to) || (e.from === edge.to && e.to === edge.from),
    );
    expect(lanes).toHaveLength(between.length);
    // The label in full, which the main canvas leaves off or cuts.
    expect(laneText(lanes[0])).toBe(words(edge.label));
  });

  it("does not open at the end of a pan", () => {
    const { container: root } = render(pane());
    fireEvent.mouseDown(container(root), { button: 0, clientX: 10, clientY: 10 });
    fireEvent.mouseUp(edgeGroup(root, edge.from, edge.to).querySelector(".krs-edge__hitline")!, {
      button: 0,
      clientX: 60,
      clientY: 10,
    });
    expect(canvas(root)).toBeNull();
  });

  it("opens a node from the Relations pill, one lane per edge", async () => {
    const { container: root } = render(pane());
    await openNode(root, "Identity");

    const { incoming, outgoing } = edgesOf(source, "Identity");
    expect(title(root)).toBe("Identity & access");
    expect(root.querySelector(".focus-canvas__count")?.textContent).toBe(
      `${incoming.length} in · ${outgoing.length} out`,
    );
    expect(root.querySelectorAll(".focus-canvas .focus-canvas__lane")).toHaveLength(
      incoming.length + outgoing.length,
    );
  });

  it("brings the pill back after a pan that ends where it began (#3883)", () => {
    const { container: root } = render(pane());
    const card = root.querySelector(`.preview-container svg [data-node-id="Identity"] rect`)!;
    const pill = root.querySelector<HTMLButtonElement>(".node-focus-pill")!;
    // jsdom lays nothing out, so it has no `elementFromPoint`.
    document.elementFromPoint = () => card;
    try {
      const press = (moves: number[]) => {
        fireEvent.mouseOver(card);
        fireEvent.mouseDown(card, { button: 0, buttons: 1, clientX: 100, clientY: 100 });
        for (const clientX of moves) {
          fireEvent.mouseMove(card, { buttons: 1, clientX, clientY: 100 });
        }
        fireEvent.mouseUp(card, { button: 0, clientX: 101, clientY: 100 });
      };
      press([160, 101]);
      expect(pill.hidden).toBe(false);
      // A click acts on the card itself, and the pill stays away from it.
      press([101]);
      expect(pill.hidden).toBe(true);
    } finally {
      Reflect.deleteProperty(document, "elementFromPoint");
    }
  });

  it("dims the edges a hovered card does not touch, and shows how many it has", () => {
    const { container: root } = render(pane());
    const card = root.querySelector(`.preview-container svg [data-node-id="Identity"] rect`)!;
    fireEvent.mouseOver(card);
    const { incoming, outgoing } = edgesOf(source, "Identity");
    expect(root.querySelector(".node-focus-pill")?.textContent).toBe(
      `⇄ Relations ${incoming.length + outgoing.length}`,
    );
    const rule = [...document.head.querySelectorAll("style")].map((s) => s.textContent).join("");
    expect(rule).toContain('[data-edge-from="Identity"]');
    expect(rule).toContain("opacity:0.12");
    // Leaving the diagram takes the dim and the pill away.
    fireEvent.mouseLeave(root.querySelector(".preview-zoom-clip")!);
    expect(root.querySelector<HTMLElement>(".node-focus-pill")!.hidden).toBe(true);
  });

  it("dims the edges on the service's frame for a domain with the service's id (#4345)", () => {
    const { svg } = compile(
      `system Shop { service Order { domain Order { Order -> Pay "settles" } domain Pay {} } }
system Web { service Front { Front -> Shop.Order "calls" } }`,
      { viewPath: ["Shop", "Order"] },
    );
    const { container: root } = render(pane(svg));
    const dimmedFor = (id: string): (string | null)[] => {
      fireEvent.mouseOver(
        root.querySelector(`.preview-container svg [data-node-id="${id}"] rect`)!,
      );
      const rule = [...document.head.querySelectorAll("style")].map((s) => s.textContent).join("");
      const selector = rule.slice(0, rule.indexOf("{"));
      return selector === ""
        ? []
        : [...document.querySelectorAll(selector)].map((e) => e.getAttribute("data-edge-label"));
    };
    expect(dimmedFor("Order")).toEqual(["calls"]);
    expect(root.querySelector(".node-focus-pill")?.textContent).toBe("⇄ Relations 1");
    // As on a card with an id of its own: its only edge goes to the frame.
    dimmedFor("Web.Front");
    expect(root.querySelector<HTMLElement>(".node-focus-pill")!.hidden).toBe(true);

    // A click on the edge finds no second card to put beside it.
    click(root, edgeGroup(root, "Web.Front", "Order").querySelector(".krs-edge__hitline")!);
    expect(canvas(root)).toBeNull();
  });

  it("tells a user from a domain with its id in an expanded service (#4383)", async () => {
    const { svg } = compile(
      `system Shop {
  user Buyer { label "Customer" }
  service Pay {}
  service Order { domain Other {} domain Buyer { Buyer -> Other "inside" } }
  Buyer -> Order "buys"
  Buyer -> Pay "pays"
}`,
      { expandedContainers: new Set(["Order"]) },
    );
    const { container: root } = render(pane(svg));
    const card = (path: string) =>
      root.querySelector(`.preview-container svg [data-node-path="${path}"] rect`)!;
    const dimmedFor = (path: string) => {
      fireEvent.mouseOver(card(path));
      const rule = [...document.head.querySelectorAll("style")].map((s) => s.textContent).join("");
      return [...document.querySelectorAll(rule.slice(0, rule.indexOf("{")))].map((e) =>
        e.getAttribute("data-edge-label"),
      );
    };
    expect(dimmedFor("Shop.Buyer")).toEqual(["inside"]);
    expect(dimmedFor("Shop.Order.Buyer").sort()).toEqual(["buys", "pays"]);

    await userEvent.setup().click(root.querySelector(".node-focus-pill")!);
    expect(title(root)).toBe("Buyer");
    expect([...root.querySelectorAll(".focus-canvas__lane")].map(laneText)).toEqual(["inside"]);
  });

  it("takes the pill away when the card is pressed, so it does not outlive a drill-down (#3569)", () => {
    // A tap is a hover and a press with no `mouseleave` after it, and the pill
    // survives the next level's SVG: the press is what has to clear it.
    const { container: root } = render(pane());
    const card = root.querySelector(`.preview-container svg [data-node-id="Identity"] rect`)!;
    fireEvent.mouseOver(card);
    const pill = root.querySelector<HTMLElement>(".node-focus-pill")!;
    expect(pill.hidden).toBe(false);
    fireEvent.mouseDown(card, { button: 0 });
    expect(pill.hidden).toBe(true);
    const rule = [...document.head.querySelectorAll("style")].map((s) => s.textContent).join("");
    expect(rule).not.toContain('[data-edge-from="Identity"]');
  });

  // The marks sit outside the edge groups, so the rule has to name them (#3090).
  const injected = () =>
    [...document.head.querySelectorAll("style")].map((s) => s.textContent).join("");
  /** Whether an injected rule selects `mark`, by the selector of each rule. */
  const dimmedBy = () => {
    const selectors = [...injected().matchAll(/([^{}]+)\{[^}]*\}/g)].map((m) => m[1]);
    return (mark: Element) => selectors.some((sel) => mark.matches(sel));
  };
  const marks = (root: HTMLElement) => [
    ...root.querySelectorAll(".preview-container svg [data-edges]"),
  ];
  const edgesOfMark = (mark: Element) => mark.getAttribute("data-edges")!.split(" ");

  it("dims the crossing marks of the edges a hovered card does not touch, and keeps its own", () => {
    const { container: root } = render(pane());
    fireEvent.mouseOver(
      root.querySelector(`.preview-container svg [data-node-id="Identity"] rect`)!,
    );
    const own = new Set(
      [
        ...root.querySelectorAll(
          '.preview-container svg .krs-edge:is([data-edge-from="Identity"],[data-edge-to="Identity"])[data-edge-index]',
        ),
      ].map((g) => g.getAttribute("data-edge-index")!),
    );
    expect(own.size).toBeGreaterThan(0);
    const dimmed = dimmedBy();
    const all = marks(root);
    const kept = all.filter((m) => edgesOfMark(m).some((e) => own.has(e)));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(all.length);
    for (const mark of all) expect(dimmed(mark)).toBe(!kept.includes(mark));
    expect(injected()).toContain("[data-edges]");
    expect(injected()).toMatch(/\[data-edges\][^{]*\{opacity:0\.12/);
  });

  it("dims the other edges' crossing marks while an edge is hovered, and keeps its own", () => {
    const { container: root } = render(pane());
    const group = root.querySelector(
      `.preview-container svg .krs-edge.krs-edge--interactive[data-edge-index]`,
    )!;
    const index = group.getAttribute("data-edge-index")!;
    fireEvent.mouseOver(group.querySelector(".krs-edge__hitline")!);
    const dimmed = dimmedBy();
    const all = marks(root);
    const own = all.filter((m) => edgesOfMark(m).includes(index));
    expect(own.length).toBeGreaterThan(0);
    for (const mark of all) expect(dimmed(mark)).toBe(!own.includes(mark));
    expect(injected()).toMatch(/\{opacity:0\.25/);
    expect(root.querySelector<HTMLElement>(".node-focus-pill")!.hidden).toBe(true);
    // Off the edge, onto the bare canvas: everything comes back.
    fireEvent.mouseOver(container(root).querySelector("svg")!);
    expect(injected()).toBe("");
  });

  it("dims the other edges' marks while an edge with no canonical id is hovered (#2632)", () => {
    // The same canvas with every edge's identity taken away, as on a deploy
    // view: the marks follow the hover all the same.
    const unaddressed = denseSvg
      .replace(/ data-edge-canonical-id="[^"]*"/g, "")
      .replaceAll(" krs-edge--interactive", "");
    const { container: root } = render(pane(unaddressed));
    const group = root.querySelector(`.preview-container svg .krs-edge[data-edge-index]`)!;
    const index = group.getAttribute("data-edge-index")!;
    fireEvent.mouseOver(group.querySelector(".krs-edge__hitline")!);
    const dimmed = dimmedBy();
    const all = marks(root);
    const own = all.filter((m) => edgesOfMark(m).includes(index));
    expect(own.length).toBeGreaterThan(0);
    for (const mark of all) expect(dimmed(mark)).toBe(!own.includes(mark));
    expect(injected()).toMatch(/\{opacity:0\.25/);
  });

  it("keeps only the lines of the hovered card lit, not of one with its id in another system", () => {
    const system = (id: string, label: string) => `system ${id} {
  service Api {}
  service Web { Web -> Api "${label}" }
}`;
    const drawn = compile(`${system("Shop", "s")}\n${system("Admin", "a")}`, {
      diagramType: "system",
    });
    if (drawn.diagramType !== "system") throw new Error("not a system diagram");
    for (const [path, own, other] of [
      ["Shop.Api", "s", "a"],
      ["Admin.Api", "a", "s"],
      ["Shop.Web", "s", "a"],
      ["Admin.Web", "a", "s"],
    ]) {
      const { container: root } = render(pane(drawn.svg));
      fireEvent.mouseOver(
        root.querySelector(`.preview-container svg [data-node-path="${path}"] rect`)!,
      );
      const dimmed = dimmedBy();
      const line = (label: string) =>
        root.querySelector(`.preview-container svg .krs-edge[data-edge-label="${label}"]`)!;
      expect([dimmed(line(own)), dimmed(line(other))]).toEqual([false, true]);
      cleanup();
    }
  });

  it("walks the graph: a card moves to that node, a lane to that pair, Back returns", async () => {
    const { container: root } = render(pane());
    await openNode(root, "Identity");
    const user = userEvent.setup();

    await user.click(root.querySelector('.focus-canvas [data-focus-node="Teams"] rect')!);
    expect(title(root)).toBe("Teams");

    const lane = root.querySelector(
      '.focus-canvas [data-focus-from="Teams"][data-focus-to="Identity"] path',
    )!;
    await user.click(lane);
    expect(title(root)).toBe("Teams → Identity & access");

    await user.click(root.querySelector(".focus-canvas__back")!);
    expect(title(root)).toBe("Teams");
    await user.click(root.querySelector(".focus-canvas__back")!);
    expect(title(root)).toBe("Identity & access");
    expect(root.querySelector(".focus-canvas__back")).toBeNull();
  });

  it("closes from Close, Esc and the backdrop", async () => {
    const { container: root } = render(pane());
    const user = userEvent.setup();
    const open = () =>
      click(root, edgeGroup(root, edge.from, edge.to).querySelector(".krs-edge__hitline")!);

    open();
    await user.click(root.querySelector(".focus-canvas__close")!);
    expect(canvas(root)).toBeNull();

    open();
    await user.keyboard("{Escape}");
    expect(canvas(root)).toBeNull();

    open();
    await user.click(canvas(root)!);
    expect(canvas(root)).toBeNull();
  });

  it("gives focus to nothing on close when the pointer opened it", async () => {
    const row = document.createElement("button");
    row.className = "outline-item";
    row.setAttribute("aria-current", "true");
    document.body.appendChild(row);
    const { container: root } = render(pane());
    click(root, edgeGroup(root, edge.from, edge.to).querySelector(".krs-edge__hitline")!);
    await userEvent.setup().click(root.querySelector(".focus-canvas__close")!);
    expect(canvas(root)).toBeNull();
    expect(document.activeElement).toBe(document.body);
    row.remove();
  });

  it("moves the view on a drag, and a drag that ends on a card does not open it", async () => {
    const { container: root } = render(pane());
    await openNode(root, "Identity");
    const body = root.querySelector<HTMLElement>(".focus-canvas__body")!;
    const teams = root.querySelector('.focus-canvas [data-focus-node="Teams"] rect')!;

    // Press, move past the click threshold, release on a card: a pan.
    fireEvent.mouseDown(teams, { button: 0, clientX: 100, clientY: 100 });
    expect(body.hasAttribute("data-panning")).toBe(true);
    fireEvent.mouseMove(teams, { clientX: 160, clientY: 130 });
    // Released inside the canvas, where the overlay keeps the event from
    // bubbling: the pan must still end.
    fireEvent.mouseUp(teams, { clientX: 160, clientY: 130 });
    fireEvent.click(teams);
    expect(title(root)).toBe("Identity & access");
    expect(body.hasAttribute("data-panning")).toBe(false);

    // Press and release in place: a click, which moves to that node.
    fireEvent.mouseDown(teams, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseUp(teams, { clientX: 101, clientY: 100 });
    fireEvent.click(teams);
    expect(title(root)).toBe("Teams");
  });

  it("takes a press on a card's text after a drag that ended outside the drawing", async () => {
    const { container: root } = render(pane());
    await openNode(root, "Identity");
    const body = root.querySelector<HTMLElement>(".focus-canvas__body")!;
    const bar = root.querySelector(".focus-canvas__bar")!;
    fireEvent.mouseDown(body, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(bar, { clientX: 160, clientY: 20 });
    fireEvent.mouseUp(bar, { clientX: 160, clientY: 20 });
    // The browser clicks the common ancestor of the two, not the drawing.
    fireEvent.click(root.querySelector(".focus-canvas__panel")!);
    expect(title(root)).toBe("Identity & access");
    await userEvent
      .setup()
      .click(root.querySelector('.focus-canvas [data-focus-node="Teams"] text')!);
    expect(title(root)).toBe("Teams");
  });

  it("leaves a press on a label to text selection, and does not navigate after one", async () => {
    const { container: root } = render(pane());
    await openNode(root, "Identity");
    const body = root.querySelector<HTMLElement>(".focus-canvas__body")!;
    const label = root.querySelector(
      '.focus-canvas [data-focus-from="Teams"][data-focus-to="Identity"] .focus-canvas__label tspan',
    )!;

    // No pan starts, so nothing prevents the browser from selecting.
    const press = fireEvent.mouseDown(label, { button: 0, clientX: 100, clientY: 100 });
    expect(press).toBe(true); // not default-prevented
    expect(body.hasAttribute("data-panning")).toBe(false);

    // A selection made over the label: its click does not move to the pair.
    const range = document.createRange();
    range.selectNodeContents(label);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    fireEvent.click(label);
    expect(title(root)).toBe("Identity & access");

    // Without a selection, the same click still moves to the pair.
    window.getSelection()!.removeAllRanges();
    fireEvent.click(label);
    expect(title(root)).toBe("Teams → Identity & access");
  });

  it("leaves a press on a card's text to text selection too", async () => {
    const { container: root } = render(pane());
    await openNode(root, "Identity");
    const body = root.querySelector<HTMLElement>(".focus-canvas__body")!;
    const name = root.querySelector('.focus-canvas [data-focus-node="Teams"] text')!;

    expect(fireEvent.mouseDown(name, { button: 0, clientX: 100, clientY: 100 })).toBe(true);
    expect(body.hasAttribute("data-panning")).toBe(false);

    const range = document.createRange();
    range.selectNodeContents(name);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    fireEvent.click(name);
    expect(title(root)).toBe("Identity & access");

    window.getSelection()!.removeAllRanges();
    fireEvent.click(name);
    expect(title(root)).toBe("Teams");
  });

  it("stays open when a drag that began in the canvas ends on the backdrop", async () => {
    const { container: root } = render(pane());
    await openNode(root, "Identity");
    const card = root.querySelector('.focus-canvas [data-focus-node="Teams"] rect')!;
    const backdrop = canvas(root)!;

    fireEvent.mouseDown(card, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(window, { clientX: 400, clientY: 100 });
    fireEvent.mouseUp(window, { clientX: 400, clientY: 100 });
    // The browser sends the click to the common ancestor: the backdrop.
    fireEvent.click(backdrop);
    expect(canvas(root)).not.toBeNull();

    // A press and release on the backdrop itself still closes it.
    fireEvent.mouseDown(backdrop, { button: 0 });
    fireEvent.click(backdrop);
    expect(canvas(root)).toBeNull();
  });

  it("leaves Esc in a text field to that field", () => {
    const { container: root } = render(
      <>
        <textarea aria-label="editor" />
        {pane()}
      </>,
    );
    click(root, edgeGroup(root, edge.from, edge.to).querySelector(".krs-edge__hitline")!);
    fireEvent.keyDown(root.querySelector("textarea")!, { key: "Escape" });
    expect(canvas(root)).not.toBeNull();
  });

  it("keeps the pill and the copied cards out of queries for cards", async () => {
    const { container: root } = render(pane());
    await openNode(root, "Identity");
    // Only the main canvas answers to a card id; the copies and the pill do not.
    expect(root.querySelectorAll('[data-node-id="Identity"]')).toHaveLength(1);
    expect(root.querySelectorAll('[data-node-id="Teams"]')).toHaveLength(1);
  });

  it("keeps a press on the canvas from reaching the diagram under it", async () => {
    const { container: root } = render(pane());
    click(root, edgeGroup(root, edge.from, edge.to).querySelector(".krs-edge__hitline")!);
    // A click on a card in the focus canvas refocuses; it does not drill down
    // or open the node detail panel underneath.
    await userEvent
      .setup()
      .click(root.querySelector('.focus-canvas [data-focus-node="Identity"] rect')!);
    expect(title(root)).toBe("Identity & access");
    expect(root.querySelector(".node-detail-panel")).toBeNull();
  });

  it("follows the diagram, and closes when an edit removes what it shows", () => {
    const { container: root, rerender } = render(pane());
    click(root, edgeGroup(root, edge.from, edge.to).querySelector(".krs-edge__hitline")!);

    const relabelled = compile(dense.replace(edge.label, "authorizes requests"), {
      viewPath: ["Umami", "UmamiApp"],
    }).svg;
    act(() => rerender(pane(relabelled)));
    expect(laneText(root.querySelector(".focus-canvas .focus-canvas__lane"))).toBe(
      "authorizes requests",
    );

    const without = compile(dense.replace(`-> Identity "${edge.label}"`, ""), {
      viewPath: ["Umami", "UmamiApp"],
    }).svg;
    expect(without).not.toContain('data-edge-from="Analytics" data-edge-to="Identity"');
    act(() => rerender(pane(without)));
    expect(canvas(root)).toBeNull();
  });

  it("draws every edge the pill counts, an edge to a database included", async () => {
    const example = readFileSync(
      resolve(__dirname, "../../../../../examples/en/feature-samples/boundary-clusters.krs"),
      "utf8",
    );
    const { container: root } = render(pane(compile(example).svg));
    const card = root.querySelector(`.preview-container svg [data-node-id="Checkout"] rect`)!;
    fireEvent.mouseOver(card);
    const count = Number(/(\d+)$/.exec(root.querySelector(".node-focus-pill")!.textContent!)![1]);
    await userEvent.setup().click(root.querySelector(".node-focus-pill")!);
    const lanes = [...root.querySelectorAll(".focus-canvas .focus-canvas__lane")];
    expect(lanes).toHaveLength(count);
    expect(lanes.map((l) => l.getAttribute("data-focus-to"))).toContain("OrderDB");
  });

  it("leaves an aggregated edge to its detail panel", () => {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg">` +
      `<g data-node-id="A"><rect x="0" y="0" width="100" height="40"/><text>A</text></g>` +
      `<g data-node-id="B"><rect x="200" y="0" width="100" height="40"/><text>B</text></g>` +
      `<g class="krs-edge" data-edge-from="A" data-edge-to="B"><path d="M 100 20 L 200 20" stroke="#999"/>` +
      `<g data-domain-edges='[{"fromDomainId":"A","fromDomainLabel":"A","toDomainId":"B","toDomainLabel":"B"}]'><text>1 domain edge</text></g></g>` +
      `</svg>`;
    const { container: root } = render(pane(svg));
    click(root, root.querySelector(".krs-edge path")!);
    expect(canvas(root)).toBeNull();
  });

  it("opens on an edge that has no canonical id, from its hit-line (#2632)", () => {
    // Two edges on the base `A->B` with no #<id>: the canonical-id pass clears
    // both, so neither is addressable. A reader can still follow either.
    const svg = compile(`
system S {
  service A {}
  service B {}
  A -> B "reads"
  A -> B "writes"
}
`).svg;
    const { container: root } = render(pane(svg));
    const group = edgeGroup(root, "A", "B");
    expect(group.hasAttribute("data-edge-canonical-id")).toBe(false);
    click(root, group.querySelector(".krs-edge__hitline")!);
    expect(canvas(root)).not.toBeNull();
    expect(title(root)).toBe("A → B");
  });
});

describe("keyboard and touch routes into the focus canvas (#3057)", () => {
  const relations = (id: string) => {
    const { incoming, outgoing } = edgesOf(source, id);
    return incoming.length + outgoing.length;
  };

  /** The pane under a command registry, with a handle on the registry. */
  function paneWithCommands(
    highlightedNodeId: string | null,
    highlightedNodePath: string | null = null,
  ) {
    let registry!: ReturnType<typeof useCommandRegistry>;
    function Probe() {
      registry = useCommandRegistry();
      return null;
    }
    const result = render(
      <CommandProvider>
        <Probe />
        <PreviewPane
          svg={denseSvg}
          diagnostics={[]}
          nodeMetadata={new Map([["Identity", identityMetadata]])}
          highlightedNodeId={highlightedNodeId}
          highlightedNodePath={highlightedNodePath}
        />
      </CommandProvider>,
    );
    const run = () =>
      act(() =>
        registry
          .getCommands()
          .find((c) => c.id === "view.showRelations")!
          .run(),
      );
    return { ...result, registry: () => registry, run };
  }

  const identityMetadata: NodeMetadata = {
    kind: "domain",
    label: "Identity & access",
    description: "",
    links: [],
    tags: [],
    annotations: [],
    hasChildren: true,
  };

  it("stays on its node when a new card takes the node's key (#4383)", async () => {
    const model = (user: string) => `system Shop {
  ${user}
  service A { domain Common { Common -> A1 "inA" } domain A1 {} }
  service B { domain Common { Common -> B1 "inB" } domain B1 {} }
}`;
    const optionsOf = (expanded: string[]) => ({
      expandedContainers: new Set(expanded),
      interactive: true,
      nodeControls: true,
    });
    const svgOf = (expanded: string[], user = "") => compile(model(user), optionsOf(expanded)).svg;
    const lanes = (root: HTMLElement) =>
      [...root.querySelectorAll(".focus-canvas__lane")].map(laneText);
    const inB = (root: HTMLElement) =>
      root.querySelector('.preview-container svg [data-node-path="Shop.B.Common"]')!;

    // The canvas: `Common` is B's domain until A is expanded too.
    const { container: root, rerender } = render(pane(svgOf(["B"])));
    fireEvent.mouseOver(inB(root).querySelector("rect")!);
    await userEvent.setup().click(root.querySelector(".node-focus-pill")!);
    expect(lanes(root)).toEqual(["inB"]);
    rerender(pane(svgOf(["A", "B"])));
    expect(lanes(root)).toEqual(["inB"]);
    // A user with the id is another card: the domain is still the one shown.
    rerender(pane(svgOf(["B"], "user Common {}")));
    expect(lanes(root)).toEqual(["inB"]);
    // The domain is gone, and the user with its id does not stand in for it.
    rerender(pane(svgOf([], "user Common {}")));
    expect(canvas(root)).toBeNull();
    cleanup();

    // The panel's Relations button.
    const withPanel = (expanded: string[]) => paneWithDetails(model(""), optionsOf(expanded));
    const panel = render(withPanel(["B"]));
    click(panel.container, inB(panel.container).querySelector("rect")!);
    panel.rerender(withPanel(["A", "B"]));
    const button = [...panel.container.querySelectorAll(".node-detail-panel button")].find((b) =>
      b.textContent?.startsWith("⇄ Relations"),
    );
    await userEvent.setup().click(button!);
    expect(lanes(panel.container)).toEqual(["inB"]);
  });

  const relationsButton = (root: HTMLElement) =>
    [...root.querySelectorAll(".node-detail-panel button")].find((b) =>
      b.textContent?.startsWith("⇄ Relations"),
    );

  it("offers Relations for a card with the id of one in another system (#4383)", async () => {
    const model = `system Shop {
  service Api { label "Shop's" }
  service Web { Web -> Api "s" }
}
system Admin {
  service Api { label "Admin's" }
  service Ops { Ops -> Api "a" }
}`;
    // Each has its own line only (#4411).
    for (const [path, name, own] of [
      ["Shop.Api", "Shop's", "s"],
      ["Admin.Api", "Admin's", "a"],
    ]) {
      const { container: root } = render(paneWithDetails(model));
      const card = root.querySelector(`.preview-container svg [data-node-path="${path}"] rect`)!;
      click(root, card);
      expect(relationsButton(root)?.textContent).toBe("⇄ Relations 1");
      await userEvent.setup().click(relationsButton(root)!);
      expect(title(root)).toBe(name);
      expect([...root.querySelectorAll(".focus-canvas__lane")].map(laneText)).toEqual([own]);
      cleanup();
    }
  });

  it("gives focus to the Outline after Relations was opened with a key from a clicked panel", async () => {
    const details = paneWithDetails(`service Order {}
service Web { Web -> Order "buys" }`);
    const { container: root } = render(
      <>
        <button type="button" className="outline-item" aria-current="true">
          Order
        </button>
        {details}
      </>,
    );
    const user = userEvent.setup();
    click(root, root.querySelector('.preview-container svg [data-node-path="Order"] rect')!);
    (relationsButton(root) as HTMLElement).focus();
    await user.keyboard("{Enter}");
    expect(canvas(root)).not.toBeNull();
    await user.keyboard("{Escape}");
    expect(canvas(root)).toBeNull();
    expect(document.activeElement).toBe(root.querySelector(".outline-item"));
  });

  it("shows a line between two systems in the Relations of both its cards", async () => {
    const model = `system Shop {
  service Web { Web -> Admin.Api "calls" }
}
system Admin {
  service Api {}
}`;
    for (const path of ["Shop.Web", "Admin.Api"]) {
      const { container: root } = render(paneWithDetails(model));
      click(root, root.querySelector(`.preview-container svg [data-node-path="${path}"] rect`)!);
      expect(relationsButton(root)?.textContent).toBe("⇄ Relations 1");
      await userEvent.setup().click(relationsButton(root)!);
      expect([...root.querySelectorAll(".focus-canvas__lane")].map(laneText)).toEqual(["calls"]);
      const cards = [...root.querySelectorAll(".focus-canvas [data-focus-node]")];
      expect(cards).toHaveLength(2);
      cleanup();
    }
  });

  it("stays on its node when the system is renamed or wrapped around it (#4383)", async () => {
    const services = `service Order {}
  service Web { Web -> Order "buys" }`;
    const { container: root, rerender } = render(paneWithDetails(services));
    await openNode(root, "Order");
    for (const id of ["Shop", "Shops"]) {
      rerender(paneWithDetails(`system ${id} {\n${services}\n}`));
      expect(title(root)).toBe("Order");
      expect(root.querySelectorAll(".focus-canvas__lane")).toHaveLength(1);
    }
  });

  it.each([
    ["keeps the user with its id", "user Common {}"],
    ["removes the user with its id", ""],
  ])("follows its node through a rename of the system that %s (#4383)", async (_, user) => {
    const drawn = (system: string, first: string) => {
      const result = compile(
        `system ${system} {
  ${first}
  service B { domain Common { Common -> B1 "inB" } domain B1 {} }
}`,
        { diagramType: "system", expandedContainers: new Set(["B"]) },
      );
      if (result.diagramType !== "system") throw new Error("not a system diagram");
      return result;
    };
    const element = ({
      svg,
      nodeMetadata,
      nodeMetadataByPath,
      systems,
    }: ReturnType<typeof drawn>) => (
      <PreviewPane
        svg={svg}
        diagnostics={[]}
        nodeMetadata={nodeMetadata}
        nodeMetadataByPath={nodeMetadataByPath}
        systemIds={new Set(systems.map(({ id }) => id))}
      />
    );
    const card = (root: HTMLElement) =>
      root.querySelector('.preview-container svg [data-node-path="Shop.B.Common"] rect')!;
    const lanes = (root: HTMLElement) =>
      [...root.querySelectorAll(".focus-canvas__lane")].map(laneText);
    const was = element(drawn("Shop", "user Common {}"));
    const now = element(drawn("Store", user));

    const { container: root, rerender } = render(was);
    fireEvent.mouseOver(card(root));
    await userEvent.setup().click(root.querySelector(".node-focus-pill")!);
    rerender(now);
    expect(lanes(root)).toEqual(["inB"]);
    cleanup();

    const panel = render(was);
    click(panel.container, card(panel.container));
    const before = panel.container.querySelector(".node-detail-panel")!.textContent;
    panel.rerender(now);
    // The panel still describes the domain, not the user with its id.
    expect(panel.container.querySelector(".node-detail-panel")!.textContent).toBe(before);
    await userEvent.setup().click(relationsButton(panel.container)!);
    expect(lanes(panel.container)).toEqual(["inB"]);
  });

  describe("after the diagram is redrawn (#4383)", () => {
    const previewOf = (model: string, { expanded = [] as string[], diagram = "root" } = {}) => {
      const result = compile(model, {
        diagramType: "system",
        expandedContainers: new Set(expanded),
        interactive: true,
        nodeControls: true,
      });
      if (result.diagramType !== "system") throw new Error("not a system diagram");
      return (
        <PreviewPane
          svg={result.svg}
          diagnostics={[]}
          diagramKey={diagram}
          nodeMetadata={result.nodeMetadata}
          nodeMetadataByPath={result.nodeMetadataByPath}
          systemIds={new Set(result.systems.map(({ id }) => id))}
        />
      );
    };
    const cardAt = (root: HTMLElement, path: string) =>
      root.querySelector(`.preview-container svg [data-node-path="${path}"] rect`)!;
    const openPanel = (root: HTMLElement, path: string) => {
      const id = path.split(".").at(-1)!;
      const card = cardAt(root, path).closest("[data-node-id]")!;
      click(root, card.querySelector(`[data-info-button="${id}"]`) ?? cardAt(root, path));
      expect(root.querySelector(".node-detail-panel")).not.toBeNull();
    };
    const panel = (root: HTMLElement) => root.querySelector(".node-detail-panel");
    const shop = (id: string) => `system ${id} {
  service Api { label "Shop's" }
  service Web { Web -> Api "s" }
}`;
    const admin = `system Admin {
  service Api { label "Admin's" }
  service Ops { Ops -> Api "a" }
}`;

    it("stays on a node of a renamed system when another system gets one of its id", async () => {
      const edits = [shop("Store"), `${shop("Store")}\n${admin}`];
      const { container: root, rerender } = render(previewOf(shop("Shop")));
      openPanel(root, "Shop.Api");
      for (const edit of edits) rerender(previewOf(edit));
      expect(panel(root)?.textContent).toContain("Shop's");
      expect(relationsButton(root)).toBeDefined();
      cleanup();

      const second = render(previewOf(shop("Shop")));
      fireEvent.mouseOver(cardAt(second.container, "Shop.Api"));
      await userEvent.setup().click(second.container.querySelector(".node-focus-pill")!);
      for (const edit of edits) second.rerender(previewOf(edit));
      expect(canvas(second.container)).not.toBeNull();
      expect(title(second.container)).toBe("Shop's");
    });

    it("follows a rename of a system that has a service of its id, with a domain like the node", () => {
      const model = (id: string) => `system ${id} {
  user Api {}
  service Shop { domain Api {} }
}`;
      const { container: root, rerender } = render(
        previewOf(model("Shop"), { expanded: ["Shop"] }),
      );
      openPanel(root, "Shop.Api");
      const was = panel(root)!.textContent;
      rerender(previewOf(model("Store"), { expanded: ["Shop"] }));
      expect(panel(root)?.textContent).toBe(was);
    });

    const inPlace = `system Shop {
  service B { domain Common {} }
  service W { W -> B "w" }
}`;
    it("keeps the panel of a service that is expanded in place, without Relations", () => {
      const { container: root, rerender } = render(previewOf(inPlace));
      openPanel(root, "Shop.B");
      expect(relationsButton(root)).toBeDefined();
      rerender(previewOf(inPlace, { expanded: ["B"] }));
      expect(panel(root)).not.toBeNull();
      expect(relationsButton(root)).toBeUndefined();
      rerender(previewOf(inPlace));
      expect(relationsButton(root)).toBeDefined();
    });

    it("closes when a node outside a system is replaced by another", async () => {
      const model = (id: string) => `service ${id} { label "L-${id}" }
service Web { Web -> ${id} "x" }`;
      const { container: root, rerender } = render(previewOf(model("Api")));
      openPanel(root, "Api");
      rerender(previewOf(model("New")));
      expect(panel(root)).toBeNull();
      cleanup();

      const second = render(previewOf(model("Api")));
      fireEvent.mouseOver(cardAt(second.container, "Api"));
      await userEvent.setup().click(second.container.querySelector(".node-focus-pill")!);
      expect(canvas(second.container)).not.toBeNull();
      second.rerender(previewOf(model("New")));
      expect(canvas(second.container)).toBeNull();
    });

    it("keeps the panel of an expanded service when its system is renamed or wrapped around it", () => {
      const services = `service B { domain Common {} }
service W { W -> B "w" }`;
      const { container: root, rerender } = render(previewOf(services));
      openPanel(root, "B");
      rerender(previewOf(services, { expanded: ["B"] }));
      for (const id of ["Shop", "Store"]) {
        rerender(previewOf(`system ${id} {\n${services}\n}`, { expanded: ["B"] }));
        expect(panel(root)).not.toBeNull();
      }
    });

    it.each([
      ["is there already", `system Admin { service Ops {} }`],
      ["comes with it", ""],
    ])("closes when its node goes and another system, which %s, gets its id", async (_, other) => {
      const was = previewOf(`${shop("Shop")}\n${other}`);
      const now = previewOf(`system Shop { service Web {} }\n${admin}`);
      const { container: root, rerender } = render(was);
      openPanel(root, "Shop.Api");
      rerender(now);
      expect(panel(root)).toBeNull();
      cleanup();

      const second = render(was);
      fireEvent.mouseOver(cardAt(second.container, "Shop.Api"));
      await userEvent.setup().click(second.container.querySelector(".node-focus-pill")!);
      expect(canvas(second.container)).not.toBeNull();
      second.rerender(now);
      expect(canvas(second.container)).toBeNull();
    });

    it.each([
      ["another domain is added", (body: string) => `service Top {${body}\n domain In3 {} }`],
      ["a system is put around it", (body: string) => `system Shop { service Top {${body} } }`],
    ])("stays open on the level of a service outside a system when %s", async (_, edit) => {
      const body = `
  domain In { label "inside" In -> In2 "goes" }
  domain In2 {}`;
      const level = (model: string) => {
        const result = compile(model, {
          diagramType: "system",
          viewPath: ["Top"],
          interactive: true,
          nodeControls: true,
        });
        if (result.diagramType !== "system") throw new Error("not a system diagram");
        return (
          <PreviewPane
            svg={result.svg}
            diagnostics={[]}
            viewPath={["Top"]}
            diagramKey="Top"
            nodeMetadata={result.nodeMetadata}
            nodeMetadataByPath={result.nodeMetadataByPath}
            systemIds={new Set(result.systems.map(({ id }) => id))}
          />
        );
      };
      const { container: root, rerender } = render(level(`service Top {${body} }`));
      openPanel(root, "Top.In");
      rerender(level(edit(body)));
      expect(panel(root)?.textContent).toContain("inside");
      await userEvent.setup().click(relationsButton(root)!);
      expect(title(root)).toBe("inside");
      rerender(level(`service Top {${body} }`));
      expect(title(root)).toBe("inside");
    });

    it("stays on a service outside a system when a system takes its id, and when that goes (#4357)", async () => {
      const service = `service Web { label "outside" Web -> Api "s" }\nservice Api {}`;
      const taken = `system Web { service Ops {} }\n${service}`;
      const { container: root, rerender } = render(previewOf(service));
      openPanel(root, "Web");
      for (const edit of [taken, service]) {
        rerender(previewOf(edit));
        expect(panel(root)?.textContent).toContain("outside");
      }
      cleanup();

      const second = render(previewOf(service));
      fireEvent.mouseOver(cardAt(second.container, "Web"));
      await userEvent.setup().click(second.container.querySelector(".node-focus-pill")!);
      for (const edit of [taken, service]) {
        second.rerender(previewOf(edit));
        expect(title(second.container)).toBe("outside");
      }
    });

    it("does not move to a node of that system that has the path the domain had (#4357)", async () => {
      const service = `service Web {
  domain A { label "mine" A -> B "s" }
  domain B {}
}`;
      const theirs = `${service}\nsystem Web {
  service A { label "theirs" A -> C "s" }
  service C {}
}`;
      const { container: root, rerender } = render(previewOf(service, { expanded: ["Web"] }));
      openPanel(root, "Web.A");
      rerender(previewOf(theirs));
      expect(panel(root)).toBeNull();
      cleanup();

      const second = render(previewOf(service, { expanded: ["Web"] }));
      fireEvent.mouseOver(cardAt(second.container, "Web.A"));
      await userEvent.setup().click(second.container.querySelector(".node-focus-pill")!);
      expect(title(second.container)).toBe("mine");
      second.rerender(previewOf(theirs));
      expect(canvas(second.container)).toBeNull();
    });

    // On the page of `service Web`, whose domain `A` calls `Old.A`: both paths are drawn.
    it("follows a system that is renamed to the id of a service outside it (#4357)", () => {
      const before = { paths: new Set(["Web.A", "Old.A"]), systems: new Set(["Old"]) };
      const now = {
        paths: new Set(["__unassigned__.Web.A", "Web.A"]),
        systems: new Set(["Web"]),
      };
      expect(pathNow("Old.A", now, before)).toBe("Web.A");
      expect(pathNow("Web.A", now, before)).toBe("__unassigned__.Web.A");
      // The other way, and a system that goes away with its node.
      expect(pathNow("Web.A", before, now)).toBe("Old.A");
      const left = { paths: new Set(["Web.A"]), systems: new Set<string>() };
      expect(pathNow("Web.A", left, now)).toBeNull();
    });

    it("closes when one system is renamed and another taken away, and either node may be its own", () => {
      const nodes = (label: string) => `service Api { label "${label}" }`;
      const { container: root, rerender } = render(
        previewOf(`system New { ${nodes("one")} }\nsystem New2 { ${nodes("two")} }`),
      );
      openPanel(root, "New2.Api");
      rerender(previewOf(`system T { ${nodes("one")} }\n${nodes("two")}`));
      expect(panel(root)).toBeNull();
    });

    it("closes when its system goes and one that was there gets its id", () => {
      const ops = `system Admin { service Ops {} }`;
      const { container: root, rerender } = render(previewOf(`${shop("Shop")}\n${ops}`));
      openPanel(root, "Shop.Api");
      rerender(previewOf(admin));
      expect(panel(root)).toBeNull();
    });

    it("does not open again, on that node or on another of its id, once its node is gone", () => {
      const model = `service B { domain Common {} }
service C { domain Common {} }`;
      const { container: root, rerender } = render(previewOf(model, { expanded: ["B"] }));
      openPanel(root, "B.Common");
      rerender(previewOf(model));
      expect(panel(root)).toBeNull();
      rerender(previewOf(model, { expanded: ["C"] }));
      expect(panel(root)).toBeNull();
      rerender(previewOf(model, { expanded: ["B"] }));
      expect(panel(root)).toBeNull();
    });

    it("closes the panel and Relations when the pane moves to another diagram", async () => {
      const { container: root, rerender } = render(previewOf(shop("Shop"), { diagram: "a" }));
      openPanel(root, "Shop.Api");
      rerender(previewOf(admin, { diagram: "b" }));
      expect(panel(root)).toBeNull();
      cleanup();

      const second = render(previewOf(shop("Shop"), { diagram: "a" }));
      fireEvent.mouseOver(cardAt(second.container, "Shop.Api"));
      await userEvent.setup().click(second.container.querySelector(".node-focus-pill")!);
      expect(canvas(second.container)).not.toBeNull();
      second.rerender(previewOf(admin, { diagram: "b" }));
      expect(canvas(second.container)).toBeNull();
    });
  });

  const service = (id: string, common: boolean) =>
    `service ${id} {
  domain Of${id} {}
  ${common ? `domain Common { Common -> Of${id} "in${id}" }` : ""}
}`;
  const systems = (api: string) => `system Shop {
  ${api}
  service Web {}
}
system Admin {
  service Api {}
  service Ops { Ops -> Api "a" }
}`;
  const top = `service W { W -> Common "w" }`;
  it.each([
    [
      "a domain of another service",
      ["A", "B"],
      "A.Common",
      [service("A", true), service("B", true)].join("\n"),
      [service("A", false), service("B", true)].join("\n"),
    ],
    [
      "a service of another system",
      [],
      "Shop.Api",
      systems(`service Api { Api -> Web "s" }`),
      systems(""),
    ],
    [
      "a domain with the id of a top-level service",
      ["B"],
      "Common",
      ["service Common {}", top, service("B", true)].join("\n"),
      ["service W {}", service("B", true)].join("\n"),
    ],
  ])("does not move from a removed node to %s (#4383)", async (_, expanded, path, was, now) => {
    const svgOf = (model: string) => compile(model, { expandedContainers: new Set(expanded) }).svg;
    const card = (root: HTMLElement) =>
      root.querySelector(`.preview-container svg [data-node-path="${path}"] rect`)!;

    const { container: root, rerender } = render(pane(svgOf(was)));
    fireEvent.mouseOver(card(root));
    await userEvent.setup().click(root.querySelector(".node-focus-pill")!);
    expect(canvas(root)).not.toBeNull();
    rerender(pane(svgOf(now)));
    expect(canvas(root)).toBeNull();
    cleanup();

    const withPanel = (model: string) =>
      paneWithDetails(model, { expandedContainers: new Set(expanded) });
    const panel = render(withPanel(was));
    click(panel.container, card(panel.container));
    expect(relationsButton(panel.container)).toBeDefined();
    panel.rerender(withPanel(now));
    expect(panel.container.querySelector(".node-detail-panel")).toBeNull();
  });

  it("offers Relations in the node detail panel, which a tap opens", async () => {
    // The app draws each card's ⓘ (`nodeControls`); a tap on it opens the panel.
    const withControls = compile(dense, {
      viewPath: ["Umami", "UmamiApp"],
      interactive: true,
      nodeControls: true,
    }).svg;
    const { container: root } = render(
      <PreviewPane
        svg={withControls}
        diagnostics={[]}
        nodeMetadata={new Map([["Identity", identityMetadata]])}
        nodeMetadataByPath={new Map([["Umami.UmamiApp.Identity", identityMetadata]])}
      />,
    );
    // ⓘ opens the panel (a tap is a click without movement).
    const info = root.querySelector('.preview-container svg [data-info-button="Identity"]');
    expect(info).not.toBeNull();
    click(root, info!);
    const button = [...root.querySelectorAll(".node-detail-panel button")].find((b) =>
      b.textContent?.startsWith("⇄ Relations"),
    );
    expect(button?.textContent).toBe(`⇄ Relations ${relations("Identity")}`);

    await userEvent.setup().click(button!);
    expect(title(root)).toBe("Identity & access");
    expect(root.querySelectorAll(".focus-canvas .focus-canvas__lane")).toHaveLength(
      relations("Identity"),
    );
    // The panel gave way to the canvas.
    expect(root.querySelector(".node-detail-panel")).toBeNull();
  });

  // A ghost names its node by `data-source-node-path` (#2935).
  it("offers a ghost's Relations, and closes on another domain with its id (#4383)", async () => {
    const tree = (bill: string) =>
      paneWithDetails(
        `system Shop {
  service Sales { domain Order { Order -> Shop.${bill}.Card "charge" } }
  service ${bill} { domain Card { description "Takes cards" } }
}`,
        { viewPath: ["Shop", "Sales"] },
      );
    const lanes = () => [...root.querySelectorAll(".focus-canvas__lane")].map(laneText);
    const { container: root, rerender } = render(tree("Bill"));
    click(root, root.querySelector('[data-source-node-path="Shop.Bill.Card"] rect')!);
    expect(root.querySelector(".node-detail-panel")?.textContent).toContain("Takes cards");
    expect(relationsButton(root)?.textContent).toBe("⇄ Relations 1");
    await userEvent.setup().click(relationsButton(root)!);
    expect(lanes()).toEqual(["charge"]);
    // The domain of another service is another node, though its card has the same key.
    rerender(tree("Till"));
    expect(canvas(root)).toBeNull();
  });

  // `Card` is on the left as a caller of the domain, and on the right as called by the service.
  it("tells the two ghosts of one node apart by their keys (#4383)", async () => {
    const model = `system Shop {
  service Sales { domain Order {} Sales -> Shop.Bill.Card "charge" }
  service Bill { domain Card { description "Takes cards" Card -> Shop.Sales.Order "paid" } }
}`;
    const { container: root } = render(paneWithDetails(model, { viewPath: ["Shop", "Sales"] }));
    const lanes = () => [...root.querySelectorAll(".focus-canvas__lane")].map(laneText);
    expect(root.querySelectorAll('[data-source-node-path="Shop.Bill.Card"]')).toHaveLength(2);
    const caller = root.querySelector('.preview-container svg [data-node-id="Card"] rect')!;
    click(root, caller);
    expect(relationsButton(root)?.textContent).toBe("⇄ Relations 1");
    await userEvent.setup().click(relationsButton(root)!);
    expect(lanes()).toEqual(["paid"]);
    await userEvent.setup().keyboard("{Escape}");
    click(root, edgeGroup(root, "Card", "Order").querySelector(".krs-edge__hitline")!);
    expect(lanes()).toEqual(["paid"]);
  });

  it("stays on its ghost of the two when the keys change (#4383)", async () => {
    const tree = (extra: string) =>
      paneWithDetails(
        `system Shop {
  service Sales { domain Order {} ${extra} Order -> Shop.Bill.Card "ask" Sales -> Shop.Bill.Card "charge" }
  service Bill { domain Card { description "Takes cards" Card -> Shop.Sales.Order "paid" } }
}`,
        { viewPath: ["Shop", "Sales"] },
      );
    const ghosts = (root: HTMLElement) => [
      ...root.querySelectorAll('.preview-container svg [data-source-node-path="Shop.Bill.Card"]'),
    ];
    const keys = (root: HTMLElement) => ghosts(root).map((g) => g.getAttribute("data-node-id"));
    for (const i of [0, 1]) {
      const { container: root, rerender } = render(tree(""));
      const before = keys(root);
      expect(before).toHaveLength(2);
      click(root, ghosts(root)[i].querySelector("rect")!);
      const was = relationsButton(root)?.textContent;
      // A domain takes each of the keys.
      rerender(tree(before.map((key) => `domain "${key}" {}`).join(" ")));
      expect(keys(root).filter((key) => before.includes(key))).toEqual([]);
      expect(relationsButton(root)?.textContent).toBe(was);
      cleanup();
    }
  });

  it("stays on its ghost of the two when that gets its first line out (#4383)", async () => {
    const tree = (paid: string) =>
      paneWithDetails(
        `system Shop {
  service Sales { domain Order { Order -> Shop.Bill.Card "ask" } Sales -> Shop.Bill.Card "charge" }
  service Bill { domain Card { description "Takes cards" ${paid} } }
}`,
        { viewPath: ["Shop", "Sales"] },
      );
    const { container: root, rerender } = render(tree(""));
    expect(root.querySelectorAll('[data-source-node-path="Shop.Bill.Card"]')).toHaveLength(2);
    click(root, root.querySelector('.preview-container svg [data-node-id="Card"] rect')!);
    expect(relationsButton(root)?.textContent).toBe("⇄ Relations 1");
    rerender(tree('Card -> Shop.Sales.Order "paid"'));
    expect(relationsButton(root)?.textContent).toBe("⇄ Relations 2");
    await userEvent.setup().click(relationsButton(root)!);
    rerender(tree(""));
    rerender(tree('Card -> Shop.Sales.Order "paid"'));
    expect([...root.querySelectorAll(".focus-canvas__lane")].map(laneText).sort()).toEqual([
      "ask",
      "paid",
    ]);
  });

  it("keeps Relations in the panel when the system around the node goes away (#4383)", () => {
    const services = `service Order {}\nservice Web { Web -> Order "buys" }`;
    const { container: root, rerender } = render(paneWithDetails(`system S { ${services} }`));
    click(root, root.querySelector('.preview-container svg [data-node-path="S.Order"] rect')!);
    rerender(paneWithDetails(services));
    expect(relationsButton(root)?.textContent).toBe("⇄ Relations 1");
  });

  it("closes the panel and Relations of a domain when another service replaces its own (#4383)", async () => {
    const tree = (id: string) =>
      paneWithDetails(`service ${id} { domain Item { Item -> Other "x" } domain Other {} }`, {
        expandedContainers: new Set(["Sales", "Billing"]),
      });
    const { container: root, rerender } = render(tree("Sales"));
    const item = root.querySelector('.preview-container svg [data-node-path="Sales.Item"] rect')!;
    click(root, item);
    expect(relationsButton(root)).toBeDefined();
    rerender(tree("Billing"));
    expect(root.querySelector('[data-node-path="Billing.Item"]')).not.toBeNull();
    expect(root.querySelector(".node-detail-panel")).toBeNull();
    cleanup();

    const second = render(tree("Sales"));
    fireEvent.mouseOver(second.container.querySelector('[data-node-path="Sales.Item"] rect')!);
    await userEvent.setup().click(second.container.querySelector(".node-focus-pill")!);
    expect(canvas(second.container)).not.toBeNull();
    second.rerender(tree("Billing"));
    expect(canvas(second.container)).toBeNull();
  });

  describe("in a compare (#4383)", () => {
    const shop = (api: string, id = "Shop") => `system ${id} {
  ${api}
  service Web { Web -> Api "s" }
}`;
    const API = `service Api { label "Shop's" }`;
    const comparedPane = async (before: string, after: string, expanded: string[] = []) => {
      const fs = new InMemoryFileSystemProvider();
      await fs.writeFile("/p/before.krs", before);
      await fs.writeFile("/p/index.krs", after);
      const options = {
        expandedContainers: new Set(expanded),
        interactive: true,
        nodeControls: true,
      };
      const result = await compileProject("/p/index.krs", fs, {
        diagramType: "system",
        ...options,
      });
      if (result.diagramType !== "system") throw new Error("expected the system view");
      const entries = { beforeEntryPath: "/p/before.krs", afterEntryPath: "/p/index.krs" };
      const { svg } = await compileSystemDiff({ ...entries, fs, ...options });
      return (
        <PreviewPane
          svg={svg}
          diagnostics={[]}
          nodeMetadata={result.nodeMetadata}
          nodeMetadataByPath={result.nodeMetadataByPath}
          systemIds={new Set(result.systems.map(({ id }) => id))}
        />
      );
    };
    const panelText = (root: HTMLElement) => root.querySelector(".node-detail-panel")?.textContent;
    const openApi = (root: HTMLElement) =>
      click(root, root.querySelector('.preview-container svg [data-node-path="Shop.Api"] rect')!);

    it("follows the panel's node when its system is renamed", async () => {
      const before = shop(API);
      const { container: root, rerender } = render(await comparedPane(before, before));
      openApi(root);
      expect(panelText(root)).toContain("Shop's");
      rerender(await comparedPane(before, shop(API, "Store")));
      expect(panelText(root)).toContain("Shop's");
    });

    it("closes the panel for good when its node is drawn as removed", async () => {
      const before = shop(API);
      const { container: root, rerender } = render(await comparedPane(before, before));
      openApi(root);
      rerender(await comparedPane(before, shop("")));
      expect(panelText(root)).toBeUndefined();
      rerender(await comparedPane(before, before));
      expect(panelText(root)).toBeUndefined();
    });

    it("keeps Relations on its node, not on the removed one at its old path, when a system is put around it", async () => {
      const nodes = (label: string) => `service Api { label "${label}" }
service Web { Web -> Api "s" }`;
      const compared = (after: string) => comparedPane(nodes("Old"), after);
      const { container: root, rerender } = render(await compared(nodes("New")));
      click(root, root.querySelector('.preview-container svg [data-node-path="Api"] rect')!);
      await userEvent.setup().click(relationsButton(root)!);
      expect(title(root)).toBe("New");
      for (const id of ["Shop", "Store"]) {
        rerender(await compared(`system ${id} { ${nodes("New")} }`));
        expect(root.querySelector('[data-node-path="Api"][data-diff-state="removed"]')).not.toBe(
          null,
        );
        expect(title(root)).toBe("New");
      }
      rerender(await compared(nodes("New")));
      expect(title(root)).toBe("New");
      // Gone from the model, it is still drawn as removed.
      rerender(await compared("service Web {}"));
      expect(title(root)).toBe("Old");
    });

    it("offers Relations for a card with the id of a removed one in another system", async () => {
      const admin = `system Admin { service Api {} service Ops { Ops -> Api "a" } }`;
      const model = (api: string) => `system Shop { ${api} service Web {} }\n${admin}`;
      const tree = await comparedPane(model("service Api {}"), model(""));
      const { container: root } = render(tree);
      click(root, root.querySelector('.preview-container svg [data-node-path="Admin.Api"] rect')!);
      expect(relationsButton(root)?.textContent).toBe("⇄ Relations 1");
    });

    it("offers no Relations of a removed node whose place an expanded service took", async () => {
      const before = shop("user Api {}");
      const after = shop('service Api { description "d" domain D {} }');
      const { container: root, rerender } = render(await comparedPane(before, after));
      const cards = root.querySelectorAll('.preview-container svg [data-node-path="Shop.Api"]');
      const live = [...cards].find((g) => g.getAttribute("data-diff-state") !== "removed")!;
      click(root, live.querySelector("[data-info-button]")!);
      expect(panelText(root)).toBeDefined();
      rerender(await comparedPane(before, after, ["Api"]));
      expect(root.querySelector('[data-node-path="Shop.Api"][data-diff-state="removed"]')).not.toBe(
        null,
      );
      expect(panelText(root)).toBeDefined();
      expect(relationsButton(root)).toBeUndefined();
    });
  });

  it("shows no Relations button for a node with no edges", () => {
    const lone =
      `<svg xmlns="http://www.w3.org/2000/svg">` +
      `<g data-node-id="Lone" data-has-children="false"><rect x="0" y="0" width="100" height="40"/>` +
      `<text>Lone</text></g></svg>`;
    const { container: root } = render(
      <PreviewPane
        svg={lone}
        diagnostics={[]}
        nodeMetadata={
          new Map([["Lone", { ...identityMetadata, label: "Lone", hasChildren: false }]])
        }
      />,
    );
    // A leaf card opens the panel.
    click(root, root.querySelector('[data-node-id="Lone"] rect')!);
    expect(root.querySelector(".node-detail-panel")).not.toBeNull();
    const labels = [...root.querySelectorAll(".node-detail-panel button")].map(
      (b) => b.textContent,
    );
    expect(labels.some((l) => l?.startsWith("⇄"))).toBe(false);
  });

  it("registers a palette-only command that opens the highlighted node", () => {
    const { container: root, registry, run } = paneWithCommands("Identity");
    const command = registry()
      .getCommands()
      .find((c) => c.id === "view.showRelations");
    expect(command?.title).toBe("Show Relations of Highlighted Node");
    expect(command?.keybinding).toBeUndefined();
    run();
    expect(title(root)).toBe("Identity & access");
  });

  it("opens nothing for a highlighted node with no card, though another card has its id (#4383)", () => {
    const { container: root, run } = paneWithCommands("Identity", "Umami.Other.Identity");
    run();
    expect(canvas(root)).toBeNull();
  });

  it("opens nothing without a highlighted node, or for one not on this level", () => {
    const none = paneWithCommands(null);
    none.run();
    expect(canvas(none.container)).toBeNull();
    cleanup();
    // Highlighted in the Outline, but its card is on another level.
    const elsewhere = paneWithCommands("SomeDeepNode");
    elsewhere.run();
    expect(canvas(elsewhere.container)).toBeNull();
  });

  it("is a set of buttons to the keyboard: focus moves in, Enter moves on, focus returns", async () => {
    const { container: root, run } = paneWithCommands("Identity");
    const before = document.createElement("button");
    document.body.appendChild(before);
    before.focus();
    run();

    // Focus is on the canvas, not left behind on the page.
    const panel = root.querySelector<HTMLElement>(".focus-canvas__panel")!;
    expect(document.activeElement).toBe(panel);

    // The neighbours and the lanes are buttons; the node itself is not.
    const teams = root.querySelector('.focus-canvas [data-focus-node="Teams"]')!;
    expect(teams.getAttribute("tabindex")).not.toBeNull();
    expect(teams.getAttribute("role")).toBe("button");
    expect(teams.getAttribute("aria-label")).toBe("Teams");
    expect(
      root.querySelector('.focus-canvas [data-focus-node="Identity"]')!.hasAttribute("tabindex"),
    ).toBe(false);
    const lane = root.querySelector(
      '.focus-canvas [data-focus-from="Teams"][data-focus-to="Identity"]',
    )!;
    expect(lane.getAttribute("role")).toBe("button");
    expect(lane.getAttribute("aria-label")).toMatch(/^Teams → Identity & access: /);

    // Enter on a lane moves to that pair; focus comes back to the panel.
    (lane as unknown as HTMLElement).focus();
    fireEvent.keyDown(lane, { key: "Enter" });
    expect(title(root)).toBe("Teams → Identity & access");
    expect(document.activeElement).toBe(root.querySelector(".focus-canvas__panel"));

    // Space on a card moves to that node.
    const card = root.querySelector('.focus-canvas [data-focus-node="Teams"]')!;
    fireEvent.keyDown(card, { key: " " });
    expect(title(root)).toBe("Teams");

    // Closing hands focus back to where it was.
    await userEvent.setup().keyboard("{Escape}");
    expect(canvas(root)).toBeNull();
    expect(document.activeElement).toBe(before);
    before.remove();
  });

  it("moves focus into an open canvas when the command shows another node on it", () => {
    let registry!: ReturnType<typeof useCommandRegistry>;
    function Probe() {
      registry = useCommandRegistry();
      return null;
    }
    const tree = (highlighted: string) => (
      <CommandProvider>
        <Probe />
        <textarea aria-label="editor" />
        <PreviewPane
          svg={denseSvg}
          diagnostics={[]}
          nodeMetadata={new Map()}
          highlightedNodeId={highlighted}
        />
      </CommandProvider>
    );
    const { container: root, rerender } = render(tree("Identity"));
    const run = () =>
      act(() =>
        registry
          .getCommands()
          .find((c) => c.id === "view.showRelations")!
          .run(),
      );
    run();
    rerender(tree("Teams"));
    act(() => root.querySelector("textarea")!.focus());
    run();
    expect(document.activeElement).toBe(root.querySelector(".focus-canvas__panel"));
  });

  it("keeps focus in the canvas when an edit redraws it, and in the editor when it was there", () => {
    let registry!: ReturnType<typeof useCommandRegistry>;
    function Probe() {
      registry = useCommandRegistry();
      return null;
    }
    const tree = (svg: string) => (
      <CommandProvider>
        <Probe />
        <textarea aria-label="editor" />
        <PreviewPane
          svg={svg}
          diagnostics={[]}
          nodeMetadata={new Map()}
          highlightedNodeId="Identity"
        />
      </CommandProvider>
    );
    const { container: root, rerender } = render(tree(denseSvg));
    act(() =>
      registry
        .getCommands()
        .find((c) => c.id === "view.showRelations")!
        .run(),
    );
    const edit = (n: number) =>
      compile(dense.replace("Identity & access", `Identity & access ${n}`), {
        viewPath: ["Umami", "UmamiApp"],
      }).svg;

    // Focus on a card, then an edit replaces the drawing (and the card).
    const card = root.querySelector<HTMLElement>('.focus-canvas [data-focus-node="Teams"]')!;
    act(() => card.focus());
    expect(document.activeElement).toBe(card);
    act(() => rerender(tree(edit(1))));
    expect(card.isConnected).toBe(false);
    expect(document.activeElement).toBe(root.querySelector(".focus-canvas__panel"));

    // Focus in the editor: an edit there redraws the canvas but keeps the editor.
    const editor = root.querySelector("textarea")!;
    act(() => editor.focus());
    act(() => rerender(tree(edit(2))));
    expect(document.activeElement).toBe(editor);
  });

  it("keeps focus in the canvas when an edit takes the Back button away (#4383)", async () => {
    const model = (a: string) => `system Shop {
  ${a}
  service B { B -> C "bc" }
  service C {}
}`;
    const { container: root, rerender } = render(
      paneWithDetails(model('service A { A -> B "ab" }')),
    );
    fireEvent.mouseOver(root.querySelector('[data-node-path="Shop.A"] rect')!);
    await userEvent.setup().click(root.querySelector(".node-focus-pill")!);
    fireEvent.keyDown(root.querySelector('.focus-canvas [data-focus-node="B"]')!, { key: "Enter" });
    expect(title(root)).toBe("B");
    act(() => root.querySelector<HTMLElement>(".focus-canvas__back")!.focus());
    rerender(paneWithDetails(model("")));
    expect(title(root)).toBe("B");
    expect(root.querySelector(".focus-canvas__back")).toBeNull();
    expect(document.activeElement).toBe(root.querySelector(".focus-canvas__panel"));
  });

  it("makes no lane a button on an edge's canvas, where a lane leads nowhere", () => {
    const { container: root } = render(pane());
    click(root, edgeGroup(root, "Analytics", "Identity").querySelector(".krs-edge__hitline")!);
    for (const lane of root.querySelectorAll(".focus-canvas .focus-canvas__lane")) {
      expect(lane.hasAttribute("tabindex")).toBe(false);
    }
    // Both cards still move to their node.
    expect(root.querySelectorAll('.focus-canvas .focus-canvas__card[role="button"]')).toHaveLength(
      2,
    );
  });
});

describe("the button that opens the level inside a card (#3059)", () => {
  const MODEL = `system Shop {
  service Web { domain Cart {} }
  service Orders { domain Ordering {} }
  service Mail {}
  Web -> Orders "places"
  Orders -> Mail "sends"
}`;
  const drillPane = (svg: string, onDrillDown?: (path: string[]) => void, extra = {}) => (
    <PreviewPane
      svg={svg}
      diagnostics={[]}
      nodeMetadata={new Map()}
      onDrillDown={onDrillDown}
      {...extra}
    />
  );
  const openPill = async (root: HTMLElement, selector: string) => {
    const card = root.querySelector(`.preview-container svg ${selector} rect`)!;
    fireEvent.mouseOver(card);
    await userEvent.setup().click(root.querySelector(".node-focus-pill")!);
    expect(canvas(root)).not.toBeNull();
  };
  const drills = (root: HTMLElement) => [
    ...root.querySelectorAll<SVGGElement>(".focus-canvas [data-focus-drill]"),
  ];
  const drillOf = (root: HTMLElement, id: string) =>
    root.querySelector<SVGGElement>(`.focus-canvas [data-focus-drill="${id}"]`)!;

  it.each([
    ["the node of the canvas", "Orders", ["Shop", "Orders"]],
    ["a neighbour", "Web", ["Shop", "Web"]],
  ])("opens the level of %s, and closes the canvas", async (_, id, path) => {
    const onDrillDown = vi.fn<(path: string[]) => void>();
    const onClearHighlight = vi.fn<() => void>();
    const { container: root } = render(
      drillPane(compile(MODEL).svg, onDrillDown, { onClearHighlight }),
    );
    await openPill(root, '[data-node-id="Orders"]');
    // `Mail` has no children.
    expect(
      drills(root)
        .map((b) => b.dataset.focusDrill)
        .sort(),
    ).toEqual(["Orders", "Web"]);
    await userEvent.setup().click(drillOf(root, id));
    expect(onDrillDown.mock.calls).toEqual([[path]]);
    expect(onClearHighlight).toHaveBeenCalled();
    expect(canvas(root)).toBeNull();
  });

  it("opens the level of either end of an edge's canvas", async () => {
    const onDrillDown = vi.fn<(path: string[]) => void>();
    const { container: root } = render(drillPane(compile(MODEL).svg, onDrillDown));
    for (const id of ["Web", "Orders"]) {
      click(root, edgeGroup(root, "Web", "Orders").querySelector(".krs-edge__hitline")!);
      await userEvent.setup().click(drillOf(root, id));
    }
    expect(onDrillDown.mock.calls).toEqual([[["Shop", "Web"]], [["Shop", "Orders"]]]);
  });

  it("opens the level of its own card, of two with one id", async () => {
    const onDrillDown = vi.fn<(path: string[]) => void>();
    const two = `system Shop { service Api { domain A {} } service Web {} Web -> Api "s" }
system Admin { service Api { domain B {} } service Ui {} Ui -> Api "a" }`;
    const { container: root } = render(drillPane(compile(two).svg, onDrillDown));
    for (const system of ["Shop", "Admin"]) {
      await openPill(root, `[data-node-path="${system}.Api"]`);
      expect(drills(root)).toHaveLength(1);
      await userEvent.setup().click(drills(root)[0]);
    }
    expect(onDrillDown.mock.calls).toEqual([[["Shop", "Api"]], [["Admin", "Api"]]]);
  });

  it("closes the detail panel that Relations was opened from", async () => {
    const result = compile(`system S {
  service Leaf {}
  service Api { domain A {} }
  Leaf -> Api "calls"
}`);
    if (result.diagramType !== "system") throw new Error("expected the system view");
    const { container: root } = render(
      drillPane(result.svg, () => {}, {
        nodeMetadata: result.nodeMetadata,
        nodeMetadataByPath: result.nodeMetadataByPath,
      }),
    );
    click(root, root.querySelector('.preview-container svg [data-node-id="Leaf"] rect')!);
    const relations = [...root.querySelectorAll(".node-detail-panel button")].find((b) =>
      b.textContent?.includes("Relations"),
    )!;
    await userEvent.setup().click(relations);
    await userEvent.setup().click(drillOf(root, "Api"));
    expect(root.querySelector(".node-detail-panel")).toBeNull();
    expect(canvas(root)).toBeNull();
  });

  it("is on no ghost, though the ghost's node has children", async () => {
    const svg = compile(
      `system Shop {
  service Orders { domain Ordering { usecase Place {} -> Customers "looks up" } }
  service CRM { domain Customers { usecase Register {} } }
}`,
      { viewPath: ["Shop", "Orders"] },
    ).svg;
    const ghost = '[data-source-node-path="Shop.CRM.Customers"]';
    const { container: root } = render(drillPane(svg, () => {}));
    expect(root.querySelector(ghost)!.getAttribute("data-has-children")).toBe("true");
    await openPill(root, '[data-node-id="Ordering"]');
    expect(root.querySelectorAll(".focus-canvas [data-focus-node]")).toHaveLength(2);
    expect(drills(root).map((b) => b.dataset.focusDrill)).toEqual(["Ordering"]);
  });

  it("is on no card in a pane that has no levels to open", async () => {
    const { container: root } = render(drillPane(compile(MODEL).svg));
    await openPill(root, '[data-node-id="Orders"]');
    expect(drills(root)).toEqual([]);
  });

  it("is on a card with children that a compare draws as removed", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/before.krs", MODEL);
    await fs.writeFile(
      "/p/index.krs",
      `system Shop { service Orders { domain Ordering {} } service Mail {} Orders -> Mail "sends" }`,
    );
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/p/before.krs",
      afterEntryPath: "/p/index.krs",
      fs,
    });
    const onDrillDown = vi.fn<(path: string[]) => void>();
    const { container: root } = render(drillPane(svg, onDrillDown));
    expect(root.querySelector('[data-node-path="Shop.Web"]')!.getAttribute("data-diff-state")).toBe(
      "removed",
    );
    await openPill(root, '[data-node-path="Shop.Web"]');
    const web = drills(root).find((b) => b.getAttribute("aria-label")?.endsWith(": Web"))!;
    await userEvent.setup().click(web);
    expect(onDrillDown.mock.calls).toEqual([[["Shop", "Web"]]]);
  });

  it("leaves the rest of the card to a move, and a drag from the button to the view", async () => {
    const onDrillDown = vi.fn<(path: string[]) => void>();
    const { container: root } = render(drillPane(compile(MODEL).svg, onDrillDown));
    await openPill(root, '[data-node-id="Orders"]');

    const button = drillOf(root, "Web");
    fireEvent.mouseDown(button, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(button, { clientX: 160, clientY: 130 });
    fireEvent.mouseUp(button, { clientX: 160, clientY: 130 });
    fireEvent.click(button);
    expect(title(root)).toBe("Orders");

    await userEvent
      .setup()
      .click(root.querySelector('.focus-canvas [data-focus-node="Web"] rect')!);
    expect(title(root)).toBe("Web");
    expect(onDrillDown).not.toHaveBeenCalled();
  });

  it("takes a press while text of the canvas is selected", async () => {
    const onDrillDown = vi.fn<(path: string[]) => void>();
    const { container: root } = render(drillPane(compile(MODEL).svg, onDrillDown));
    await openPill(root, '[data-node-id="Orders"]');
    window.getSelection()!.selectAllChildren(root.querySelector(".focus-canvas__label")!);
    expect(window.getSelection()!.toString()).not.toBe("");
    await userEvent.setup().click(drillOf(root, "Web"));
    expect(onDrillDown.mock.calls).toEqual([[["Shop", "Web"]]]);
  });

  it.each(["{Enter}", " "])("is right of its card, and the key %j presses it", async (key) => {
    const onDrillDown = vi.fn<(path: string[]) => void>();
    const { container: root } = render(drillPane(compile(MODEL).svg, onDrillDown));
    await openPill(root, '[data-node-id="Orders"]');
    const user = userEvent.setup();
    const card = root.querySelector<SVGGElement>('.focus-canvas [data-focus-node="Web"]')!;
    act(() => card.focus());
    await user.keyboard("{ArrowRight}");
    const button = drillOf(root, "Web");
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("role")).toBe("button");
    expect(button.getAttribute("aria-label")).toBe("↓ Drill down: Web");
    await user.keyboard(key);
    expect(onDrillDown.mock.calls).toEqual([[["Shop", "Web"]]]);
    expect(canvas(root)).toBeNull();
  });

  it("is one Tab stop, with the arrow keys between its cards, lines and buttons (#4523)", async () => {
    const { container: root } = render(drillPane(compile(MODEL).svg, vi.fn<() => void>()));
    await openPill(root, '[data-node-id="Orders"]');
    const body = root.querySelector(".focus-canvas__body")!;
    const all = [...body.querySelectorAll('[role="button"]')];
    const stops = () => all.filter((el) => el.getAttribute("tabindex") === "0");
    expect(stops()).toEqual([all[0]]);
    const user = userEvent.setup();
    act(() => root.querySelector<HTMLElement>(".focus-canvas__close")!.focus());
    await user.tab();
    expect(document.activeElement).toBe(all[0]);
    // ↓ and → together reach every one of them.
    const seen = new Set<Element | null>();
    for (let row = 0; row < all.length; row++) {
      for (let nth = 0; nth < 3; nth++) {
        seen.add(document.activeElement);
        await user.keyboard("{ArrowRight}");
      }
      await user.keyboard("{ArrowDown}");
    }
    expect(seen).toEqual(new Set(all));
    expect(stops()).toEqual([document.activeElement]);
  });

  it("keeps its Tab stop on the second of two edges between one pair through an edit (#4523)", async () => {
    const two = (note: string) => `system Shop {
  service Web { description "${note}" }
  service Orders { description "Takes orders." }
  Web -> Orders "places"
  Web -> Orders "cancels"
}`;
    const { container: root, rerender } = render(
      drillPane(compile(two("Sells.")).svg, vi.fn<() => void>()),
    );
    await openPill(root, '[data-node-id="Orders"]');
    const lanes = () => [...root.querySelectorAll<SVGElement>(".focus-canvas__lane")];
    const second = lanes()[1]!.getAttribute("aria-label");
    expect(second).not.toBe(lanes()[0]!.getAttribute("aria-label"));
    act(() => lanes()[1]!.focus());
    rerender(drillPane(compile(two("Sells more, and ships it too.")).svg, vi.fn<() => void>()));
    expect(
      [...root.querySelectorAll('.focus-canvas__body [tabindex="0"]')].map((el) =>
        el.getAttribute("aria-label"),
      ),
    ).toEqual([second]);
  });

  it.each([
    ["a card", '[data-focus-node="Mail"]', "", 'Mail -> Orders "answers"', "out"],
    ["a button to the level inside", '[data-focus-drill="Mail"]', "", 'Mail -> Orders "a"', "out"],
    ["a line", '[aria-label="Orders → Mail: sends"]', "", 'Orders -> Mail "asks"', null],
    ["a card whose copy is gone", '[data-focus-node="Mail"]', 'Mail -> Orders "a"', "", "out"],
  ])(
    "keeps its Tab stop on %s through an edit of the edges (#4523)",
    async (_, at, was, now, side) => {
      const shop = (extra: string) => `system Shop {
  service Orders {}
  service Mail { domain Post {} }
  ${extra}
  Orders -> Mail "sends"
}`;
      const { container: root, rerender } = render(
        drillPane(compile(shop(was)).svg, vi.fn<() => void>()),
      );
      await openPill(root, '[data-node-id="Orders"]');
      const controls = () => [...root.querySelectorAll<SVGElement>(`.focus-canvas__body ${at}`)];
      act(() => controls()[0]!.focus());
      rerender(drillPane(compile(shop(now)).svg, vi.fn<() => void>()));
      const stops = [...root.querySelectorAll('.focus-canvas__body [tabindex="0"]')];
      expect(stops).toHaveLength(1);
      expect(stops[0]!.matches(at)).toBe(true);
      expect(stops[0]!.getAttribute("data-focus-side")).toBe(side);
    },
  );
});
