import { describe, expect, it } from "vitest";
import { buildAllViewsSvgProject, compileProject } from "./compile.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";

type Files = Record<string, string>;

const edgesIn = (svg: string) =>
  [...svg.matchAll(/data-edge-from="([^"]+)" data-edge-to="([^"]+)"/g)].map(
    (m) => `${m[1]}>${m[2]}`,
  );

async function project(files: Files): Promise<InMemoryFileSystemProvider> {
  const fs = new InMemoryFileSystemProvider();
  for (const [path, source] of Object.entries(files)) await fs.writeFile(path, source);
  return fs;
}

/** The edges the page at `viewPath` draws, and the codes reported with it. */
async function page(files: Files, viewPath: string[]) {
  const result = await compileProject("/index.krs", await project(files), {
    diagramType: "system",
    viewPath,
  });
  const codes = [...result.diagnostics.map((d) => d.code), ...result.warnings.map((w) => w.kind)];
  return { edges: edgesIn(result.svg), codes };
}

const SYSTEMS = ["Shop", "Admin", "Erp"];

const API = `service Api {
  domain Order { Order -> Stock "reserves" }
  domain Stock {}
}`;

/**
 * An import can put one definition into several systems. Each system's page
 * draws the definition's edges, as one system alone would (#4106, TPL-2075).
 */
describe("a definition that several systems use", () => {
  it.each([
    [
      "a named import",
      SYSTEMS.map((s) => `system ${s} { client ${s}Ui {} ${s}Ui -> Api }`).join("\n"),
    ],
    [
      "a named import and a service without content in each system (ADR-412)",
      SYSTEMS.map((s) => `system ${s} { client ${s}Ui {} service Api {} ${s}Ui -> Api }`).join(
        "\n",
      ),
    ],
  ])("draws an edge inside it on the page of every system, by %s", async (_, systems) => {
    const files = { "/api.krs": API, "/index.krs": `import { Api } from "./api.krs"\n${systems}` };
    for (const system of SYSTEMS) {
      expect({ system, ...(await page(files, [system, "Api"])) }).toEqual({
        system,
        edges: ["Order>Stock"],
        codes: expect.not.arrayContaining(["edge-endpoint-not-at-scope"]),
      });
    }
  });

  it("draws an edge that leaves it on the page of every system", async () => {
    const files = {
      "/api.krs": `service Api { domain Order {} Api -> Ledger "posts" }`,
      "/index.krs": `import { Api } from "./api.krs"
        ${SYSTEMS.map((s) => `system ${s} { service Ledger {} service Api {} }`).join("\n")}`,
    };
    for (const system of SYSTEMS) {
      const { edges } = await page(files, [system]);
      expect({ system, edges }).toEqual({ system, edges: ["Api>Ledger"] });
    }
  });

  it("keeps an entity of a domain with an edge one anchor", async () => {
    const files = {
      "/api.krs": `service Api {
        domain Order { entity Line {} Order -> Stock "reserves" }
        domain Stock {}
      }`,
      "/index.krs": `import { Api } from "./api.krs"
        ${SYSTEMS.map((s) => `system ${s} { client ${s}Ui {} ${s}Ui -> Api }`).join("\n")}`,
    };
    const { edges, codes } = await page(files, ["Shop", "Api"]);
    expect(edges).toEqual(["Order>Stock"]);
    expect(codes).not.toContain("entity-anchor-collision");
  });

  it("draws an edge inside it in the file that holds all pages", async () => {
    const files = {
      "/api.krs": API,
      "/index.krs": `import { Api } from "./api.krs"
        ${SYSTEMS.map((s) => `system ${s} { client ${s}Ui {} ${s}Ui -> Api }`).join("\n")}`,
    };
    const { svg } = await buildAllViewsSvgProject("/index.krs", await project(files));
    expect(edgesIn(svg)).toContain("Order>Stock");
  });

  // A block without an edge stays one object for every system (TPL-4106), so the
  // hint has to take its place from the system the edge is in.
  it.each([
    ["Order -> Catalog", "Order", "Catalog"],
    ['"Api.Order" -> Catalog', "Order", "Catalog"],
    ["Order -> Stock", "Order", "Stock"],
  ])("the hint for %s stays in the system that declares it", async (edge, source, target) => {
    const files = {
      "/api.krs": "service Api { domain Order {} domain Stock {} }",
      "/index.krs": `import { Api } from "./api.krs"
        system Shop { client U {} service Web { domain Catalog {} } ${edge} U -> Api }
        system Admin { client V {} V -> Api }`,
    };
    const { warnings } = await compileProject("/index.krs", await project(files), {
      diagramType: "system",
      viewPath: [],
    });
    const hints = warnings.filter((w) => w.kind === "edge-endpoint-not-at-scope");
    expect(hints.length).toBeGreaterThan(0);
    for (const { params } of hints) {
      expect(params).toMatchObject({
        fix: "anchor",
        placement: { hostKind: "domain", host: "Shop.Api.Order", source, target },
      });
    }
  });

  // Both systems read one source line, so their hints have to agree on it.
  it.each([
    "domain Order { usecase Place { Place -> Stock } }",
    "domain Order { Order -> Api.Stock }",
  ])("every system gives the same spelling for %s", async (order) => {
    const at = async (definition: string) => {
      const files = {
        "/api.krs": `service Api { ${definition} domain Stock {} }`,
        "/index.krs": `import { Api } from "./api.krs"
          system Shop { client U {} U -> Api }
          system Admin { client V {} V -> Api }`,
      };
      const { warnings } = await compileProject("/index.krs", await project(files), {
        diagramType: "system",
        viewPath: [],
      });
      return warnings.filter((w) => w.kind === "edge-endpoint-not-at-scope");
    };
    const spelled = (await at(order)).map(
      ({ params }) => params.placement?.target ?? params.candidates?.join(),
    );
    expect(spelled).toEqual(["Stock", "Stock"]);
    expect(await at("domain Order { Order -> Stock }")).toEqual([]);
  });

  // The entity is one declaration wherever it stands, so a bare `resource` names it (#4127).
  describe("a bare resource that names an entity of it", () => {
    const API_WITH_RESOURCE = `service Api { domain Order {
      entity Line { table DB.lines }
      usecase Buy { resource Line }
    } }`;
    const unassigned = (codes: string[]) => codes.filter((code) => code === "unassigned-resource");

    it.each([
      ["a service without content", "service Api {}"],
      ["an edge that names it", "client Ui {} Ui -> Api"],
    ])("resolves in every system that brings it in by %s", async (_, content) => {
      const files = {
        "/api.krs": API_WITH_RESOURCE,
        "/index.krs": `import { Api } from "./api.krs"
          ${SYSTEMS.map((s) => `system ${s} { database DB { table lines } ${content} }`).join("\n")}`,
      };
      // The page with every system draws the access through the entity's table in each.
      const { edges, codes } = await page(files, []);
      expect(edges.filter((edge) => edge === "Api>DB")).toHaveLength(SYSTEMS.length);
      expect(unassigned(codes)).toEqual([]);
    });

    it("stays ambiguous between two declarations of one id", async () => {
      const files = {
        "/index.krs": `system Shop { service Api {
          domain Order { entity Line {} }
          domain Cart { entity Line {} }
          domain Desk { usecase Buy { resource Line } }
        } }`,
      };
      expect(unassigned((await page(files, ["Shop"])).codes)).toEqual(["unassigned-resource"]);
    });
  });
});
