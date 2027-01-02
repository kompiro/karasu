// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { InMemoryFileSystemProvider, type DeclaredPath } from "@karasu-tools/core";
import { createMemoryHistory } from "../hooks/navigation-history.js";
import { mountViewer, type ViewerHandle, type ViewerOptions } from "./mount-viewer.js";

// The seams a host drives the viewer through (#3311). Each test mounts the
// real viewer, so what is asserted is what a host would see on the page.

const ENTRY = "/p/index.krs";
const STYLE = "/p/app.krs.style";
const OTHER = "/p/other.krs";

const INDEX = `@import "app.krs.style"
import { Billing } from "./billing.krs"

system Shop {
  service Api {
    label "Api"
    domain Orders { label "Orders" }
  }
  service Web {
    label "Web"
    link "https://example.com/web" "Runbook"
  }
  Web -> Api
}
`;

const BILLING = `system Shop {
  service Billing { label "Billing" }
}
`;

const OTHER_KRS = `system Other {
  service Solo { label "Solo" }
}
`;

let handle: ViewerHandle | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  handle?.unmount();
  handle = null;
  host?.remove();
  host = null;
  // The viewer keeps the drill position in the URL hash and the theme and
  // language in storage, as the app does; the next mount would restore them.
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

async function projectFs() {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile(ENTRY, INDEX);
  await fs.writeFile(STYLE, "service { color: #FF0000; }");
  await fs.writeFile("/p/billing.krs", BILLING);
  await fs.writeFile(OTHER, OTHER_KRS);
  return fs;
}

function mount(options: ViewerOptions): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  handle = mountViewer(host, { initialLocale: "en", initialTheme: "light", ...options });
  return host;
}

const nodeIds = (el: HTMLElement) =>
  [...el.querySelectorAll("[data-node-id]")].map((n) => n.getAttribute("data-node-id"));

/** A project whose two systems, in two files, each declare a service `Api`. */
async function twoApisFs() {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile(ENTRY, `import "admin.krs"\nsystem Shop { service Api {} }\n`);
  await fs.writeFile("/p/admin.krs", "system Admin { service Api {} }\n");
  return fs;
}

const inShop = (id: string): DeclaredPath => ({ tree: "model", segments: ["Shop", id] });

const card = (el: HTMLElement, path: string) => el.querySelector(`[data-node-path='${path}']`);

const node = (el: HTMLElement, id: string) => el.querySelector(`[data-node-id='${id}']`);

async function shows(el: HTMLElement, id: string) {
  await waitFor(() => expect(node(el, id)).not.toBeNull(), { timeout: 3000 });
}

/** A click as `PreviewPane` reads one: mousedown on the pane, mouseup on the target. */
function click(el: HTMLElement, target: Element, init: MouseEventInit = {}) {
  const pane = el.querySelector(".preview-container")!;
  fireEvent.mouseDown(pane, { button: 0, clientX: 10, clientY: 10 });
  fireEvent.mouseUp(target, { button: 0, clientX: 10, clientY: 10, ...init });
}

async function drillIntoApi(el: HTMLElement) {
  await shows(el, "Api");
  click(el, node(el, "Api")!);
  await shows(el, "Orders");
  expect(node(el, "Web")).toBeNull();
}

describe("mountViewer — gallery (source only)", () => {
  it("shows the submission with the theme and language switches and no Share", async () => {
    const el = mount({ source: OTHER_KRS });
    await shows(el, "Solo");
    expect(screen.getByRole("button", { name: "Switch to Japanese" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Share/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Export SVG" })).toBeTruthy();
  });
});

describe("mountViewer — host file system", () => {
  it("re-reads a changed file and keeps the drill position", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY });
    await drillIntoApi(el);

    await fs.writeFile(
      ENTRY,
      INDEX.replace(
        `domain Orders { label "Orders" }`,
        `domain Orders { label "Orders" }\n    domain Payments { label "Payments" }`,
      ),
    );
    handle!.filesChanged([ENTRY]);
    await shows(el, "Payments");
    expect(node(el, "Web")).toBeNull();
  });

  it("draws the entity view of a domain that an imported file declares (#4533)", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      ENTRY,
      `import "./crm.krs"
system Shop { service Web { domain Local { entity Cart { -> Customers.Customer } } } }`,
    );
    await fs.writeFile(
      "/p/crm.krs",
      "system Shop { service Crm { domain Customers { usecase Register {} entity Customer {} } } }",
    );
    const el = mount({ fs, entryPath: ENTRY });
    await shows(el, "Crm");
    click(el, node(el, "Crm")!);
    await shows(el, "Customers");
    click(el, card(el, "Shop.Crm.Customers")!);
    await shows(el, "Register");
    await userEvent.setup().click(screen.getByRole("button", { name: "Toggle entity view" }));
    expect(card(el, "Shop.Crm.Customers.Customer")).not.toBeNull();
    expect(el.querySelector("[data-source-node-path='Shop.Web.Local.Cart']")).not.toBeNull();
  });

  it("redraws on a style-only edit", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY });
    await drillIntoApi(el);
    expect(el.innerHTML).toMatch(/#ff0000/i);

    await fs.writeFile(STYLE, "service { color: #00FF00; }");
    handle!.filesChanged([STYLE]);
    await waitFor(() => expect(el.innerHTML).toMatch(/#00ff00/i), { timeout: 3000 });
    expect(node(el, "Orders")).not.toBeNull();
  });

  it("redraws when the host reports a change of a shape's SVG file (#4501)", async () => {
    const svgOf = (id: string) => `<svg xmlns="http://www.w3.org/2000/svg" id="${id}"/>`;
    const fs = await projectFs();
    await fs.writeFile(STYLE, '#Web { shape: url("./web.svg"); }');
    await fs.writeFile("/p/web.svg", svgOf("one"));
    const el = mount({ fs, entryPath: ENTRY });
    await waitFor(() => expect(el.innerHTML).toContain(encodeURIComponent(svgOf("one"))));

    await fs.writeFile("/p/web.svg", svgOf("two"));
    handle!.filesChanged(["/p/web.svg"]);
    await waitFor(() => expect(el.innerHTML).toContain(encodeURIComponent(svgOf("two"))), {
      timeout: 3000,
    });
  });

  it("opens another entry and starts the view over", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY });
    await drillIntoApi(el);

    handle!.setEntry(OTHER);
    await shows(el, "Solo");
    expect(nodeIds(el)).not.toContain("Orders");
  });

  it("opens a document the host hands over, and follows its changes (#4481)", async () => {
    const fs = await projectFs();
    const NOTE = "/p/notes/Api.md";
    await fs.writeFile(NOTE, "# Before");
    await fs.writeFile(ENTRY, `system Shop { service Api { link "./notes/Api.md" "Note" } }`);
    const documentStatus = async (path: string) =>
      (await fs.exists(path)) ? ("found" as const) : ("missing" as const);
    const el = mount({ fs: Object.assign(fs, { documentStatus }), entryPath: ENTRY });
    await shows(el, "Api");
    const button = () => el.querySelector("[data-document-button]");
    await waitFor(() => expect(button()).not.toBeNull());
    click(el, button()!);
    await screen.findByRole("heading", { name: "Before" });
    // Named from the folder of the entry.
    expect(screen.getByText("notes/Api.md")).toBeTruthy();

    await fs.writeFile(NOTE, "# After");
    handle!.filesChanged([NOTE]);
    await screen.findByRole("heading", { name: "After" });

    await fs.delete(NOTE);
    handle!.filesChanged([NOTE]);
    expect((await screen.findByRole("status")).textContent).toContain("not found");
    await waitFor(() => expect(button()).toBeNull());
  });

  it("opens the document of an entity's table, of another file (#4532)", async () => {
    const fs = await projectFs();
    await fs.writeFile("/p/notes/orders.md", "# orders table");
    await fs.writeFile(
      ENTRY,
      `import "./db.krs"
system Shop { service Web { domain Sales { usecase Place {} entity Order { table OrderDB.orders } } } }`,
    );
    await fs.writeFile(
      "/p/db.krs",
      `system Shop { database OrderDB { table orders { link "./notes/orders.md" "Definition" } } }`,
    );
    const documentStatus = async (path: string) =>
      (await fs.exists(path)) ? ("found" as const) : ("missing" as const);
    const el = mount({ fs: Object.assign(fs, { documentStatus }), entryPath: ENTRY });
    await shows(el, "Web");
    click(el, node(el, "Web")!);
    await shows(el, "Sales");
    click(el, card(el, "Shop.Web.Sales")!);
    await shows(el, "Place");
    await userEvent.setup().click(screen.getByRole("button", { name: "Toggle entity view" }));
    click(el, card(el, "Shop.Web.Sales.Order")!);
    const panel = await screen.findByRole("region", { name: "Order" });
    expect(panel.textContent).toContain("OrderDB.orders");
    await userEvent.setup().click(screen.getByRole("button", { name: "📖 Definition" }));
    await screen.findByRole("heading", { name: "orders table" });
  });

  it("applies a call made before the first render", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY });
    handle!.setEntry(OTHER);
    await shows(el, "Solo");
    expect(nodeIds(el)).not.toContain("Api");
  });

  it("switches theme and language without losing the view", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY });
    await drillIntoApi(el);

    handle!.setTheme("dark");
    handle!.setLocale("ja");
    await waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("dark"));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "フォーカスモードに入る" })).toBeTruthy(),
    );
    expect(node(el, "Orders")).not.toBeNull();
  });

  it("switches the display mode", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY });
    await shows(el, "Api");
    const before = el.querySelector(".preview-container")!.innerHTML;

    handle!.setDisplayMode("icon");
    // The redraw replaces the diagram, so wait for the node to be back too.
    await waitFor(
      () => {
        expect(el.querySelector(".preview-container")!.innerHTML).not.toBe(before);
        expect(node(el, "Api")).not.toBeNull();
      },
      { timeout: 3000 },
    );
  });

  // mod+2 is the app's Deploy view shortcut. The VS Code webview turns the
  // shortcuts off, because VS Code acts on the same keydown too (#3312).
  const pressModTwo = () =>
    fireEvent.keyDown(document, { key: "2", code: "Digit2", ctrlKey: true, metaKey: true });
  const deployTabSelected = () =>
    screen.getByRole("tab", { name: /Deploy/ }).getAttribute("aria-selected") === "true";

  it("answers the app's keyboard shortcuts by default", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY });
    await shows(el, "Api");
    pressModTwo();
    await waitFor(() => expect(deployTabSelected()).toBe(true));
  });

  it("leaves the shortcuts out when the host turns them off", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY, keyboardShortcuts: false });
    await shows(el, "Api");
    pressModTwo();
    await new Promise((r) => setTimeout(r, 100));
    expect(deployTabSelected()).toBe(false);
  });

  it("highlights the node the host names, and again after a clear", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY });
    await shows(el, "Web");

    handle!.highlight("Web");
    await waitFor(() => expect(node(el, "Web")!.classList).toContain("karasu-highlighted"));
    handle!.highlight(null);
    await waitFor(() => expect(node(el, "Web")!.classList).not.toContain("karasu-highlighted"));
    handle!.highlight("Web");
    await waitFor(() => expect(node(el, "Web")!.classList).toContain("karasu-highlighted"));
  });

  it("highlights the node declared where the host's cursor is, among nodes of one id (#2935)", async () => {
    const el = mount({ fs: await twoApisFs(), entryPath: ENTRY });
    await waitFor(() => expect(card(el, "Admin.Api")).not.toBeNull());
    const lit = () =>
      [...el.querySelectorAll(".karasu-highlighted")].map((n) => n.getAttribute("data-node-path"));

    handle!.highlight("Api", undefined, {
      path: { tree: "model", segments: ["Admin", "Api"] },
      filePath: "/p/admin.krs",
    });
    await waitFor(() => expect(lit()).toEqual(["Admin.Api"]));
    handle!.highlight("Api", undefined, { path: inShop("Api"), filePath: ENTRY });
    await waitFor(() => expect(lit()).toEqual(["Shop.Api"]));
  });

  it("highlights a stub an import fills, not another system's node of its id (#2935)", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      ENTRY,
      `import { Api } from "./api.krs"\nsystem Admin { service Api { label "Admin's" } }\nsystem Shop { service Api {} }\n`,
    );
    await fs.writeFile("/p/api.krs", "service Api { domain Orders {} }\n");
    const el = mount({ fs, entryPath: ENTRY });
    await waitFor(() => expect(card(el, "Shop.Api")).not.toBeNull());
    handle!.highlight("Api", undefined, { path: inShop("Api"), filePath: ENTRY });
    await waitFor(() =>
      expect(
        [...el.querySelectorAll(".karasu-highlighted")].map((n) =>
          n.getAttribute("data-node-path"),
        ),
      ).toEqual(["Shop.Api"]),
    );
  });

  it("highlights both cards of a service that calls the one on screen and is called by it (#4347)", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      ENTRY,
      `system Shop { service Sales { domain Order {} Sales -> Pay.Gateway } }
system Pay { service Gateway { Gateway -> Shop.Sales } service Report { Report -> Shop.Sales } }`,
    );
    const el = mount({ fs, entryPath: ENTRY });
    await waitFor(() => expect(card(el, "Shop.Sales")).not.toBeNull());
    click(el, card(el, "Shop.Sales")!);
    const ghosts = () => [...el.querySelectorAll("[data-source-node-path='Pay.Gateway']")];
    await waitFor(() => expect(ghosts()).toHaveLength(2));
    const path: DeclaredPath = { tree: "model", segments: ["Pay", "Gateway"] };
    handle!.highlight("Gateway", undefined, { path, filePath: ENTRY });
    await waitFor(() => expect([...el.querySelectorAll(".karasu-highlighted")]).toEqual(ghosts()));
  });

  it("keeps the highlight when the host switches to the file the cursor is in (#2935)", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      ENTRY,
      `import { Billing } from "./billing.krs"\nsystem Shop { service Api {} Api -> Billing }\n`,
    );
    await fs.writeFile("/p/billing.krs", "service Billing {}\nservice Other {}\n");
    const el = mount({ fs, entryPath: ENTRY });
    await waitFor(() => expect(card(el, "Shop.Billing")).not.toBeNull());

    // The cursor's message comes after the file is open, and before its compile.
    handle!.setEntry("/p/billing.krs");
    await new Promise((r) => setTimeout(r, 100));
    expect(card(el, "Shop.Billing")).not.toBeNull();
    handle!.highlight("Billing", undefined, {
      path: { tree: "model", segments: ["Billing"] },
      filePath: "/p/billing.krs",
    });
    await waitFor(() => expect(card(el, "Billing")?.classList).toContain("karasu-highlighted"));
  });

  it("keeps the highlight when the tab switches by itself to the file's only diagram (#2935)", async () => {
    const fs = await projectFs();
    await fs.writeFile("/p/org.krs", `organization Acme { team Core { label "Core" } }\n`);
    const el = mount({ fs, entryPath: ENTRY });
    await shows(el, "Web");

    handle!.setEntry("/p/org.krs");
    await new Promise((r) => setTimeout(r, 100));
    handle!.highlight("Core", undefined, {
      path: { tree: "org", segments: ["Acme", "Core"] },
      filePath: "/p/org.krs",
    });
    await waitFor(() => expect(el.querySelector(".karasu-highlighted")).not.toBeNull());
  });
});

describe("mountViewer — host callbacks", () => {
  it("keeps the drill in the host's history and out of the browser's (#4331)", async () => {
    const history = createMemoryHistory();
    const before = { hash: window.location.hash, length: window.history.length };
    const el = mount({ fs: await projectFs(), entryPath: ENTRY, history });
    await drillIntoApi(el);
    expect(history.hash()).toContain("#krs-system-Api");
    history.go(-1);
    await shows(el, "Web");
    expect(node(el, "Orders")).toBeNull();
    expect({ hash: window.location.hash, length: window.history.length }).toEqual(before);
  });

  it("offers no jump without onRevealNode", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY });
    await shows(el, "Web");
    click(el, node(el, "Web")!);
    await screen.findByText(/Runbook/);
    expect(screen.queryByText(/Jump to editor/)).toBeNull();
  });

  it("hands the host the node and the file that defines it", async () => {
    const onRevealNode = vi.fn<(nodeId: string, filePath: string, path?: DeclaredPath) => void>();
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY, onRevealNode });
    await shows(el, "Billing");

    // Cmd+click on a drillable node jumps instead of drilling (ADR-177).
    click(el, node(el, "Api")!, { metaKey: true });
    expect(onRevealNode).toHaveBeenLastCalledWith("Api", ENTRY, inShop("Api"));
    expect(node(el, "Web")).not.toBeNull();

    // A node from an imported file names that file, not the entry.
    click(el, node(el, "Billing")!, { ctrlKey: true });
    expect(onRevealNode).toHaveBeenLastCalledWith("Billing", "/p/billing.krs", inShop("Billing"));

    click(el, node(el, "Web")!);
    fireEvent.click(await screen.findByText(/Jump to editor/));
    expect(onRevealNode).toHaveBeenLastCalledWith("Web", ENTRY, inShop("Web"));
  });

  it("hands the host the path of the team that was clicked, among teams of one id (#4237)", async () => {
    const onRevealNode = vi.fn<(id: string, file: string, path?: DeclaredPath) => void>();
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      ENTRY,
      "organization A { team T { member x {} } } organization B { team T { member y {} } }",
    );
    const el = mount({ fs, entryPath: ENTRY, onRevealNode });
    await waitFor(() => expect(el.querySelector("[data-node-path='B.T']")).not.toBeNull());
    click(el, el.querySelector("[data-node-path='B.T']")!, { metaKey: true });
    expect(onRevealNode).toHaveBeenLastCalledWith("T", ENTRY, {
      tree: "org",
      segments: ["B", "T"],
    });
  });

  it("hands the host the path and file of the service that was clicked, among services of one id (#2935)", async () => {
    const onRevealNode = vi.fn<(id: string, file: string, path?: DeclaredPath) => void>();
    const el = mount({ fs: await twoApisFs(), entryPath: ENTRY, onRevealNode });
    await waitFor(() => expect(card(el, "Admin.Api")).not.toBeNull());
    click(el, card(el, "Admin.Api")!, { metaKey: true });
    expect(onRevealNode).toHaveBeenLastCalledWith("Api", "/p/admin.krs", {
      tree: "model",
      segments: ["Admin", "Api"],
    });
    click(el, card(el, "Shop.Api")!, { metaKey: true });
    expect(onRevealNode).toHaveBeenLastCalledWith("Api", ENTRY, inShop("Api"));
  });

  it("hands the host the id of a ghost card's node, not the card's key (#2935)", async () => {
    const onRevealNode = vi.fn<(id: string, file: string, path?: DeclaredPath) => void>();
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      ENTRY,
      "system Shop { service Api { domain O {} } Api -> Mail.Post } system Mail { service Post {} }",
    );
    const el = mount({ fs, entryPath: ENTRY, onRevealNode });
    await waitFor(() => expect(card(el, "Shop.Api")).not.toBeNull());
    click(el, card(el, "Shop.Api")!);
    const ghost = () => el.querySelector("[data-source-node-path='Mail.Post']");
    await waitFor(() => expect(ghost()).not.toBeNull());
    expect(ghost()!.getAttribute("data-node-id")).toBe("Mail.Post");
    click(el, ghost()!, { metaKey: true });
    expect(onRevealNode).toHaveBeenLastCalledWith("Post", ENTRY, {
      tree: "model",
      segments: ["Mail", "Post"],
    });
  });

  it("hands external links to onOpenExternal instead of following them", async () => {
    const onOpenExternal = vi.fn<(url: string) => void>();
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY, onOpenExternal });
    await shows(el, "Web");
    click(el, node(el, "Web")!);
    const link = await screen.findByText(/Runbook/);

    const followed = fireEvent.click(link);
    expect(followed).toBe(false);
    expect(onOpenExternal).toHaveBeenCalledWith("https://example.com/web");

    // The middle button opens the link too; the right button means the menu.
    const aux = (button: number) =>
      link.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, cancelable: true, button }));
    expect(aux(1)).toBe(false);
    expect(onOpenExternal).toHaveBeenCalledTimes(2);
    expect(aux(2)).toBe(true);
    expect(onOpenExternal).toHaveBeenCalledTimes(2);

    // A link the host put elsewhere on the page is not the viewer's, even in a
    // menu of the host's own that is portalled the way the viewer's are.
    const hostMenu = document.createElement("div");
    hostMenu.setAttribute("data-radix-popper-content-wrapper", "");
    const hostLink = document.createElement("a");
    hostLink.href = "https://example.com/host";
    hostLink.target = "_blank";
    hostMenu.appendChild(hostLink);
    document.body.appendChild(hostMenu);
    hostLink.addEventListener("click", (e) => e.preventDefault()); // jsdom would try to navigate
    fireEvent.click(hostLink);
    hostMenu.remove();
    expect(onOpenExternal).toHaveBeenCalledTimes(2);
  });

  // The Docs menu renders through a portal outside the container; its link is
  // still the viewer's.
  it("hands the Docs menu's link to onOpenExternal although it is portalled", async () => {
    const user = userEvent.setup();
    const onOpenExternal = vi.fn<(url: string) => void>();
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY, onOpenExternal });
    await shows(el, "Web");
    await user.click(screen.getByRole("button", { name: "Documentation links" }));
    const site = await screen.findByRole("menuitem", {
      name: "Open the documentation site in a new tab",
    });
    expect(el.contains(site)).toBe(false);
    fireEvent.click(site);
    expect(onOpenExternal).toHaveBeenCalledTimes(1);
    expect(onOpenExternal.mock.calls[0][0]).toMatch(/^https:\/\//);
  });

  it("opens no edge menu when read-only", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY, readOnly: true });
    await shows(el, "Web");
    const edge = el.querySelector("[data-edge-canonical-id]")!;
    fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 });
    expect(document.querySelector(".edge-context-menu")).toBeNull();
  });

  it("opens the edge menu when the host can write", async () => {
    const fs = await projectFs();
    const el = mount({ fs, entryPath: ENTRY });
    await shows(el, "Web");
    const edge = el.querySelector("[data-edge-canonical-id]")!;
    fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 });
    await waitFor(() => expect(document.querySelector(".edge-context-menu")).not.toBeNull());
  });

  it("writes a direction picked after the host changed the file, though no editor can ask (#4075)", async () => {
    const plain = INDEX.replace('@import "app.krs.style"\n', "");
    const fs = await projectFs();
    await fs.writeFile(ENTRY, plain);
    const el = mount({ fs, entryPath: ENTRY });
    await shows(el, "Web");
    const changed = plain.replace("service Web", "service Extra {}\n  service Web");
    await fs.writeFile(ENTRY, changed);
    handle!.filesChanged([ENTRY]);
    await shows(el, "Extra");

    const edge = el.querySelector("[data-edge-canonical-id]")!;
    fireEvent.contextMenu(edge, { clientX: 50, clientY: 60 });
    await userEvent.click(await screen.findByRole("menuitem", { name: /right/i }));

    await waitFor(async () => expect(await fs.readFile(`${ENTRY}.style`)).toContain("direction"));
    expect(await fs.readFile(ENTRY)).toBe(`@import "index.krs.style"\n${changed}`);
  });
});

describe("mountViewer — a click on a ghost card (#4366)", () => {
  // `Mail` is a system and also a service outside any. `Mail.Post` calls `Api` and is called by it.
  const GHOSTS = `system Shop {
  user Buyer {}
  service Api {
    domain Orders { usecase Place {} entity Order { -> Customers.Customer } -> Customers -> Leaf }
    Api -> Mail.Post
  }
  service CRM {
    domain Customers { usecase Register {} entity Customer {} }
    domain Leaf {}
  }
  Buyer -> Api
}
system Mail { service Post { domain Out {} Post -> Shop.Api } }
service Mail { domain In {} Mail -> Shop.Api }
service Parked { domain Lot {} Parked -> Shop.Api }
`;
  const ghosts = (el: HTMLElement, path: string) => [
    ...el.querySelectorAll(`[data-source-node-path='${path}']`),
  ];
  const highlighted = (el: HTMLElement) =>
    [...el.querySelectorAll(".karasu-highlighted")].map((n) => n.getAttribute("data-node-path"));

  async function openApi() {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, GHOSTS);
    const el = mount({ fs, entryPath: ENTRY });
    await waitFor(() => expect(card(el, "Shop.Api")).not.toBeNull());
    click(el, card(el, "Shop.Api")!);
    await waitFor(() => expect(card(el, "Shop.Api.Orders")).not.toBeNull());
    return el;
  }

  it.each([
    ["a domain with children", "Shop.CRM.Customers", 1, 0],
    ["a domain without children", "Shop.CRM.Leaf", 1, 0],
    ["a user", "Shop.Buyer", 1, 0],
    ["a service of another system, on the left", "Mail.Post", 2, 0],
    ["the same service, on the right", "Mail.Post", 2, 1],
    ["a service outside any system", "Parked", 1, 0],
    ["one with the id of a system", "__unassigned__.Mail", 1, 0],
  ])("opens the level of %s and highlights it", async (_name, path, count, index) => {
    const el = await openApi();
    expect(ghosts(el, path)).toHaveLength(count);
    click(el, ghosts(el, path)[index]);
    await waitFor(() => expect(highlighted(el)).toEqual([path]));
    expect(card(el, "Shop.Api.Orders")).toBeNull();
    expect(el.querySelector(".node-detail-panel")).toBeNull();
  });

  it("stays in the entity view, and a click on the first entity's ghost goes back", async () => {
    const el = await openApi();
    click(el, card(el, "Shop.Api.Orders")!);
    const toggle = await screen.findByRole("button", { name: "Toggle entity view" });
    await userEvent.setup().click(toggle);
    const [order, customer] = ["Shop.Api.Orders.Order", "Shop.CRM.Customers.Customer"];
    await waitFor(() => expect(ghosts(el, customer)).toHaveLength(1));
    // Cmd/Ctrl+click never moves the view. The entity view has no jump, so it does nothing.
    click(el, ghosts(el, customer)[0], { metaKey: true });
    // The host's cursor lights a card here too.
    const path: DeclaredPath = { tree: "model", segments: order.split(".") };
    handle!.highlight("Order", undefined, { path, filePath: ENTRY });
    await waitFor(() => expect(highlighted(el)).toEqual([order]));
    click(el, ghosts(el, customer)[0]);
    await waitFor(() => expect(highlighted(el)).toEqual([customer]));
    click(el, ghosts(el, order)[0]);
    await waitFor(() => expect(highlighted(el)).toEqual([order]));
  });
});
