// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NodeMetadata } from "@karasu-tools/core";
import { LocaleProvider } from "../i18n/index.js";
import type { NodeDetailsRequest } from "../hooks/useNodeDetailsRequest.js";
import { PreviewPane } from "./PreviewPane.js";

afterEach(cleanup);

const card = (path: string) =>
  `<div data-node-id="${path.split(".").at(-1)}" data-node-path="${path}"></div>`;
const meta = (label: string): NodeMetadata => ({
  label,
  kind: "domain",
  links: [],
  tags: [],
  annotations: [],
  hasChildren: false,
});
const METADATA = new Map([
  ["Shop.Api", meta("Shop API")],
  ["Admin.Api", meta("Admin API")],
  ["Admin.Api.Audit", meta("Audit log")],
]);

interface Shown {
  svg: string;
  request?: NodeDetailsRequest | null;
  viewPath?: string[];
  /** The level `svg` draws; the view path unless the diagram is behind it. */
  svgViewPath?: string[] | null;
  highlighted?: string;
  metadata?: Map<string, NodeMetadata>;
}

function setup() {
  const ask = (nodePath: string, level: string[] = []) => ({
    nodeId: nodePath.split(".").at(-1)!,
    nodePath,
    level,
    returnTo: document.activeElement,
    openLevel: vi.fn<() => void>(),
    done: vi.fn<() => void>(),
  });
  const ui = ({
    svg,
    request,
    viewPath = [],
    svgViewPath,
    highlighted,
    metadata = METADATA,
  }: Shown) => {
    const path = highlighted ?? request?.nodePath ?? null;
    return (
      <StrictMode>
        <LocaleProvider initialLocale="en">
          <button type="button">row</button>
          <textarea aria-label="editor" />
          <PreviewPane
            svg={svg}
            diagnostics={[]}
            nodeMetadata={new Map()}
            nodeMetadataByPath={metadata}
            viewPath={viewPath}
            svgViewPath={svgViewPath}
            highlightedNodeId={path?.split(".").at(-1) ?? null}
            highlightedNodePath={path}
            detailsRequest={request}
          />
        </LocaleProvider>
      </StrictMode>
    );
  };
  const root = card("Shop.Api") + card("Admin.Api");
  const view = render(ui({ svg: root }));
  view.getByText("row").focus();
  return {
    ...view,
    root,
    ask,
    ui,
    show: (shown: Shown) => view.rerender(ui(shown)),
    panel: () => view.queryByRole("region"),
  };
}

it("opens the panel of the asked node with focus in it, and Escape gives focus back", () => {
  const { show, ask, root, panel, getByText } = setup();
  const asked = ask("Admin.Api");
  show({ svg: root, request: asked });
  expect(panel()?.textContent).toContain("Admin API");
  expect(document.activeElement).toBe(panel());
  expect(asked.done).toHaveBeenCalled();
  expect(asked.openLevel).not.toHaveBeenCalled();

  fireEvent.keyDown(panel()!, { key: "Escape" });
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(getByText("row"));
});

it("shows the level of a node that is not on screen, and answers with the next diagram", () => {
  const { show, ask, root, panel } = setup();
  const asked = ask("Admin.Api.Audit", ["Admin", "Api"]);
  show({ svg: root, request: asked });
  expect(asked.openLevel).toHaveBeenCalledTimes(1);
  // The view path changes before the diagram does.
  show({ svg: root, request: asked, viewPath: ["Admin", "Api"], svgViewPath: [] });
  expect(asked.done).not.toHaveBeenCalled();
  show({ svg: card("Admin.Api.Audit"), request: asked, viewPath: ["Admin", "Api"] });
  expect(panel()?.textContent).toContain("Audit log");
  expect(asked.openLevel).toHaveBeenCalledTimes(1);
  expect(asked.done).toHaveBeenCalled();
});

it.each<[string, Partial<Shown>]>([
  ["the next diagram has no card for it", { svg: card("Admin.Api.Other") }],
  ["another node is highlighted", { highlighted: "Shop.Api" }],
])("ends the request when %s", (_, next) => {
  const { show, ask, root, panel } = setup();
  const asked = ask("Admin.Api.Audit", ["Admin", "Api"]);
  show({ svg: root, request: asked });
  show({ svg: root, request: asked, viewPath: ["Admin", "Api"], ...next });
  expect(asked.done).toHaveBeenCalled();
  expect(panel()).toBeNull();
});

it("waits for a level that was already on its way when the node was asked for", () => {
  const { show, ask, root, panel } = setup();
  const asked = ask("Admin.Api.Audit", ["Admin", "Api"]);
  show({ svg: root, request: asked, viewPath: ["Admin", "Api"], svgViewPath: [] });
  expect(asked.done).not.toHaveBeenCalled();
  show({ svg: card("Admin.Api.Audit"), request: asked, viewPath: ["Admin", "Api"] });
  expect(panel()?.textContent).toContain("Audit log");
});

it("waits while the diagram on screen is still another file's", () => {
  const { show, ask, root, panel } = setup();
  const asked = ask("Admin.Api");
  show({ svg: root, request: asked, svgViewPath: null });
  expect(panel()).toBeNull();
  expect(asked.done).not.toHaveBeenCalled();
  show({ svg: root, request: asked });
  expect(panel()?.textContent).toContain("Admin API");
});

it("opens the level once for a pane that mounts with the request, and waits for it", () => {
  const { ask, root, ui } = setup();
  const asked = ask("Admin.Api.Audit", ["Admin", "Api"]);
  cleanup();
  render(ui({ svg: root, request: asked }));
  expect(asked.openLevel).toHaveBeenCalledTimes(1);
  expect(asked.done).not.toHaveBeenCalled();
});

it("ends the request at once when the level on screen is the node's and has no card for it", () => {
  const { show, ask, panel } = setup();
  const asked = ask("Admin.Api");
  show({ svg: card("Shop.Api"), request: asked });
  expect(asked.done).toHaveBeenCalled();
  expect(asked.openLevel).not.toHaveBeenCalled();
  expect(panel()).toBeNull();
});

it("opens the panel at a ghost of the node, on the level on screen", () => {
  const { show, ask, panel } = setup();
  // Its id is a key; its path names the node.
  const ghost = `<div data-node-id="Admin.Api" data-source-node-path="Admin.Api"></div>`;
  const asked = ask("Admin.Api", ["Admin"]);
  show({ svg: ghost, request: asked, viewPath: ["Shop"] });
  expect(panel()?.textContent).toContain("Admin API");
  expect(asked.openLevel).not.toHaveBeenCalled();
  expect(asked.done).toHaveBeenCalled();
});

it("opens the level of a resource whose card on screen describes one of the same id", () => {
  const { show, ask, panel } = setup();
  // One card on the domain's level for the `Order` of two usecases: the first one's details.
  const shared = `<div data-node-id="Order" data-node-path="S.Ord.Order" data-node-kind="resource"></div>`;
  const metadata = new Map([["S.Ord.Order", meta("Order A")]]);
  const asked = ask("S.Ord.Cancel.Order", ["S", "Ord", "Cancel"]);
  show({ svg: shared, request: asked, viewPath: ["S", "Ord"], metadata });
  expect(panel()).toBeNull();
  expect(asked.openLevel).toHaveBeenCalledTimes(1);
  expect(asked.done).not.toHaveBeenCalled();
});

it("leaves focus where the reader took it, on close and when an edit brings the panel back", async () => {
  const { show, ask, root, panel, getByLabelText, getByRole, getByText } = setup();
  getByText("row").focus();
  show({ svg: root, request: ask("Admin.Api") });
  const editor = getByLabelText("editor");
  editor.focus();
  show({ svg: root, highlighted: "Admin.Api", metadata: new Map() });
  expect(panel()).toBeNull();
  show({ svg: root, highlighted: "Admin.Api" });
  expect(panel()).not.toBeNull();
  expect(document.activeElement).toBe(editor);
  await userEvent.setup().click(getByRole("button", { name: "Close" }));
  expect(panel()).toBeNull();
  expect(document.activeElement).not.toBe(getByText("row"));
});

it("moves to the panel of the next node that is asked for", () => {
  const { show, ask, root, panel, getByText } = setup();
  show({ svg: root, request: ask("Admin.Api") });
  getByText("row").focus();
  show({ svg: root, request: ask("Shop.Api") });
  expect(panel()?.textContent).toContain("Shop API");
  expect(document.activeElement).toBe(panel());
});

it("answers for an entity with its own card, not with a resource of its path (TPL-2818)", () => {
  const { show, ask, panel } = setup();
  const path = "Shop.Sales.Order";
  const level = ["Shop", "Sales"];
  const metadata = new Map([[path, meta("Order")]]);
  const of = (kind: string) => card(path).replace("<div", `<div data-node-kind="${kind}"`);
  const answers = (kind: string, inEntityView: boolean) => {
    show({ svg: "", metadata });
    const request = { ...ask(path, level), inEntityView };
    show({ svg: of(kind), request, viewPath: level, metadata });
    expect(request.done).toHaveBeenCalled();
    return panel() !== null;
  };
  expect(answers("resource", true)).toBe(false);
  expect(answers("entity", false)).toBe(false);
  expect(answers("entity", true)).toBe(true);
});
