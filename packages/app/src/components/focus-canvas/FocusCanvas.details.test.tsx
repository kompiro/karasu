// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render as rtlRender } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { compile, compileSystemDiff, InMemoryFileSystemProvider } from "@karasu-tools/core";
import { LocaleProvider } from "../../i18n/index.js";
import { PreviewPane } from "../PreviewPane.js";

afterEach(cleanup);

// The details of a card's node, opened over the focus canvas from its ⓘ (#3932).

const interactive = { interactive: true, nodeControls: true };
const model = (extra = "", stock = "Stock") => `system Shop {
  service Web { description "Where people buy." }
  service Orders { description "Takes orders." }
  service ${stock} { description "Counts what is left." }
  ${extra}
  Web -> Orders "places"
  Orders -> ${stock} "reserves"
}`;

function pane(krs: string, { withDetails = true } = {}) {
  const result = compile(krs, interactive);
  if (result.diagramType !== "system") throw new Error("expected the system view");
  return (
    <LocaleProvider initialLocale="en">
      <button type="button">before</button>
      <PreviewPane
        svg={result.svg}
        diagnostics={[]}
        nodeMetadata={withDetails ? result.nodeMetadata : new Map()}
        nodeMetadataByPath={withDetails ? result.nodeMetadataByPath : new Map()}
        systemIds={new Set(["Shop"])}
      />
    </LocaleProvider>
  );
}

async function open(krs = model(), options = {}) {
  const user = userEvent.setup();
  const view = rtlRender(pane(krs, options));
  const root = view.container;
  fireEvent.mouseOver(root.querySelector('.preview-container svg [data-node-id="Orders"] rect')!);
  await user.click(root.querySelector(".node-focus-pill")!);
  return {
    user,
    getByText: view.getByText,
    show: (next: string) => view.rerender(pane(next)),
    title: () => root.querySelector(".focus-canvas__title")?.textContent,
    canvasPanel: () => root.querySelector(".focus-canvas__panel"),
    info: (id: string) => root.querySelector<SVGElement>(`.focus-canvas [data-focus-info="${id}"]`),
    panel: () => root.querySelector<HTMLElement>(".node-detail-panel"),
  };
}

describe("a card's details over the focus canvas", () => {
  it("opens them on a click without moving focus, and one Esc closes them only", async () => {
    const { user, info, panel, title } = await open();
    const before = document.activeElement;
    await user.click(info("Stock")!);
    expect(panel()?.textContent).toContain("Counts what is left.");
    expect(panel()!.closest(".canvas-panel-layer")).not.toBeNull();
    expect(document.activeElement).toBe(before);

    // A held key is one press, and one that a surface above took is not the pane's.
    fireEvent.keyDown(document.body, { key: "Escape", repeat: true });
    expect(panel()).not.toBeNull();
    const taken = (e: Event) => e.preventDefault();
    document.addEventListener("keydown", taken, true);
    await user.keyboard("{Escape}");
    document.removeEventListener("keydown", taken, true);
    expect(panel()).not.toBeNull();

    await user.keyboard("{Escape}");
    expect(panel()).toBeNull();
    expect(title()).toBe("Orders");
    await user.keyboard("{Escape}");
    expect(title()).toBeUndefined();
  });

  it("gives focus back to the ⓘ that an edit has redrawn, which then keeps it", async () => {
    const { user, info, panel, show, canvasPanel } = await open();
    const old = info("Stock")!;
    old.focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(panel());
    show(model(`Stock -> Orders "restocks"`));
    expect(document.activeElement).toBe(panel());
    expect(old.isConnected).toBe(false);
    await user.keyboard("{Escape}");
    // Stock is in both columns now: back to the one that was pressed.
    expect(document.activeElement).toBe(
      document.querySelector('[data-focus-info="Stock"][data-focus-side="out"]'),
    );
    // The drawing had focus again, so the next edit leaves it in the canvas.
    show(model());
    expect(document.activeElement).toBe(canvasPanel());
  });

  it("tells the two copies of a neighbour in both columns apart", async () => {
    const both = model(`Stock -> Orders "restocks"`);
    const { user, show } = await open(both);
    const at = (side: string) =>
      document.querySelector<SVGElement>(
        `.focus-canvas [data-focus-info="Stock"][data-focus-side="${side}"]`,
      );
    for (const side of ["out", "in"]) {
      at(side)!.focus();
      await user.keyboard("{Enter}");
      await user.keyboard("{Escape}");
      expect(document.activeElement).toBe(at(side));
    }
    // The copy that was pressed is gone, and the other one is there.
    await user.keyboard("{Enter}");
    show(model());
    expect(at("in")).toBeNull();
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(at("out"));
  });

  it("opened with the pointer, puts focus on the canvas where Esc and × need it", async () => {
    const { user, info, panel, canvasPanel, getByText } = await open();
    // As in the editor, whose Esc is its own: a press on the drawing moves no focus.
    getByText("before").focus();
    await user.click(info("Stock")!);
    expect(document.activeElement).toBe(canvasPanel());
    await user.click(panel()!.querySelector(".node-detail-close")!);
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(canvasPanel());
  });

  it("gives focus to the canvas when an edit took the node away", async () => {
    const { user, info, panel, show, title, canvasPanel } = await open();
    info("Stock")!.focus();
    await user.keyboard(" ");
    expect(document.activeElement).toBe(panel());
    show(model("", "Depot"));
    expect(panel()).toBeNull();
    expect(title()).toBe("Orders");
    expect(document.activeElement).toBe(canvasPanel());
  });

  it("has no control where the card has no details", async () => {
    const { info } = await open(model(), { withDetails: false });
    expect(info("Stock")).toBeNull();
  });
});

it("has no control on a card that a compare draws as removed", async () => {
  const fs = new InMemoryFileSystemProvider();
  const old = `service Old { description "Gone." } Orders -> Old "used"`;
  await fs.writeFile("/p/before.krs", model(old));
  await fs.writeFile("/p/index.krs", model());
  const { svg } = await compileSystemDiff({
    beforeEntryPath: "/p/before.krs",
    afterEntryPath: "/p/index.krs",
    fs,
    ...interactive,
  });
  const after = compile(model(), interactive);
  if (after.diagramType !== "system") throw new Error("expected the system view");
  const { container: root } = rtlRender(
    <LocaleProvider initialLocale="en">
      <PreviewPane
        svg={svg}
        diagnostics={[]}
        nodeMetadata={after.nodeMetadata}
        nodeMetadataByPath={after.nodeMetadataByPath}
      />
    </LocaleProvider>,
  );
  fireEvent.mouseOver(root.querySelector('.preview-container svg [data-node-id="Orders"] rect')!);
  await userEvent.setup().click(root.querySelector(".node-focus-pill")!);
  // Its copy draws the ⓘ all the same.
  const gone = root.querySelector('.focus-canvas [data-focus-node="Old"]')!;
  expect(gone.querySelector(".krs-node-controls")).not.toBeNull();
  expect(root.querySelector('.focus-canvas [data-focus-info="Old"]')).toBeNull();
  expect(root.querySelector('.focus-canvas [data-focus-info="Stock"]')).not.toBeNull();
});
