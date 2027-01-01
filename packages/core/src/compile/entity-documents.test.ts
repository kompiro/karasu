import { describe, expect, it } from "vitest";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import type { DocumentStatus } from "../types/common.js";
import { Parser } from "../parser/parser.js";
import { cornerButtonPlaces } from "../renderer/corner-buttons.js";
import { layout } from "../renderer/layout.js";
import { extractEntityView } from "../view/entity-relations.js";
import { compile, compileProject, type NodeMetadata } from "./compile.js";

/** A host that answers for `/p`. */
class ProjectFs extends InMemoryFileSystemProvider {
  async documentStatus(path: string): Promise<DocumentStatus> {
    return this.readFile(path).then(
      () => "found" as const,
      () => "missing" as const,
    );
  }
}

const VIEW = ["S", "A", "Sales"];

/** The entity view of `Sales`, whose tables are in another file. */
async function entityViewOf(entities: string, tables: string, nodeControls = true) {
  const fs = new ProjectFs();
  const files = {
    "index.krs": `import "./db.krs"
system S { service A {
  domain Sales { ${entities} }
  domain Stock { entity Item { table OrderDB.items  -> Sales.Order "of" } }
} }`,
    "db.krs": `system S { database OrderDB { ${tables} } }`,
    "notes/order.md": "",
    "notes/table.md": "",
    "notes/items.md": "",
  };
  for (const [name, text] of Object.entries(files)) await fs.writeFile(`/p/${name}`, text);
  const result = await compileProject("/p/index.krs", fs, { viewPath: VIEW, nodeControls });
  if (result.diagramType !== "system" || !result.entityView) throw new Error("no entity view");
  const { entityView } = result;
  const metadataOf = (path: string): NodeMetadata => entityView.nodeMetadataByPath.get(path)!;
  return { ...entityView, metadataOf, order: metadataOf("S.A.Sales.Order") };
}

const urls = (links: readonly { url: string }[] = []) => links.map(({ url }) => url);
/** The card of `id` in `svg`. */
function nodeMarkup(svg: string, id: string): string {
  const start = svg.indexOf(`<g data-node-id="${id}"`);
  const next = svg.indexOf("<g data-node-id=", start + 1);
  return start === -1 ? "" : svg.slice(start, next === -1 ? undefined : next);
}
/** The tooltip of a card's 📖. */
const titleOf = (card: string) => /data-document-button[^>]*><title>([^<]*)</.exec(card)?.[1];

describe("the table of an entity (#4532)", () => {
  it("names the table of another file with what it links to", async () => {
    const { order } = await entityViewOf(
      `entity Order { table OrderDB.orders }`,
      `table orders { label "Orders"  description "Columns."  link "./notes/table.md" "Definition"  link "https://example.com/t" }`,
    );
    expect(order.links).toEqual([]);
    expect(order.mappedTable).toMatchObject({
      ref: "OrderDB.orders",
      status: "found",
      kind: "table",
      label: "Orders",
    });
    expect(urls(order.mappedTable?.links)).toEqual(["./notes/table.md", "https://example.com/t"]);
    expect(order.mappedTable?.links[0].document).toEqual({
      path: "/p/notes/table.md",
      status: "found",
    });
    // The name and the links only: no description, no columns (TPL-1882).
    expect(JSON.stringify(order.mappedTable)).not.toContain("Columns.");
  });

  it("is absent without a `table`, and bare where the table says nothing", async () => {
    const tables = `table orders {}`;
    expect((await entityViewOf(`entity Order {}`, tables)).order.mappedTable).toBeUndefined();
    const { order } = await entityViewOf(`entity Order { table OrderDB.orders }`, tables);
    expect(order.mappedTable).toEqual({
      ref: "OrderDB.orders",
      status: "found",
      kind: "table",
      links: [],
    });
  });

  it("says that a reference finds nothing, except for an external entity", async () => {
    const tables = `table orders {}`;
    const gone = await entityViewOf(`entity Order { table OrderDB.gone }`, tables);
    expect(gone.order.mappedTable).toEqual({ ref: "OrderDB.gone", status: "missing", links: [] });
    const outside = await entityViewOf(`entity Order [external] { table Erp.gone }`, tables);
    expect(outside.order.mappedTable).toEqual({ ref: "Erp.gone", status: "external", links: [] });
  });

  it("does not find the storage of a client", () => {
    const result = compile(
      `system S { client Web { resource localStorage Drafts "drafts" }
  service A { domain Sales { entity Order { table Web.Drafts } } } }`,
      { viewPath: VIEW },
    );
    if (result.diagramType !== "system") throw new Error("expected the system result");
    expect(result.entityView?.nodeMetadata.get("Order")?.mappedTable?.status).toBe("missing");
  });

  it.each([
    ["queue", "queue", "queue-item"],
    ["storage", "bucket", "bucket"],
  ])("takes the item of a %s", (block, item, kind) => {
    const result = compile(
      `system S { ${block} Files { ${item} in { link "https://example.com/i" } }
  service A { domain Sales { entity Order { table Files.in } } } }`,
      { viewPath: VIEW },
    );
    if (result.diagramType !== "system") throw new Error("expected the system result");
    const table = result.entityView?.nodeMetadata.get("Order")?.mappedTable;
    expect(table).toMatchObject({ status: "found", kind });
    expect(urls(table?.links)).toEqual(["https://example.com/i"]);
  });

  it("lists the links of every declaration of the table, each once", () => {
    const db = (links: string) => `database OrderDB { table orders { ${links} } }`;
    const result = compile(
      `system T { ${db(`link "https://example.com/t"  link "https://example.com/both"`)} }
system S { ${db(`link "https://example.com/both"  link "https://example.com/s"  link "https://example.com/s" "Runbook"`)}
  service A { domain Sales { entity Order { table OrderDB.orders } } } }`,
      { viewPath: VIEW },
    );
    if (result.diagramType !== "system") throw new Error("expected the system result");
    expect(urls(result.entityView?.nodeMetadata.get("Order")?.mappedTable?.links)).toEqual([
      "https://example.com/t",
      "https://example.com/both",
      "https://example.com/s",
      // The same URL with a label of its own is another link, as everywhere else.
      "https://example.com/s",
    ]);
  });

  it("leaves a document that the entity links to itself to the entity", async () => {
    const { order } = await entityViewOf(
      `entity Order { table OrderDB.orders  link "./notes/table.md" "Mine" }`,
      `table orders { link "notes/table.md" "Theirs"  link "./notes/order.md" }`,
    );
    expect(urls(order.links)).toEqual(["./notes/table.md"]);
    expect(urls(order.mappedTable?.links)).toEqual(["./notes/order.md"]);
  });

  it("is given for a ghost by its path, and not by its id", async () => {
    const view = await entityViewOf(
      `entity Order {}`,
      `table items { link "./notes/items.md" "Items" }`,
    );
    expect(urls(view.metadataOf("S.A.Stock.Item").mappedTable?.links)).toEqual([
      "./notes/items.md",
    ]);
    expect(view.nodeMetadata.has("Item")).toBe(false);
    expect(nodeMarkup(view.svg, "Stock.Item")).toContain("data-document-button");
  });
});

describe("the buttons of an entity's card (#4532)", () => {
  const TABLES = `table orders { link "./notes/table.md" "Definition" }`;

  it("has one 📖 for its own documents and those of its table, by name", async () => {
    const { svg } = await entityViewOf(
      `entity Order { table OrderDB.orders  link "./notes/order.md" "Notes" }`,
      TABLES,
    );
    const card = nodeMarkup(svg, "Order");
    expect(card.match(/data-document-button/g)).toHaveLength(1);
    expect(titleOf(card)).toBe("Notes\nDefinition");
    expect(card).toContain("data-info-button");
  });

  it("counts a file once", async () => {
    const { svg } = await entityViewOf(
      `entity Order { table OrderDB.orders  link "./notes/table.md" "Mine" }`,
      TABLES,
    );
    expect(titleOf(nodeMarkup(svg, "Order"))).toBe("Mine");
  });

  it("has no ⓘ for a table alone, nor for the table's URLs", async () => {
    for (const body of ["", `link "https://example.com/t"`]) {
      const { svg } = await entityViewOf(
        `entity Order { table OrderDB.orders }`,
        `table orders { ${body} }`,
      );
      const card = nodeMarkup(svg, "Order");
      expect(card).not.toContain("data-info-button");
      expect(card).not.toContain("data-document-button");
    }
  });

  it("does not count the URLs of the table in 🔗", async () => {
    const { svg } = await entityViewOf(
      `entity Order { table OrderDB.orders  link "https://example.com/o"  link "./notes/order.md" }`,
      `table orders { link "https://example.com/t" }`,
    );
    expect(nodeMarkup(svg, "Order")).toContain(`data-link-count="1"`);
  });

  it("has no 📖 for a file that is not there, and says so", async () => {
    const { svg, diagnostics } = await entityViewOf(
      `entity Order { link "./notes/gone.md"  -> Line { link "./notes/gone2.md" } } entity Line {}`,
      TABLES,
    );
    expect(nodeMarkup(svg, "Order")).not.toContain("data-document-button");
    const missing = diagnostics.filter((d) => d.code === "link-file-not-found");
    expect(missing.map((d) => (d.params as { url: string }).url)).toEqual([
      "./notes/gone.md",
      "./notes/gone2.md",
    ]);
  });

  it("is placed for where it is not drawn, so that no line moves (ADR-2366)", () => {
    const source = `system S {
  database OrderDB { table orders { link "./notes/table.md" } }
  service A {
    domain Sales {
      entity Order { table OrderDB.orders }
      entity Line { Line -> Order "belongs to" }
    }
    domain Stock { entity Item { table OrderDB.orders  -> Sales.Order "of" } }
  }
}`;
    const slice = extractEntityView(Parser.parse(source).value.systems, VIEW);
    const { nodes } = layout(slice);
    const places = [...nodes].map(([id, node]) => [id, cornerButtonPlaces(node, false)]);
    expect(Object.fromEntries(places)).toEqual({ Order: 2, Line: 0, "Stock.Item": 2 });

    const lines = (svg = "") => svg.match(/<(?:path|line|polyline)[^>]*marker-end[^>]*>/g);
    const [drawn, still] = [true, false].map((nodeControls) => {
      const result = compile(source, { viewPath: VIEW, nodeControls });
      if (result.diagramType !== "system") throw new Error("expected the system result");
      return result.entityView?.svg;
    });
    expect(lines(still)).toHaveLength(2);
    expect(lines(drawn)).toEqual(lines(still));
  });
});
