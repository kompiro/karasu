// @vitest-environment jsdom
import { Parser } from "@karasu-tools/core";
import { describe, expect, it } from "vitest";
import { modelNodesOf, nodeNamed, renderDocument } from "./document-html.js";

const MODEL = `system Shop {
  service Orders { domain Billing { usecase Pay {} } }
  service Admin { domain Billing {} }
  service "Mail Out" {}
}`;
const nodes = modelNodesOf(Parser.parse(MODEL).value.systems);
const FROM = "/projects/p/notes/Orders.md";

const render = (source: string): HTMLElement => {
  const root = document.createElement("div");
  root.innerHTML = renderDocument(source, FROM, nodes);
  return root;
};

describe("renderDocument", () => {
  it.each([
    ["[a](./Identity.md)", "/projects/p/notes/Identity.md", ""],
    ["[a](../README.md#why-two)", "/projects/p/README.md", "why-two"],
    ["[a](./投稿%20一覧.md)", "/projects/p/notes/投稿 一覧.md", ""],
    ["[a](#承認の流れ)", FROM, "承認の流れ"],
  ])("opens %s in the pane", (source, path, heading) => {
    const link = render(source).querySelector("a")!;
    expect(link.getAttribute("data-document-path")).toBe(path);
    expect(link.getAttribute("data-document-heading")).toBe(heading);
    expect(link.getAttribute("role")).toBe("link");
    expect(link.tabIndex).toBe(0);
    expect(link.hasAttribute("href")).toBe(false);
  });

  it("opens a web link the way a `link` opens", () => {
    const link = render("[a](https://example.com/x.md)").querySelector("a")!;
    expect(link.getAttribute("href")).toBe("https://example.com/x.md");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener noreferrer");
  });

  it.each([
    "javascript:alert(1)",
    "tel:123",
    "file:///etc/x.md",
    "/etc/x.md",
    "//host/x.md",
    "./main.ts",
    "#",
  ])("leaves the text of a link to %s", (href) => {
    const root = render(`before [a **b**](${href}) after`);
    expect(root.querySelector("a")).toBeNull();
    expect(root.textContent!.trim()).toBe("before a b after");
    expect(root.querySelector("strong")).not.toBeNull();
  });

  it("links an id in a code span to its node", () => {
    const ids = (source: string) =>
      [...render(source).querySelectorAll("[data-model-node]")].map((a) =>
        a.getAttribute("data-model-node"),
      );
    expect(ids("`Orders` `Orders.Billing` `Shop.Admin.Billing` `Mail Out`")).toEqual([
      "Shop.Orders",
      "Shop.Orders.Billing",
      "Shop.Admin.Billing",
      "Shop.Mail Out",
    ]);
    // Two Billings; no such id; a code block; the text of another link.
    expect(ids("`Billing` `npm run x` \n\n```\nOrders\n```\n\n[`Orders`](./a.md)")).toEqual([]);
  });

  it("numbers the headings of one name", () => {
    const headings = render("# Why, two?\n\n## 流れ\n\n## 流れ\n\n## 流れ-1").querySelectorAll(
      "[data-heading]",
    );
    expect([...headings].map((h) => h.getAttribute("data-heading"))).toEqual([
      "why-two",
      "流れ",
      "流れ-1",
      "流れ-1-1",
    ]);
  });

  it("lets through no element or attribute of the author's own", () => {
    const root = render(
      [
        '<a href="./x.txt" data-model-node="Shop.Orders" role="link" tabindex="0">fake</a>',
        '<p id="root" name="root" class="node-detail-panel" style="position:fixed" data-heading="h">p</p>',
        "<style>body{display:none}</style><script>alert(1)</script>",
        '<video src="https://example.com/v"></video><svg onload="alert(1)"><image href="https://example.com/i"/></svg>',
        '<form action="https://example.com"><input name="q"><button>go</button></form>',
        "![shot](https://example.com/p.png)",
      ].join("\n\n"),
    );
    expect(root.querySelector("a, style, script, video, svg, image, form, input, img")).toBeNull();
    const attributes = [...root.querySelectorAll("*")].flatMap((e) => e.getAttributeNames());
    expect(attributes).toEqual([]);
    expect(root.textContent).toContain("shot");
  });
});

describe("nodeNamed", () => {
  it("reads two blocks of one system as one node", () => {
    const twice = modelNodesOf(
      Parser.parse("system Shop { service A {} }\nsystem Shop { service A {} }").value.systems,
    );
    expect(nodeNamed("A", twice)?.ref).toBe("Shop.A");
  });

  it("names no system: it has no card to show", () => {
    expect(nodeNamed("Shop", nodes)).toBeUndefined();
  });
});
