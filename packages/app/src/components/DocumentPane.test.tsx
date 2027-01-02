// @vitest-environment jsdom
import { InMemoryFileSystemProvider, Parser, type LinkEntry } from "@karasu-tools/core";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { ObservableFileSystemProvider } from "../fs/observable-provider.js";
import type { OutsideEvent } from "../fs/tab-store.js";
import { LocaleProvider } from "../i18n/index.js";
import { AppProvider, useAppContext } from "../state/app-context.js";
import { closeDocument, keepDocumentFor, openDocument } from "../state/open-document.js";
import type { EntityFoldControls } from "../hooks/useEntityFolds.js";
import type { Folds } from "../hooks/fold-types.js";
import { PreviewProvider, type PreviewContextValue } from "../state/preview-context.js";
import { DocumentSplit } from "./DocumentPane.js";
import { LevelDocuments } from "./LevelDocuments.js";
import { LinkList } from "./LinkList.js";

const A = "/projects/p/notes/A.md";
const loc = { line: 1, column: 1, offset: 0 };
const document = (url: string, status?: "found" | "missing", label?: string) =>
  ({ url, label, loc, document: { path: `/projects/p/${url}`, status } }) as unknown as LinkEntry;

let fs: ObservableFileSystemProvider;
let app: ReturnType<typeof useAppContext>;
let preview: {
  onActiveViewChange: Mock<() => void>;
  onGhostClick: Mock<() => void>;
  onEntityViewToggle: Mock<() => void>;
};

function Probe() {
  const context = useAppContext();
  useEffect(() => {
    app = context;
  });
  return null;
}

const systems = Parser.parse(
  "system Shop { service Orders { domain Billing { entity Invoice {} } } service Mail {} }",
).value.systems;

function show(view: Partial<PreviewContextValue> = {}, viewPath: string[] = []) {
  const value = {
    activeView: "system",
    currentFilePath: "/projects/p/index.krs",
    displayRoot: "/projects/p",
    isAllLayersOpen: false,
    isEntityViewOpen: false,
    systemView: { systems, viewPath, onGhostClick: preview.onGhostClick },
    ...preview,
    ...view,
  } as unknown as PreviewContextValue;
  return render(
    <LocaleProvider initialLocale="en">
      <AppProvider fs={fs}>
        <Probe />
        <PreviewProvider value={value}>
          <LevelDocuments />
          <LinkList
            className="links"
            links={[
              document("notes/A.md", "found", "Note A"),
              document("notes/gone.md", "missing", "Gone"),
              document("notes/unknown.md"),
              { url: "https://example.com", loc } as unknown as LinkEntry,
              { url: "javascript:alert(1)", loc } as unknown as LinkEntry,
            ]}
          />
          <DocumentSplit>
            <svg>
              <g data-node-id="Orders" data-node-path="Shop.Orders" />
              <g
                data-node-id="Invoice"
                data-node-path="Shop.Orders.Billing.Invoice"
                data-node-kind="resource"
              />
            </svg>
          </DocumentSplit>
        </PreviewProvider>
      </AppProvider>
    </LocaleProvider>,
  );
}

const pane = () => screen.findByRole("complementary", { name: "Document" });

beforeEach(async () => {
  preview = {
    onActiveViewChange: vi.fn<() => void>(),
    onGhostClick: vi.fn<() => void>(),
    onEntityViewToggle: vi.fn<() => void>(),
  };
  fs = new ObservableFileSystemProvider(new InMemoryFileSystemProvider());
  await fs.writeFile(
    A,
    "# A\n\n[to B](./B.md#end) [out](../../q/x.md) `Orders` `Billing` `Invoice`",
  );
  await fs.writeFile("/projects/p/notes/B.md", "# B\n\n## End");
  await fs.writeFile("/projects/q/x.md", "secret");
});
afterEach(() => {
  cleanup();
  act(closeDocument);
  localStorage.clear();
});

describe("DocumentPane (#4479)", () => {
  it("opens the document of a link, and gives focus back on Escape", async () => {
    const user = userEvent.setup();
    show();
    const button = screen.getByRole("button", { name: "📖 Note A" });
    await user.click(button);
    const opened = await pane();
    expect(await within(opened).findByRole("heading", { name: "A" })).toBeTruthy();
    expect(opened.contains(window.document.activeElement)).toBe(true);
    expect(within(opened).getByText("notes/A.md")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(window.document.activeElement).toBe(button);
  });

  it("names a document it cannot open, and keeps the rule for web links", () => {
    show();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "📖 Note A",
      "📖 Gone (notes/gone.md)",
      "📖 notes/unknown.md",
      "https://example.com ↗",
    ]);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("tells apart two files that one spelling leads to from two folders", () => {
    const written = (folder: string) => ({
      url: "./README.md",
      document: { path: `/projects/p/${folder}/README.md`, status: "found" as const },
    });
    render(
      <PreviewProvider value={{ displayRoot: "/projects/p" } as PreviewContextValue}>
        <LinkList className="links" links={[written("a"), written("b"), written("a")]} />
      </PreviewProvider>,
    );
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "📖 a/README.md",
      "📖 b/README.md",
    ]);
  });

  it("stays readable when the file in the editor is gone", async () => {
    show({ currentFilePath: "" });
    act(() => openDocument(A));
    expect(await screen.findByRole("heading", { name: "A" })).toBeTruthy();
  });

  it("follows a link by the keyboard to its heading, and goes back", async () => {
    const user = userEvent.setup();
    const scrolled = vi.fn<(text: string | null) => void>();
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled(this.textContent);
    };
    show();
    act(() => openDocument(A));
    (await screen.findByRole("link", { name: "to B" })).focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "B" })).toBeTruthy();
    expect(scrolled.mock.calls).toEqual([["End"]]);
    expect((await pane()).contains(window.document.activeElement)).toBe(true);
    await user.click(screen.getByRole("button", { name: "← Back" }));
    expect(await screen.findByRole("heading", { name: "A" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "← Back" })).toBeNull();
  });

  it("does not read a file outside the project", async () => {
    const user = userEvent.setup();
    show();
    act(() => openDocument(A));
    await user.click(await screen.findByRole("link", { name: "out" }));
    expect((await screen.findByRole("status")).textContent).toContain("/projects/q/x.md");
    expect(window.document.body.textContent).not.toContain("secret");
  });

  it("shows a change, keeps the place, and says when the file or its folder is gone", async () => {
    show();
    act(() => openDocument(A));
    await screen.findByRole("heading", { name: "A" });
    const body = (await pane()).querySelector(".document-pane-body")!;
    body.scrollTop = 40;
    await act(() => fs.writeFile(A, "# Changed"));
    expect(await screen.findByRole("heading", { name: "Changed" })).toBeTruthy();
    expect(body.scrollTop).toBe(40);
    await act(() => fs.delete("/projects/p/notes"));
    expect(await screen.findByRole("status")).toBeTruthy();
    await act(() => fs.writeFile(A, "# Back again"));
    expect(await screen.findByRole("heading", { name: "Back again" })).toBeTruthy();
  });

  it("shows what another tab did to it when the window gets the focus", async () => {
    const store = new InMemoryFileSystemProvider();
    await store.writeFile(A, "# A");
    fs = new ObservableFileSystemProvider(store);
    show();
    act(() => openDocument(A));
    const opened = await pane();
    await within(opened).findByRole("heading", { name: "A" });
    await store.writeFile(A, "# Changed");
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(await within(opened).findByRole("heading", { name: "Changed" })).toBeTruthy();
  });

  it("shows what another tab does to it as it happens (#4478)", async () => {
    const store = new InMemoryFileSystemProvider();
    await store.writeFile(A, "# A");
    const listeners = new Set<(event: OutsideEvent) => void>();
    fs = new ObservableFileSystemProvider(store, {
      send: () => {},
      listen: (callback) => {
        listeners.add(callback);
        return { dispose: () => listeners.delete(callback) };
      },
    });
    show();
    act(() => openDocument(A));
    const opened = await pane();
    await within(opened).findByRole("heading", { name: "A" });
    await store.writeFile(A, "# Changed");
    act(() => listeners.forEach((tell) => tell({ type: "change", path: A })));
    expect(await within(opened).findByRole("heading", { name: "Changed" })).toBeTruthy();
    act(closeDocument);
    expect(listeners.size).toBe(0);
  });

  it("highlights a node on the diagram on screen without leaving it", async () => {
    const user = userEvent.setup();
    show();
    act(() => openDocument(A));
    await user.click(await screen.findByRole("link", { name: "Orders" }));
    expect(app.state).toMatchObject({
      highlightedNodeId: "Orders",
      highlightedNodePath: "Shop.Orders",
    });
    expect(preview.onGhostClick).not.toHaveBeenCalled();
  });

  it("opens the entity view for an entity, past a resource of its id on screen (#4532)", async () => {
    const user = userEvent.setup();
    show({}, ["Shop", "Orders", "Billing"]);
    act(() => openDocument(A));
    await user.click(await screen.findByRole("link", { name: "Invoice" }));
    expect(preview.onEntityViewToggle).toHaveBeenCalledOnce();
    expect(preview.onGhostClick).toHaveBeenCalledWith("Shop.Orders.Billing.Invoice");
  });

  it("stays on an entity view that has the entity in a folded domain (#4541)", async () => {
    const user = userEvent.setup();
    const cardState = vi.fn<Folds["cardState"]>(() => "folded");
    show({
      isEntityViewOpen: true,
      entityFolds: { folds: { cardState } } as unknown as EntityFoldControls,
    });
    act(() => openDocument(A));
    await user.click(await screen.findByRole("link", { name: "Invoice" }));
    expect(cardState).toHaveBeenCalledWith("Invoice", "Shop.Orders.Billing.Invoice");
    expect(app.state.highlightedNodePath).toBe("Shop.Orders.Billing.Invoice");
    expect(preview.onGhostClick).not.toHaveBeenCalled();
    expect(preview.onEntityViewToggle).not.toHaveBeenCalled();
  });

  it("goes to the level of a node that is not on screen", async () => {
    const user = userEvent.setup();
    show({ activeView: "deploy" });
    act(() => openDocument(A));
    await user.click(await screen.findByRole("link", { name: "Billing" }));
    expect(preview.onActiveViewChange).toHaveBeenCalledWith("system");
    expect(preview.onGhostClick).toHaveBeenCalledWith("Shop.Orders.Billing");
    expect(preview.onEntityViewToggle).not.toHaveBeenCalled();
    await user.click(screen.getByRole("link", { name: "Invoice" }));
    expect(preview.onEntityViewToggle).toHaveBeenCalledOnce();
  });

  it("closes when another file is opened, and stays for the same one", async () => {
    show();
    act(() => app.dispatch({ type: "SELECT_FILE", path: "/projects/p/index.krs", content: "" }));
    act(() => openDocument(A));
    await pane();
    act(() => app.dispatch({ type: "SELECT_FILE", path: "/projects/p/index.krs", content: "x" }));
    await pane();
    act(() => app.dispatch({ type: "SELECT_FILE", path: "/projects/p/other.krs", content: "" }));
    await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());
  });

  it("stays when the file the editor was reading before it lands, and closes for the next", async () => {
    show();
    act(() => openDocument(A));
    await pane();
    keepDocumentFor("/projects/p/index.krs");
    act(() => app.dispatch({ type: "SELECT_FILE", path: "/projects/p/index.krs", content: "" }));
    await pane();
    act(() => app.dispatch({ type: "SELECT_FILE", path: "/projects/p/other.krs", content: "" }));
    await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());
  });

  it("goes to the heading of a link when its file appears later", async () => {
    const user = userEvent.setup();
    const scrolled: (string | null)[] = [];
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this.textContent);
    };
    await fs.delete("/projects/p/notes/B.md");
    show();
    act(() => openDocument(A));
    await user.click(await screen.findByRole("link", { name: "to B" }));
    await screen.findByRole("status");
    await act(() => fs.writeFile("/projects/p/notes/B.md", "# B\n\n## End"));
    await screen.findByRole("heading", { name: "End" });
    expect(scrolled).toEqual(["End"]);
  });

  it("does not read a document the reader left while the host was asked", async () => {
    let answer = (_status: "found"): void => {};
    vi.spyOn(fs, "documentStatus").mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const read = vi.spyOn(fs, "readFile");
    show();
    act(() => openDocument(A));
    act(() => openDocument("/projects/p/notes/B.md"));
    await screen.findByRole("heading", { name: "B" });
    await act(async () => answer("found"));
    expect(read).not.toHaveBeenCalledWith(A);
  });

  it("is resized from the keyboard: left is wider", async () => {
    const user = userEvent.setup();
    show();
    act(() => openDocument(A));
    const handle = await screen.findByRole("separator", { name: "Resize the document" });
    handle.focus();
    await user.keyboard("{ArrowLeft}{Shift>}{ArrowLeft}{/Shift}{ArrowRight}");
    expect(handle.getAttribute("aria-valuenow")).toBe("424");
    expect(localStorage.getItem("karasu:document-pane-width")).toBe("424");
  });
});

describe("LevelDocuments (#4479)", () => {
  it("offers the documents of the system at the root, and of the node inside it", async () => {
    const [shop] = structuredClone(systems);
    shop.properties.links = [document("notes/S.md", "found"), document("notes/x.md", "missing")];
    const closed = () =>
      [...window.document.querySelectorAll(".level-documents span")].map((s) => s.textContent);
    shop.children[0].properties.links = [document("notes/A.md", "found", "Orders note")];
    const at = (viewPath: string[]) =>
      show({ systemView: { systems: [shop], viewPath } } as unknown as PreviewContextValue);
    const names = () =>
      [...window.document.querySelectorAll(".level-documents button")].map((b) => b.textContent);
    const { unmount } = at([]);
    expect(names()).toEqual(["📖 notes/S.md"]);
    // A system has no panel that would name it.
    expect(closed()).toEqual(["📖 notes/x.md"]);
    unmount();
    at(["Shop", "Orders"]);
    expect(names()).toEqual(["📖 Orders note"]);
    expect(closed()).toEqual([]);
  });
});
