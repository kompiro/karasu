import { describe, it, expect } from "vitest";
import { Parser } from "../../parser/parser.js";
import type { KrsFile } from "../../types/ast.js";
import { loadExampleCorpus } from "../../renderer/fixtures/example-corpus.js";
import { compile } from "../../compile/compile.js";
import { buildDrillDownSvg } from "../../renderer/drill-down-svg.js";
import { buildDrawio } from "./build-drawio-project.js";

function parse(src: string): KrsFile {
  const result = Parser.parse(src);
  return result.value;
}

function diagramIds(xml: string): string[] {
  return [...xml.matchAll(/<diagram id="([^"]+)"/g)].map((m) => m[1]!);
}

describe("buildDrawio — system drill-down", () => {
  it("emits one page per drillable level (top + each system / service / domain / usecase with children)", () => {
    const krs = parse(`
      system ECPlatform {
        service ECommerce {
          domain Order {
            usecase PlaceOrder {
              resource OrderTable
            }
          }
        }
        service Payment {}
      }
    `);
    const xml = buildDrawio(krs, { view: "system" });
    const ids = diagramIds(xml);
    // Top-level + drillable containers with children. Payment has no children,
    // so no drill-down for it.
    expect(ids).toContain("system");
    expect(ids).toContain("system_ECPlatform");
    expect(ids).toContain("system_ECPlatform_ECommerce");
    expect(ids).toContain("system_ECPlatform_ECommerce_Order");
    expect(ids).toContain("system_ECPlatform_ECommerce_Order_PlaceOrder");
    expect(ids).not.toContain("system_ECPlatform_Payment");
  });

  it("uses labels (not ids) in the page name when they are set", () => {
    const krs = parse(`
      system ECPlatform {
        label "ECプラットフォーム"
        service Checkout {
          label "Checkout Service"
          domain Order {
            label "受注"
            usecase PlaceOrder {}
          }
        }
      }
    `);
    const xml = buildDrawio(krs, { view: "system" });
    expect(xml).toContain(`name="System ▸ ECプラットフォーム"`);
    expect(xml).toContain(`name="System ▸ ECプラットフォーム ▸ Checkout Service"`);
    expect(xml).toContain(`name="System ▸ ECプラットフォーム ▸ Checkout Service ▸ 受注"`);
  });
});

it("names a page after its own node where another one has the same id (#4484)", () => {
  const xml = buildDrawio(
    parse(`system Shop {
      service Old { domain Order { label "Orders (old)"  usecase A {} } }
      service New { domain Order { label "Orders (new)"  usecase B {} } }
    }`),
    { view: "system" },
  );
  expect(xml).toContain('id="system_Shop_Old_Order" name="System ▸ Shop ▸ Old ▸ Orders (old)"');
  expect(xml).toContain('id="system_Shop_New_Order" name="System ▸ Shop ▸ New ▸ Orders (new)"');
});

describe("buildDrawio: nodes outside every system (#4484)", () => {
  const LOOSE = `
    service Cart {
      label "カート"
      -> Payment "charge"
      domain Basket {
        usecase Add { resource Db.items { operations write } }
      }
    }
    service Payment @deprecated {
      domain Billing { -> Basket }
    }
    domain Audit { usecase Trace {} }
    database Db { table items {} }
    queue Jobs {}
    storage Files {}
  `;
  const system = (src: string) => buildDrawio(parse(src), { view: "system" });
  const pageNames = (xml: string) =>
    [...xml.matchAll(/<diagram id="[^"]*" name="([^"]*)"/g)].map((m) => m[1]!);
  const page = (xml: string, id: string) =>
    xml.split("<diagram ").find((p) => p.startsWith(`id="${id}"`))!;
  const cells = (xml: string) =>
    [...xml.matchAll(/data-karasu-id="([^"]*)" data-karasu-kind="(?!container)/g)]
      .map((m) => m[1]!)
      .sort();

  /** The tags on the cells of a page that have this id and kind. */
  const badges = (xml: string, id: string, kind: string) =>
    [...xml.matchAll(new RegExp(`data-karasu-id="${id}" data-karasu-kind="${kind}"([^>]*)`, "g"))]
      .map((m) => /data-karasu-tags="([^"]*)"/.exec(m[1]!)?.[1] ?? "")
      .join("|");

  it("draws them in the Unassigned frame, with a page for each that has a view", () => {
    const xml = system(LOOSE);
    expect(pageNames(xml)).toEqual([
      "System",
      "System ▸ カート",
      "System ▸ カート ▸ Basket",
      "System ▸ カート ▸ Basket ▸ Add",
      "System ▸ Payment",
      "System ▸ Db",
      "System ▸ Audit",
    ]);
    const root = page(xml, "system");
    expect(root).toContain("Unassigned");
    expect(cells(root)).toEqual(["Audit", "Cart", "Db", "Files", "Jobs", "Payment"]);
    expect(root).toContain("charge");
    expect(cells(page(xml, "system_Cart"))).toContain("Basket");
  });

  it("draws the same cards and lines on its first page as the system view, beside a system too", () => {
    const shop = "system Shop { service Web { domain Pages {} } }";
    for (const src of [LOOSE, `${shop}\n${LOOSE}`, `${LOOSE}\n${shop}`, shop]) {
      const { svg } = compile(src, { diagramType: "system" });
      const drawn = [...svg.matchAll(/data-node-id="([^"]*)"/g)].map((m) => m[1]!);
      const root = page(system(src), "system");
      expect(cells(root)).toEqual([...new Set(drawn)].sort());
      expect(root.match(/ edge="1"/g)?.length ?? 0).toBe(
        svg.match(/data-edge-from="/g)?.length ?? 0,
      );
    }
  });

  it("has a page for the same nodes as the SVG has a level, inside a system too", () => {
    const inside = `
      service Web { domain Pages { usecase Show { resource Db.items } } }
      service Glossary { domain Terms { entity Term {} } }
      database Db { table items {} }
      queue Jobs { queue job {} }
      storage Files { bucket images {} }
      service Bare {}
    `;
    // Where a model is one system, the SVG's root level is that system's.
    for (const [src, onlyInDrawio] of [
      [inside, []],
      [`system Shop { ${inside} }`, ["Shop"]],
    ] as const) {
      const { svg } = buildDrillDownSvg(parse(src));
      const levels = [...svg.matchAll(/<g id="krs-system-([^"]*)"/g)].map((m) => m[1]!);
      const names = pageNames(system(src)).map((n) => n.split(" ▸ ").at(-1)!);
      const drilled = ["Db", "Files", "Glossary", "Jobs", "Pages", "Show", "Web"];
      expect(names.slice(1).sort()).toEqual([...drilled, ...onlyInDrawio].sort());
      expect(levels.filter((l) => l !== "root").sort()).toEqual(drilled);
    }
  });

  it("keeps the badges of a node outside every system", () => {
    const root = page(system("service Pay [external] {}\nservice Web {}"), "system");
    expect(badges(root, "Pay", "service")).toBe("external");
    expect(badges(root, "Web", "service")).toBe("");
    // The view tags the card of `Db.items` as a table, for the styles. The model does not.
    const basket = page(system(LOOSE), "system_Cart_Basket");
    expect(cells(basket)).toContain("Db.items");
    expect(basket).not.toContain("data-karasu-tags");
  });

  it("tells a node from the system that has its id, on pages and badges", () => {
    const xml = system(`
      system Web [internal] { label "The system"  service Api { domain Inner {} } }
      service Web [external] { label "The service"  domain Outer {} }
    `);
    expect(pageNames(xml)).toEqual([
      "System",
      "System ▸ The system",
      "System ▸ The system ▸ Api",
      "System ▸ The service",
    ]);
    const pages = xml.split("<diagram ").slice(1);
    expect(cells(pages[1]!)).toContain("Api");
    expect(cells(pages[3]!)).toContain("Outer");
    expect(badges(pages[0]!, "Web", "container")).toBe("internal");
    expect(badges(pages[0]!, "Web", "service")).toBe("external");
    expect(badges(pages[2]!, "Web", "container")).toBe("internal");
    expect(badges(pages[3]!, "Web", "container")).toBe("external");
  });

  it("gives a path that two nodes have one page, the first one's", () => {
    const loose = system(`
      service Foo [external] { label "The service"  domain InService {} }
      domain Foo [internal] { label "The domain"  usecase InDomain {} }
    `);
    expect(pageNames(loose)).toEqual(["System", "System ▸ The service"]);
    expect(cells(page(loose, "system_Foo"))).toEqual(["InService"]);
    expect(badges(page(loose, "system_Foo"), "Foo", "container")).toBe("external");
    // The card is drawn from the last one.
    expect(badges(page(loose, "system"), "Foo", "domain")).toBe("internal");

    const twice = system(`
      system S { label "S1"  service A { domain D {} } }
      system S { label "S2"  service B { domain E {} } }
    `);
    expect(pageNames(twice)).toEqual([
      "System",
      "System ▸ S1",
      "System ▸ S1 ▸ A",
      "System ▸ S2 ▸ B",
    ]);
  });

  it("gives cards and frames their own badges where two nodes have one path", () => {
    const blocks = system(`
      system S [s1] { label "S1"  service A [a1] { domain D [d1] { usecase U {} } } }
      system S [s2] { label "S2"  service A [a2] { domain D [d2] {} }  service B {} }
    `);
    // The text of a frame: its tag, then its label.
    expect(page(blocks, "system")).toContain('#s1&lt;/span&gt;&lt;br/&gt;S1"');
    expect(page(blocks, "system")).toContain('#s2&lt;/span&gt;&lt;br/&gt;S2"');
    expect(badges(page(blocks, "system_S"), "A", "service")).toBe("a1");
    expect(badges(page(blocks, "system_S_A"), "D", "domain")).toBe("d1");

    const kinds = system(`system S {
      service Foo { domain X [x1] { usecase U [u1] {} } }
      domain Foo { usecase X [x2] { resource U [u2] } }
    }`);
    expect(badges(page(kinds, "system_S_Foo"), "X", "domain")).toBe("x1");
    expect(badges(page(kinds, "system_S_Foo_X"), "U", "usecase")).toBe("u1");
  });

  it("gives a ghost and a resource their own badges, not those of a node with their path or id", () => {
    const ghost = system(`system S {
      service B { domain X [x1] { label "X1"  -> X } }
      service B { domain X [x2] { label "X2" } }
    }`);
    expect(page(ghost, "system_S_B")).toContain('#x1&lt;/span&gt;&lt;br/&gt;X1"');
    expect(page(ghost, "system_S_B")).toContain('#x2&lt;/span&gt;&lt;br/&gt;X2"');

    const ghostSystem = system(`
      system Shop { service A { domain D {}  -> Pay.Gate } }
      system Pay [external] { service Gate {}  service Pay [internal] {} }
    `);
    expect(badges(page(ghostSystem, "system_Shop_A"), "Pay", "container")).toBe("external");

    // The second block calls `Shop.A`, and the first one is called by it.
    const twoGhosts = system(`
      system Shop { service A { domain D {}  -> Pay.Other } }
      system Pay [s1] { label "Pay1"  service Other {} }
      system Pay [s2] { label "Pay2"  service Gate { -> Shop.A } }
    `);
    expect(page(twoGhosts, "system_Shop_A")).toContain('#s1&lt;/span&gt;&lt;br/&gt;Pay1"');
    expect(page(twoGhosts, "system_Shop_A")).toContain('#s2&lt;/span&gt;&lt;br/&gt;Pay2"');

    const resources = system(`
      system S { service A {
        domain D { usecase Place { resource Order [r0] {} }  entity Order [e1] {} }
        domain D1 { usecase U1 { resource Db.items [r1] } }
        domain D2 { usecase U2 { resource Db.items [r2] } }
        domain D3 { usecase U3 { resource Db.items } }
      } }
      database Db { table items {} }
    `);
    const tagsOn = (id: string) =>
      badges(page(resources, `system_S_A_${id}`), "Db.items", "resource");
    expect(badges(page(resources, "system_S_A_D"), "Order", "resource")).toBe("r0");
    expect(cells(page(resources, "system_S_A_D3"))).toContain("Db.items");
    expect([tagsOn("D1"), tagsOn("D2"), tagsOn("D3")]).toEqual(["r1", "r2", ""]);
  });

  it("keeps the badges of a deploy container whose id is qualified", () => {
    const xml = buildDrawio(
      parse(`
        service Foo [loose] {}
        system S { service Q { domain Foo {} } }
        deploy P {
          oci c { realizes Foo }
          oci d { realizes Q.Foo }
        }
      `),
      { view: "deploy" },
    );
    expect(badges(xml, "__unassigned__.Foo", "container")).toBe("loose");
  });

  it("gives a deploy unit no tag of the service that has its id", () => {
    const xml = buildDrawio(
      parse("system S { service api [external] {} } deploy P { oci api { realizes S.api } }"),
      { view: "deploy" },
    );
    expect(badges(xml, "api", "container")).toBe("external");
    expect(badges(xml, "api", "oci")).toBe("");
    expect(cells(xml)).toContain("api");
  });

  it("gives a model with nothing to draw no page", () => {
    expect(diagramIds(system("client App {}"))).toEqual([]);
  });
});

describe("buildDrawio — org view", () => {
  it("emits a single org page when there is one organization", () => {
    const krs = parse(`
      organization Acme {
        team Platform {
          member alice {}
          member bob {}
        }
      }
    `);
    const xml = buildDrawio(krs, { view: "org" });
    const ids = diagramIds(xml);
    expect(ids).toContain("org");
    // Members show up as cells with their ids
    expect(xml).toContain(`data-karasu-id="alice"`);
    expect(xml).toContain(`data-karasu-id="bob"`);
    // Team is a container
    expect(xml).toContain(`data-karasu-id="Platform"`);
    expect(xml).toContain(`data-karasu-kind="container"`);
  });

  it("emits one org page per organization when there are multiple", () => {
    const krs = parse(`
      organization Acme {
        team Platform { member alice {} }
      }
      organization Subsidiary {
        team Ops { member carol {} }
      }
    `);
    const xml = buildDrawio(krs, { view: "org" });
    const ids = diagramIds(xml);
    expect(ids).toContain("org_Acme");
    expect(ids).toContain("org_Subsidiary");
  });

  it("returns zero org pages when no organizations are defined", () => {
    const krs = parse(`system S {}`);
    const xml = buildDrawio(krs, { view: "org" });
    expect(diagramIds(xml)).toEqual([]);
  });
});

describe("buildDrawio — view:all", () => {
  it("bundles system drill-down, deploy, and org pages together", () => {
    const krs = parse(`
      system S {
        service Svc {
          domain D {}
        }
      }
      deploy "prod" {
        oci "svc-oci" { realizes Svc }
      }
      organization Acme {
        team T { member m {} }
      }
    `);
    const xml = buildDrawio(krs);
    const ids = diagramIds(xml);
    expect(ids).toContain("system");
    expect(ids).toContain("system_S");
    expect(ids).toContain("system_S_Svc");
    expect(ids).toContain("deploy");
    expect(ids).toContain("org");
  });
});

describe("buildDrawio — deploy container metadata (#2714)", () => {
  // The exporter looks metadata up by the container's id, and the metadata map
  // is keyed by the node's own id. A container id is quoted when a segment
  // carries the path separator, so the two id spaces have to be bridged where
  // the page is built or the cell silently loses its tags and annotations.
  const deployXml = (serviceDecl: string, realizes: string) =>
    buildDrawio(
      parse(`
system Weird {
  ${serviceDecl} [external] @deprecated {}
}
deploy prod {
  oci c { realizes ${realizes} }
}
`),
      { view: "deploy" },
    );

  it("keeps the annotations and tags of a node whose own id contains a dot", () => {
    const xml = deployXml('service "Shop.Api"', '"Shop.Api"');
    expect(xml).toContain("@deprecated");
    expect(xml).toContain("#external");
  });

  it("keeps them for an ordinary id too", () => {
    const xml = deployXml("service Api", "Api");
    expect(xml).toContain("@deprecated");
    expect(xml).toContain("#external");
  });

  it("gives each of two same-named services its own tags when the ids qualify", () => {
    // The container ids are `Shop.Api` / `Admin.Api` here (#2549). A bare-id
    // metadata map holds one entry for `Api`, so both cells would carry
    // whichever node was walked last; keying by path is what separates them.
    const xml = buildDrawio(
      parse(`
system Shop {
  service Api [external] {}
}
system Admin {
  service Api @deprecated {}
}
deploy prod {
  oci a { realizes Shop.Api }
  oci b { realizes Admin.Api }
}
`),
      { view: "deploy" },
    );
    // Cell ids are sanitized (`.` → `_`) and values XML-escaped, so match the
    // emitted shapes rather than the raw container id.
    const cellOf = (sanitizedId: string) =>
      [...xml.matchAll(/<mxCell id="([^"]+)" value="([^"]*)"/g)].find(
        (m) => m[1] === `deploy-${sanitizedId}`,
      )?.[2] ?? "";
    expect(cellOf("Shop_Api")).toContain("#external");
    expect(cellOf("Shop_Api")).not.toContain("@deprecated");
    expect(cellOf("Admin_Api")).toContain("@deprecated");
    expect(cellOf("Admin_Api")).not.toContain("#external");
  });
});

// draw.io adds a cell's geometry to its parent's origin, so a cell stored in any
// other frame opens outside the container it belongs to (#3884). Every page of
// every example is read back the way draw.io reads it.
describe("buildDrawio: nested cells open inside their parent", () => {
  interface Cell {
    id: string;
    parent: string;
    container: boolean;
    x: number;
    y: number;
    width: number;
    height: number;
  }

  function vertices(xml: string): Cell[] {
    const cell =
      /<mxCell id="([^"]*)"[^>]*? parent="([^"]*)" vertex="1"([^>]*)>\s*<mxGeometry x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/g;
    return [...xml.matchAll(cell)].map((m) => ({
      id: m[1]!,
      parent: m[2]!,
      container: m[3]!.includes('data-karasu-kind="container"'),
      x: Number(m[4]),
      y: Number(m[5]),
      width: Number(m[6]),
      height: Number(m[7]),
    }));
  }

  it("gives every page, and every card of a page, its own id (#3884)", async () => {
    const shared: string[] = [];
    for (const entry of await loadExampleCorpus()) {
      const xml = buildDrawio(entry.krsFile);
      const ids = [...diagramIds(xml), ...vertices(xml).map((c) => c.id)];
      const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
      if (repeated.length > 0) shared.push(`${entry.name}: ${repeated.join(", ")}`);
    }
    expect(shared).toEqual([]);
  }, 60_000);

  it("attaches an edge to the card it names when both ids are Japanese", () => {
    const krs = parse(`
      system S {
        service "編集" {}
        service "公開" {}
        service Web { -> "公開" }
      }
    `);
    const xml = buildDrawio(krs, { view: "system" });
    const target = /source="[^"]*-Web" target="([^"]*)"/.exec(xml)?.[1];
    expect(xml).toMatch(new RegExp(`<mxCell id="${target}"[^>]*data-karasu-id="公開"`));
    expect(xml).not.toMatch(new RegExp(`<mxCell id="${target}"[^>]*data-karasu-id="編集"`));
  });

  it("gives two systems whose ids differ only in punctuation their own pages", () => {
    const source = `
      system "a.b" { service X {} }
      system "a/b" { service Y {} }
    `;
    const ids = diagramIds(buildDrawio(parse(source), { view: "system" }));
    expect(ids).toEqual(["system", "system_a_b", "system_a_b_2"]);
  });

  it("spells an id with the letters, marks and digits of any script", () => {
    // Decomposed `が`: a letter and a combining mark.
    const xml = buildDrawio(parse('system "か\u3099注文２" { service A {} }'), { view: "system" });
    expect(diagramIds(xml)).toContain("system_か\u3099注文２");
  });

  it.each([
    ["a service named after its system", "Shop", "Shop"],
    ["two ids that differ only in punctuation", "a.b", "a/b"],
    ["a service spelled like the first root cell", "S", "0"],
    ["a service spelled like the second root cell", "S", "1"],
    // `か` with a voicing mark and with a semi-voicing mark, both decomposed.
    ["two ids that differ only in a combining mark", "か\u3099", "か\u309a"],
  ])("keeps the cells of %s apart", (_name, system, service) => {
    const krs = parse(`
      system "${system}" {
        service "${service}" {
          domain D { usecase U { resource R } -> E }
          domain E {}
        }
        service Other { -> "${service}" }
      }
    `);
    const pages = buildDrawio(krs, { view: "system" }).split("<diagram ").slice(1);
    for (const page of pages) {
      const ids = [...page.matchAll(/<mxCell id="([^"]*)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
    // On the system's page the edge ends on the service's card.
    const target = /source="[^"]*-Other" target="([^"]*)"/.exec(pages[1]!)?.[1];
    expect(pages[1]).toMatch(
      new RegExp(
        `<mxCell id="${target}"[^>]*data-karasu-id="${service}" data-karasu-kind="service"`,
      ),
    );
    // On the service's page its frame sits in the system's, and the cards in it.
    const cells = vertices(pages[2]!);
    const [outer, inner] = cells.filter((c) => c.container);
    expect(inner!.parent).toBe(outer!.id);
    expect(inner!.x).toBeLessThan(outer!.width);
    const domains = cells.filter((c) => /-[DE]$/.test(c.id));
    expect(domains.map((c) => c.parent)).toEqual([inner!.id, inner!.id]);
  });

  it("holds for every container and card of every example", async () => {
    const outside: string[] = [];
    let nestedContainers = 0;
    for (const entry of await loadExampleCorpus()) {
      const cells = vertices(buildDrawio(entry.krsFile));
      const byId = new Map(cells.map((c) => [c.id, c]));
      for (const cell of cells) {
        const parent = byId.get(cell.parent);
        if (!parent) continue;
        if (cell.container) nestedContainers++;
        const fits =
          cell.x >= 0 &&
          cell.y >= 0 &&
          cell.x + cell.width <= parent.width + 1e-6 &&
          cell.y + cell.height <= parent.height + 1e-6;
        if (!fits) outside.push(`${entry.name}: ${cell.id} in ${parent.id}`);
      }
    }
    expect(nestedContainers).toBeGreaterThan(0);
    expect(outside).toEqual([]);
  }, 60_000);
});

// An edge's end can be a container's frame rather than a card. Those edges were
// left out, which on the deploy page is all of them.
describe("buildDrawio: an edge that ends on a container", () => {
  /** Every edge of a page as `source kind:id -> target kind:id`. */
  function edges(page: string): string[] {
    const name = new Map(
      [
        ...page.matchAll(
          /<mxCell id="([^"]*)"[^>]*data-karasu-id="([^"]*)" data-karasu-kind="([^"]*)"/g,
        ),
      ].map((m) => [m[1], `${m[3]}:${m[2]}`]),
    );
    return [...page.matchAll(/ source="([^"]*)" target="([^"]*)"/g)].map(
      (m) => `${name.get(m[1])} -> ${name.get(m[2])}`,
    );
  }

  it("joins the containers of the deploy page, not the units named like them", () => {
    const krs = parse(`
      system S { service A {} service B {} A -> B "calls" }
      deploy prod {
        oci B { realizes A }
        oci A { realizes B }
      }
    `);
    expect(edges(buildDrawio(krs, { view: "deploy" }))).toEqual(["container:A -> container:B"]);
  });

  it.each([
    ["and a card has the frame's name", "Order"],
    ["and no card has", "Entry"],
  ])("joins every caller of a drill-down to the frame, when they stack tall %s", (_n, entry) => {
    const callers = ["U1", "U2", "U3", "U4", "U5", "U6"];
    const krs = parse(`
      system S {
        ${callers.map((u) => `user ${u} {}`).join("\n")}
        service Order { domain ${entry} { usecase U { resource R } } }
        ${callers.map((u) => `${u} -> Order`).join("\n")}
      }
    `);
    const page = buildDrawio(krs, { view: "system" }).split("<diagram ")[3]!;
    expect(page).toContain('id="system_S_Order"');
    expect(edges(page)).toEqual(callers.map((u) => `user:${u} -> container:Order`));
  });

  it("joins an edge to the card when the frame around it has the same name", () => {
    const krs = parse(`
      system S {
        service Order {
          domain Order { usecase U { resource R } }
          domain Pay { usecase V { resource Q } }
          Pay -> Order
        }
      }
    `);
    const page = buildDrawio(krs, { view: "system" }).split("<diagram ")[3]!;
    expect(page).toContain('id="system_S_Order"');
    expect(edges(page)).toEqual(["domain:Pay -> domain:Order"]);
  });

  it("joins an edge between two systems to the cards of each (#4139)", () => {
    // Both systems hold an `Api`, so only the system tells the two cards apart.
    const krs = parse(`
      system One { service Api { -> Two.Api "calls" } }
      system Two { service Api {} }
    `);
    const root = buildDrawio(krs, { view: "system" }).split("<diagram ")[1]!;
    const [edge] = [...root.matchAll(/ source="([^"]*)" target="([^"]*)"/g)];
    expect(edge).toBeDefined();
    const systemOf = (cell: string) =>
      new RegExp(`<mxCell id="${cell}"[^>]*parent="([^"]*)"`).exec(root)?.[1];
    expect(systemOf(edge![1]!)).not.toBe(systemOf(edge![2]!));
    expect(edges(root)).toEqual(["service:Api -> service:Api"]);
  });
});
