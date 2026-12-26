import { describe, it, expect, beforeEach } from "vitest";
import {
  buildDrillDownSvg,
  buildDrillDownSvgOrg,
  buildAllViewsSvg,
  bundleSingleLevelViews,
  renderEntityView,
} from "./drill-down-svg.js";
import { buildAllLayersSvg, buildAllLayersSvgOrg } from "./all-layers-svg.js";
import { anchorId } from "./svg-renderer.js";
import { Parser } from "../parser/parser.js";
import { resetRegistryToBuiltins } from "./shapes.js";

beforeEach(() => {
  resetRegistryToBuiltins();
});

const ONE_LEVEL = `
system ECommerce {
  service OrderService { label "Order" }
  service PaymentService { label "Payment" }
}
`;

const TWO_LEVEL = `
system ECommerce {
  service OrderService {
    label "Order"
    domain OrderDomain { label "Order Domain" }
    domain ShippingDomain { label "Shipping Domain" }
  }
  service PaymentService { label "Payment" }
}
`;

const THREE_LEVEL = `
system ECommerce {
  service OrderService {
    label "Order"
    domain OrderDomain {
      label "Order Domain"
      usecase CreateOrder { label "Create Order" }
    }
  }
}
`;

describe("buildDrillDownSvg", () => {
  it("returns placeholder for empty source", () => {
    const krsFile = Parser.parse("system Empty {}").value;
    const { svg } = buildDrillDownSvg(krsFile);
    expect(svg).toContain("No diagram");
  });

  it("single-level: produces krs-system-root, no back buttons", () => {
    const krsFile = Parser.parse(ONE_LEVEL).value;
    const { svg } = buildDrillDownSvg(krsFile);

    expect(svg).toContain('id="krs-system-root"');
    // No back button elements rendered (CSS class definitions are still present)
    expect(svg).not.toContain('<g class="krs-back-button"');
    // No child levels — only root
    expect(svg).not.toContain('id="krs-system-OrderService"');
  });

  // The drill-down level id MUST come from the shared `anchorId` grammar so it
  // stays portable with the SPA hash (TPL-1827, docs/spec/permalink.md).
  it("level id follows the anchorId grammar (id sanitized, not the label)", () => {
    const krsFile = Parser.parse(`
system ECommerce {
  service "order/svc" {
    label "Order"
    domain D { label "D" }
  }
}
`).value;
    const { svg } = buildDrillDownSvg(krsFile);
    expect(svg).toContain(`id="${anchorId("system", "order/svc")}"`);
    expect(svg).toContain(`href="#${anchorId("system", "order/svc")}"`);
  });

  it("two-level: root + child view, <a> links in root", () => {
    const krsFile = Parser.parse(TWO_LEVEL).value;
    const { svg } = buildDrillDownSvg(krsFile);

    expect(svg).toContain('id="krs-system-root"');
    expect(svg).toContain('id="krs-system-OrderService"');
    // Root should link to OrderService
    expect(svg).toContain('href="#krs-system-OrderService"');
    // PaymentService has no children — no link to it
    expect(svg).not.toContain('id="krs-system-PaymentService"');
    // OrderService level should have a back button element
    const orderIdx = svg.indexOf('id="krs-system-OrderService"');
    const backIdx = svg.indexOf('<g class="krs-back-button"', orderIdx);
    expect(backIdx).toBeGreaterThan(orderIdx);
  });

  // #2044: SVG paints in document order, so the back button must be emitted
  // AFTER innerContent — innerContent opens with the opaque level canvas <rect>,
  // and a back button painted before it is buried (invisible & unclickable).
  it("two-level: back button paints on top of the level canvas rect", () => {
    const krsFile = Parser.parse(TWO_LEVEL).value;
    const { svg } = buildDrillDownSvg(krsFile);

    const orderIdx = svg.indexOf('id="krs-system-OrderService"');
    const nextLevelIdx = svg.indexOf('<g id="krs-system-', orderIdx + 1);
    const region = svg.slice(orderIdx, nextLevelIdx === -1 ? undefined : nextLevelIdx);
    const firstRectIdx = region.indexOf("<rect");
    const backIdx = region.indexOf('<g class="krs-back-button"');
    expect(firstRectIdx).toBeGreaterThanOrEqual(0);
    // Back button comes after the canvas rect → last painter wins the hit test.
    expect(backIdx).toBeGreaterThan(firstRectIdx);
  });

  it("three-level: recursively generates all levels", () => {
    const krsFile = Parser.parse(THREE_LEVEL).value;
    const { svg } = buildDrillDownSvg(krsFile);

    expect(svg).toContain('id="krs-system-root"');
    expect(svg).toContain('id="krs-system-OrderService"');
    expect(svg).toContain('id="krs-system-OrderDomain"');
    // OrderDomain level links back to OrderService
    const domainIdx = svg.indexOf('id="krs-system-OrderDomain"');
    const backHref = svg.indexOf('href="#krs-system-OrderService"', domainIdx);
    expect(backHref).toBeGreaterThan(domainIdx);
  });

  it("omits data-edge-label for synthesized W/R usecase→resource edges", () => {
    const krs = `
system ECPlatform {
  database OrderDB {
    table OrderTable {}
  }
  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable {
          operations create
        }
      }
    }
  }
}
`;
    const krsFile = Parser.parse(krs).value;
    const { svg } = buildDrillDownSvg(krsFile);

    // The W marker is still drawn on the canvas...
    expect(svg).toContain(">W</text>");
    // ...but is not exported as an authored label.
    expect(svg).not.toContain("data-edge-label");
  });

  it("includes CSS :target rules", () => {
    const krsFile = Parser.parse(TWO_LEVEL).value;
    const { svg } = buildDrillDownSvg(krsFile);

    expect(svg).toContain(".krs-view { display: none; }");
    expect(svg).toContain(
      ".krs-view:target, .krs-view:has(> .krs-anchor:target) { display: block; }",
    );
    expect(svg).toContain(".krs-root-level { display: block; }");
  });

  it("each level has its own viewBox nested svg", () => {
    const krsFile = Parser.parse(TWO_LEVEL).value;
    const { svg } = buildDrillDownSvg(krsFile);

    // Each level should have an inner <svg viewBox="...">
    const matches = [...svg.matchAll(/viewBox="[^"]+"/g)];
    // At least two viewBox values (root + OrderService level)
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });
});

// #4354: a bundle asked only the first system whether there was anything to draw.
describe("system bundles when the first system is empty", () => {
  const BUILDERS = [
    ["buildDrillDownSvg", buildDrillDownSvg],
    ["buildAllLayersSvg", buildAllLayersSvg],
    ["buildAllViewsSvg", buildAllViewsSvg],
  ] as const;
  const LATER = "service Web { domain Orders { usecase Place {} } }";
  const MODELS = [
    ["a later system", `system Legacy {}\nsystem Shop { ${LATER} }`],
    ["a second block of the same id", `system Legacy {}\nsystem Legacy { ${LATER} }`],
    ["a top-level service", `system Legacy {}\n${LATER}`],
  ] as const;

  it.each(
    BUILDERS.flatMap(([name, build]) => MODELS.map(([m, krs]) => [name, m, build, krs] as const)),
  )("%s draws every level of %s", (_name, _model, build, krs) => {
    const { svg } = build(Parser.parse(krs).value);
    expect(svg).not.toContain("No diagram");
    for (const id of ["Web", "Orders", "Place"]) expect(svg).toContain(`data-node-id="${id}"`);
  });

  it.each([BUILDERS[0], BUILDERS[2]])("%s links to levels it holds", (_name, build) => {
    const { svg } = build(Parser.parse(MODELS[0][1]).value);
    const ids = new Set([...svg.matchAll(/<g id="(krs-[^"]+)"/g)].map((m) => m[1]));
    const links = [...svg.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    expect(links).toEqual(expect.arrayContaining(["krs-system-Web", "krs-system-Orders"]));
    expect(links.filter((link) => !ids.has(link))).toEqual([]);
  });

  it("buildAllViewsSvg opens on the System tab, ahead of the other views", () => {
    const krs = `${MODELS[0][1]}\norganization O { team T {} }`;
    const { svg } = buildAllViewsSvg(Parser.parse(krs).value);
    expect(opensOn(svg)).toEqual({ panes: ["system"], activeTab: "system" });
    expect(svg).toContain('<a href="#krs-system-root"><g class="krs-tab krs-tab--system">');
  });

  it.each(BUILDERS)(
    "%s still says there is no diagram when every system is empty",
    (_name, build) => {
      const { svg } = build(Parser.parse("system A {}\nsystem B {}").value);
      expect(svg).toContain("No diagram");
    },
  );
});

describe("buildDrillDownSvg with top-level services", () => {
  it("renders an orphan service inside an Unassigned frame when no system wraps it", () => {
    const krsFile = Parser.parse(
      `service ECommerce { domain Orders { usecase ManageOrders { label "注文管理" } } }`,
    ).value;
    const { svg } = buildDrillDownSvg(krsFile);
    expect(svg).not.toContain("No diagram");
    expect(svg).toContain("Unassigned");
    expect(svg).toContain('data-node-id="ECommerce"');
    // Drill-down page for the orphan service is produced so clicking it works
    expect(svg).toContain('id="krs-system-ECommerce"');
    expect(svg).toContain('data-node-id="Orders"');
    // ...and the domain inside it drills further down to its usecase.
    expect(svg).toContain('data-node-id="ManageOrders"');
  });

  it("renders orphan service in Unassigned frame alongside an existing system frame", () => {
    const krsFile = Parser.parse(`
service Standalone { label "単独" }
system ECPlatform { service ECommerce {} }
    `).value;
    const { svg } = buildDrillDownSvg(krsFile);
    expect(svg).toContain("ECPlatform");
    expect(svg).toContain("Unassigned");
    expect(svg).toContain('data-node-id="Standalone"');
    expect(svg).toContain('data-node-id="ECommerce"');
  });
});

describe("buildDrillDownSvg with top-level infra blocks", () => {
  it("renders an orphan database inside an Unassigned frame when no system wraps it", () => {
    const krsFile = Parser.parse(
      `database OrderDB { label "注文DB" table OrdersTable { label "orders" } }`,
    ).value;
    const { svg } = buildDrillDownSvg(krsFile);
    expect(svg).not.toContain("No diagram");
    expect(svg).toContain("Unassigned");
    expect(svg).toContain('data-node-id="OrderDB"');
  });

  it("renders orphan database alongside an existing system frame", () => {
    const krsFile = Parser.parse(`
database OrderDB {}
system ECPlatform { service ECommerce {} }
    `).value;
    const { svg } = buildDrillDownSvg(krsFile);
    expect(svg).toContain("ECPlatform");
    expect(svg).toContain("Unassigned");
    expect(svg).toContain('data-node-id="OrderDB"');
    expect(svg).toContain('data-node-id="ECommerce"');
  });

  it("renders a zero-system file with only database/queue/storage", () => {
    const krsFile = Parser.parse(`
database OrderDB {}
queue EventQueue {}
storage FileStore {}
    `).value;
    const { svg } = buildDrillDownSvg(krsFile);
    expect(svg).not.toContain("No diagram");
    expect(svg).toContain("Unassigned");
    expect(svg).toContain('data-node-id="OrderDB"');
    expect(svg).toContain('data-node-id="EventQueue"');
    expect(svg).toContain('data-node-id="FileStore"');
  });

  it("produces a drill-down page for a top-level database so its table children are reachable", () => {
    const krsFile = Parser.parse(
      `database OrderDB { table OrdersTable { label "orders" } table PaymentsTable { label "payments" } }`,
    ).value;
    const { svg } = buildDrillDownSvg(krsFile);
    // The drill-down page for OrderDB must exist so clicking the node navigates into it
    expect(svg).toContain('id="krs-system-OrderDB"');
    // Both table children must be visible inside that drill-down level
    expect(svg).toContain('data-node-id="OrdersTable"');
    expect(svg).toContain('data-node-id="PaymentsTable"');
  });
});

describe("buildDrillDownSvg with styleSource", () => {
  it("applies styleSource to the rendered output", () => {
    const krsFile = Parser.parse(ONE_LEVEL).value;
    const styleSource = `service { color: #FF0000; }`;
    const withStyle = buildDrillDownSvg(krsFile, styleSource);
    const without = buildDrillDownSvg(krsFile);

    // The style should change the output
    expect(withStyle.svg).not.toEqual(without.svg);
    // Custom color should appear in the styled SVG
    expect(withStyle.svg).toContain("#FF0000");
    expect(withStyle.diagnostics).toEqual([]);
  });
});

describe("buildDrillDownSvg diagnostics", () => {
  it("returns diagnostics for malformed style source", () => {
    const krsFile = Parser.parse(ONE_LEVEL).value;
    // "service" selector without braces triggers expect(LeftBrace) diagnostic
    const result = buildDrillDownSvg(krsFile, "service color: red;");

    expect(result.diagnostics.length).toBeGreaterThan(0);
    // SVG should still render (best-effort)
    expect(result.svg).toContain("<svg");
  });

  it("returns empty diagnostics when no style source", () => {
    const krsFile = Parser.parse(ONE_LEVEL).value;
    const result = buildDrillDownSvg(krsFile);

    expect(result.diagnostics).toEqual([]);
  });
});

describe("buildAllLayersSvg with styleSource", () => {
  it("applies styleSource to the rendered output", () => {
    const krsFile = Parser.parse(ONE_LEVEL).value;
    const styleSource = `service { color: #00FF00; }`;
    const withStyle = buildAllLayersSvg(krsFile, styleSource);
    const without = buildAllLayersSvg(krsFile);

    expect(withStyle.svg).not.toEqual(without.svg);
    expect(withStyle.svg).toContain("#00FF00");
    expect(withStyle.diagnostics).toEqual([]);
  });
});

const ORG_FLAT = `
organization Acme {
  team Frontend { label "Frontend" }
  team Backend { label "Backend" }
}
`;

const ORG_TWO_LEVEL = `
organization Acme {
  team Engineering {
    label "Engineering"
    team Frontend { label "Frontend" }
    team Backend { label "Backend" }
  }
  team Design { label "Design" }
}
`;

const ORG_THREE_LEVEL = `
organization Acme {
  team Engineering {
    label "Engineering"
    team Platform {
      label "Platform"
      team Infra { label "Infra" }
    }
  }
}
`;

describe("buildDrillDownSvgOrg", () => {
  it("returns placeholder for empty org", () => {
    const krsFile = Parser.parse("system Empty {}").value;
    const { svg } = buildDrillDownSvgOrg(krsFile);
    expect(svg).toContain("No org diagram");
  });

  it("flat org: produces krs-org-root, no drill-down links", () => {
    const krsFile = Parser.parse(ORG_FLAT).value;
    const { svg } = buildDrillDownSvgOrg(krsFile);

    expect(svg).toContain('id="krs-org-root"');
    // No child levels — teams have no sub-teams
    expect(svg).not.toContain('id="krs-org-Acme.Frontend"');
    expect(svg).not.toContain('id="krs-org-Acme.Backend"');
    // No back button
    expect(svg).not.toContain('<g class="krs-back-button"');
  });

  it("two-level: root + child view, <a> links for drillable teams", () => {
    const krsFile = Parser.parse(ORG_TWO_LEVEL).value;
    const { svg } = buildDrillDownSvgOrg(krsFile);

    expect(svg).toContain('id="krs-org-root"');
    expect(svg).toContain('id="krs-org-Acme.Engineering"');
    // Root links to Engineering (has sub-teams)
    expect(svg).toContain('href="#krs-org-Acme.Engineering"');
    // Design has no sub-teams and no members — no level for it
    expect(svg).not.toContain('id="krs-org-Acme.Design"');
    // Engineering level has back button
    const engIdx = svg.indexOf('id="krs-org-Acme.Engineering"');
    const backIdx = svg.indexOf('<g class="krs-back-button"', engIdx);
    expect(backIdx).toBeGreaterThan(engIdx);
  });

  it("three-level: recursively generates all levels", () => {
    const krsFile = Parser.parse(ORG_THREE_LEVEL).value;
    const { svg } = buildDrillDownSvgOrg(krsFile);

    expect(svg).toContain('id="krs-org-root"');
    expect(svg).toContain('id="krs-org-Acme.Engineering"');
    expect(svg).toContain('id="krs-org-Acme.Platform"');
    // Infra has no sub-teams and no members — no level
    expect(svg).not.toContain('id="krs-org-Acme.Infra"');
    // Platform level back button links to Engineering
    const platformIdx = svg.indexOf('id="krs-org-Acme.Platform"');
    const backHref = svg.indexOf('href="#krs-org-Acme.Engineering"', platformIdx);
    expect(backHref).toBeGreaterThan(platformIdx);
  });

  it("team with members is drillable even without sub-teams", () => {
    const krsFile = Parser.parse(`
organization Acme {
  team Engineering {
    label "Engineering"
    member alice { label "Alice" }
  }
  team Design { label "Design" }
}
`).value;
    const { svg } = buildDrillDownSvgOrg(krsFile);

    expect(svg).toContain('id="krs-org-root"');
    // Engineering has a member → drillable
    expect(svg).toContain('id="krs-org-Acme.Engineering"');
    expect(svg).toContain('href="#krs-org-Acme.Engineering"');
    // Design has no members and no sub-teams → not drillable
    expect(svg).not.toContain('id="krs-org-Acme.Design"');
    // Engineering level has back button
    const engIdx = svg.indexOf('id="krs-org-Acme.Engineering"');
    const backIdx = svg.indexOf('<g class="krs-back-button"', engIdx);
    expect(backIdx).toBeGreaterThan(engIdx);
  });

  it("includes CSS :target rules", () => {
    const krsFile = Parser.parse(ORG_TWO_LEVEL).value;
    const { svg } = buildDrillDownSvgOrg(krsFile);

    expect(svg).toContain(".krs-view { display: none; }");
    expect(svg).toContain(
      ".krs-view:target, .krs-view:has(> .krs-anchor:target) { display: block; }",
    );
    expect(svg).toContain(".krs-root-level { display: block; }");
  });
});

describe("buildDrillDownSvgOrg with styleSource", () => {
  it("applies styleSource to the rendered output", () => {
    const krsFile = Parser.parse(ORG_TWO_LEVEL).value;
    const styleSource = `team { color: #FF00FF; }`;
    const withStyle = buildDrillDownSvgOrg(krsFile, styleSource);
    const without = buildDrillDownSvgOrg(krsFile);

    expect(withStyle.svg).not.toEqual(without.svg);
    expect(withStyle.svg).toContain("#FF00FF");
    expect(withStyle.diagnostics).toEqual([]);
  });
});

// Tests for assembleAllLayersSvg (via buildAllLayersSvg / buildAllLayersSvgOrg)
describe("buildAllLayersSvg", () => {
  it("returns placeholder for empty source", () => {
    const krsFile = Parser.parse("system Empty {}").value;
    const { svg } = buildAllLayersSvg(krsFile);
    expect(svg).toContain("No diagram");
  });

  it("single-level: one section, no separator line", () => {
    const krsFile = Parser.parse(ONE_LEVEL).value;
    const { svg } = buildAllLayersSvg(krsFile);

    // Section label for root
    expect(svg).toContain("ECommerce");
    // No separator line (only one level)
    expect(svg).not.toContain('stroke="#1E293B"');
    // Dark background
    expect(svg).toContain("#0F172A");
  });

  it("two-level: two sections with separator line between them", () => {
    const krsFile = Parser.parse(TWO_LEVEL).value;
    const { svg } = buildAllLayersSvg(krsFile);

    // Both section labels present
    expect(svg).toContain("ECommerce");
    expect(svg).toContain("ECommerce › Order");
    // Separator line appears between sections
    expect(svg).toContain('stroke="#1E293B"');
  });

  it("three-level: three sections with path labels", () => {
    const krsFile = Parser.parse(THREE_LEVEL).value;
    const { svg } = buildAllLayersSvg(krsFile);

    expect(svg).toContain("ECommerce");
    expect(svg).toContain("ECommerce › Order");
    expect(svg).toContain("ECommerce › Order › Order Domain");
  });

  it("is a valid outer SVG with background style", () => {
    const krsFile = Parser.parse(ONE_LEVEL).value;
    const { svg } = buildAllLayersSvg(krsFile);

    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain('style="background:#0F172A"');
  });
});

describe("buildAllLayersSvgOrg", () => {
  it("returns placeholder for empty org", () => {
    const krsFile = Parser.parse("system Empty {}").value;
    const { svg } = buildAllLayersSvgOrg(krsFile);
    expect(svg).toContain("No org diagram");
  });

  it("renders a section for each team including leaf teams", () => {
    // ORG_FLAT has 2 leaf teams → root + Frontend + Backend = 3 sections with separators
    const krsFile = Parser.parse(ORG_FLAT).value;
    const { svg } = buildAllLayersSvgOrg(krsFile);

    expect(svg).toContain("Acme");
    expect(svg).toContain("Frontend");
    expect(svg).toContain("Backend");
    // Multiple sections → separator lines present
    expect(svg).toContain('stroke="#1E293B"');
    expect(svg).toContain("#0F172A");
  });

  it("two-level: path labels include team name", () => {
    const krsFile = Parser.parse(ORG_TWO_LEVEL).value;
    const { svg } = buildAllLayersSvgOrg(krsFile);

    expect(svg).toContain("Acme");
    expect(svg).toContain("Engineering");
    expect(svg).toContain("Frontend");
    expect(svg).toContain('stroke="#1E293B"');
  });

  it("is a valid outer SVG with background style", () => {
    const krsFile = Parser.parse(ORG_FLAT).value;
    const { svg } = buildAllLayersSvgOrg(krsFile);

    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain('style="background:#0F172A"');
  });

  it("applies styleSource to the rendered output", () => {
    const krsFile = Parser.parse(ORG_FLAT).value;
    const styleSource = `team { color: #ABCDEF; }`;
    const withStyle = buildAllLayersSvgOrg(krsFile, styleSource);
    const without = buildAllLayersSvgOrg(krsFile);

    expect(withStyle.svg).not.toEqual(without.svg);
    expect(withStyle.svg).toContain("#ABCDEF");
    expect(withStyle.diagnostics).toEqual([]);
  });
});

// ─── buildAllViewsSvg ────────────────────────────────────────────────────────

const SYSTEM_ONLY = `
system ECommerce {
  service OrderService { label "Order" }
  service PaymentService { label "Payment" }
}
`;

const SYSTEM_WITH_DEPLOY = `
system ECommerce {
  service OrderService { label "Order" }
}

deploy Production {
  oci AppServer { label "App Server" }
}
`;

const ALL_THREE_VIEWS = `
system ECommerce {
  service OrderService { label "Order" }
}

deploy Production {
  oci AppServer { label "App Server" }
}

organization Acme {
  team Engineering { label "Engineering" }
}
`;

const SYSTEM_WITH_DRILLDOWN = `
system ECommerce {
  service OrderService {
    label "Order"
    domain OrderDomain { label "Order Domain" }
  }
}
`;

describe("buildAllViewsSvg entity views (#1870)", () => {
  const ENTITY_KRS = `
system EC {
  service OrderService {
    domain Ordering {
      usecase PlaceOrder {}
      entity Order {
        Order -> Customer "placed by"
      }
    }
  }
  service CustomerService {
    domain Customers {
      entity Customer {}
    }
  }
}
`;
  it("emits a per-domain entity view level anchored #krs-entity-<domainId>", () => {
    const krsFile = Parser.parse(ENTITY_KRS).value;
    const { svg } = buildAllViewsSvg(krsFile);
    expect(svg).toContain(`id="${anchorId("entity", "Ordering")}"`);
    expect(svg).toContain(`id="${anchorId("entity", "Customers")}"`);
  });

  it("emits the entity view in the standalone system drill-down export too", () => {
    // The app exports a standalone system drill-down SVG (`-drilldown.svg`) via
    // buildDrillDownSvg; the #krs-entity-<domainId> fragment must resolve there,
    // not only in the all-views bundle.
    const svg = buildDrillDownSvg(Parser.parse(ENTITY_KRS).value).svg;
    const gIds = new Set([...svg.matchAll(/<g id="(krs-[A-Za-z0-9_-]+)"/g)].map((m) => m[1]));
    expect(gIds.has(anchorId("entity", "Ordering"))).toBe(true);
    // Back navigation target resolves within the same standalone SVG.
    expect(gIds.has(anchorId("system", "Ordering"))).toBe(true);
    // The entity nodes render inside the entity level.
    const start = svg.indexOf(`id="${anchorId("entity", "Ordering")}"`);
    expect(svg.slice(start, start + 6000)).toContain('data-node-id="Order"');
  });

  it("renders the domain's entities inside its entity view", () => {
    const krsFile = Parser.parse(ENTITY_KRS).value;
    const { svg } = buildAllViewsSvg(krsFile);
    const start = svg.indexOf(`id="${anchorId("entity", "Ordering")}"`);
    const segment = svg.slice(start, start + 4000);
    expect(segment).toContain('data-node-id="Order"');
  });

  // #2044: the entity level's back button must paint after its canvas rect too.
  it("entity view back button paints on top of the level canvas rect", () => {
    const krsFile = Parser.parse(ENTITY_KRS).value;
    const { svg } = buildAllViewsSvg(krsFile);
    const start = svg.indexOf(`id="${anchorId("entity", "Ordering")}"`);
    const nextLevel = svg.indexOf('<g id="krs-', start + 1);
    const region = svg.slice(start, nextLevel === -1 ? undefined : nextLevel);
    const firstRectIdx = region.indexOf("<rect");
    const backIdx = region.indexOf('<g class="krs-back-button"');
    expect(firstRectIdx).toBeGreaterThanOrEqual(0);
    expect(backIdx).toBeGreaterThan(firstRectIdx);
  });

  it("emits an entity view for a domain placed directly under the system (no service)", () => {
    // `.krs language v2.0` (#2677) rejects domain-in-domain, so the former
    // deep-nesting fixture is no longer a valid model. The depth-independence
    // of the entity-view walk is now exercised by the shallowest legal
    // placement (system → domain) against ENTITY_KRS's system → service → domain.
    const krsFile = Parser.parse(`
system EC {
  domain Ordering {
    entity Order {}
  }
}
`).value;
    const { svg } = buildAllViewsSvg(krsFile);
    expect(svg).toContain(`id="${anchorId("entity", "Ordering")}"`);
  });

  it("does not emit an entity view for a domain with no entities", () => {
    const krsFile = Parser.parse(`
system EC {
  service S {
    domain D {
      usecase U {}
    }
  }
}
`).value;
    const { svg } = buildAllViewsSvg(krsFile);
    expect(svg).not.toContain(`id="${anchorId("entity", "D")}"`);
  });

  it("does not emit a dead drill link to an entity-only domain", () => {
    // An entity-only domain renders an empty usecase view, so no
    // #krs-system-<domain> level is emitted. The parent system view must not
    // advertise a drill link to it (clicking would bounce back to root).
    const krsFile = Parser.parse(`
system Shop {
  service Catalog {
    domain Products {
      entity Product {}
      entity Category {}
    }
    domain Orders {
      usecase PlaceOrder {}
      entity Order {}
    }
  }
}
`).value;
    const { svg } = buildAllViewsSvg(krsFile);
    const linkTargets = new Set(
      [...svg.matchAll(/href="#(krs-[A-Za-z0-9_-]+)"/g)].map((m) => m[1]),
    );
    const gIds = new Set([...svg.matchAll(/<g id="(krs-[A-Za-z0-9_-]+)"/g)].map((m) => m[1]));
    // No drill link points at the entity-only domain's (never-emitted) level.
    expect(linkTargets.has(anchorId("system", "Products"))).toBe(false);
    // Every drill link resolves to a real level.
    for (const target of linkTargets) {
      expect(gIds.has(target)).toBe(true);
    }
    // The entity view itself is still emitted (reachable via the fragment).
    expect(gIds.has(anchorId("entity", "Products"))).toBe(true);
  });

  it("does not change the bundle canvas size vs the same model without entities", () => {
    // Entity views are fragment-only in v1 and must not rescale shipped views.
    // The two models share an identical usecase/system view (entities are
    // excluded from it), so only the entity levels differ.
    const withEntities = Parser.parse(`
system EC {
  service OrderService {
    domain Ordering {
      usecase PlaceOrder {}
      entity Order {
        Order -> LineItem "has"
      }
      entity LineItem {}
    }
  }
}
`).value;
    const withoutEntities = Parser.parse(`
system EC {
  service OrderService {
    domain Ordering {
      usecase PlaceOrder {}
    }
  }
}
`).value;
    const dims = (svg: string) =>
      svg
        .match(/viewBox="0 0 (\d+) (\d+)"/)
        ?.slice(1, 3)
        .join("x");
    expect(dims(buildAllViewsSvg(withEntities).svg)).toBe(
      dims(buildAllViewsSvg(withoutEntities).svg),
    );
  });
});

describe("renderEntityView (#1907)", () => {
  const ENTITY_KRS = `
system EC {
  service OrderService {
    domain Ordering {
      usecase PlaceOrder {}
      entity Order {
        Order -> LineItem "has"
      }
      entity LineItem {}
    }
  }
}
`;

  it("renders the drilled domain's entities and intra-domain relation, not usecases", () => {
    const krsFile = Parser.parse(ENTITY_KRS).value;
    const result = renderEntityView(krsFile, ["OrderService", "Ordering"]);
    expect(result.hasContent).toBe(true);
    expect(result.svg).toContain('data-node-id="Order"');
    expect(result.svg).toContain('data-node-id="LineItem"');
    // Usecases belong to the usecase view, not the entity view.
    expect(result.svg).not.toContain('data-node-id="PlaceOrder"');
  });

  it("resolves the path with or without the leading system id", () => {
    const krsFile = Parser.parse(ENTITY_KRS).value;
    const withSystem = renderEntityView(krsFile, ["EC", "OrderService", "Ordering"]).svg;
    const withoutSystem = renderEntityView(krsFile, ["OrderService", "Ordering"]).svg;
    expect(withSystem).toContain('data-node-id="Order"');
    expect(withoutSystem).toContain('data-node-id="Order"');
  });

  it("returns the empty-diagram placeholder for a domain with no entities", () => {
    const krsFile = Parser.parse(`
system EC {
  service S {
    domain D {
      usecase U {}
    }
  }
}
`).value;
    const result = renderEntityView(krsFile, ["S", "D"]);
    expect(result.hasContent).toBe(false);
    expect(result.svg).not.toContain('data-node-id="U"');
  });

  it("returns the placeholder (hasContent false) when the path does not resolve to a domain", () => {
    const krsFile = Parser.parse(ENTITY_KRS).value;
    // Path points at a service, not a domain.
    const result = renderEntityView(krsFile, ["OrderService"]);
    expect(result.hasContent).toBe(false);
    expect(result.svg).not.toContain('data-node-id="Order"');
  });

  it("renders a cross-domain foreign entity as a muted ghost (#1911)", () => {
    const krsFile = Parser.parse(`
system EC {
  service OrderService {
    domain Ordering {
      entity Order {
        Order -> Customers.Customer "placed by"
      }
    }
  }
  service CustomerService {
    domain Customers {
      entity Customer {}
    }
  }
}
`).value;
    const result = renderEntityView(krsFile, ["OrderService", "Ordering"]);
    expect(result.hasContent).toBe(true);
    // The foreign entity is drawn (keyed by its qualified id) …
    expect(result.svg).toContain('data-node-id="Customers.Customer"');
    // … inside the muted ghost group (opacity driven by layoutNode.ghost, not a
    // tag/style lookup — the approach rejected in PR 2a review).
    expect(result.svg).toContain('class="ghost-nodes" opacity="0.3"');
  });
});

/**
 * What a bundle shows without a URL fragment: the drawn panes whose hiding rule
 * needs a targeted level, and the tab its stylesheet marks.
 */
function opensOn(svg: string): { panes: string[]; activeTab: string | undefined } {
  const noTarget = "svg:not(:has(.krs-view:target, .krs-anchor:target))";
  const drawn = [...svg.matchAll(/class="krs-pane krs-pane--(\w+)"/g)].map((m) => m[1]);
  return {
    panes: drawn.filter((view) => {
      const rule = svg.split("\n").find((l) => l.includes(`.krs-pane--${view} { display: none; }`));
      return rule === undefined || rule.trim().startsWith("svg:has(.krs-view:target");
    }),
    activeTab: svg
      .split("\n")
      .find((l) => l.includes(`${noTarget} .krs-tab--`))
      ?.match(/krs-tab--(\w+)/)?.[1],
  };
}

describe("buildAllViewsSvg", () => {
  it("returns placeholder for empty file", () => {
    const krsFile = Parser.parse("system Empty {}").value;
    const { svg } = buildAllViewsSvg(krsFile);
    expect(svg).toContain("No diagram");
  });

  it("system only: system tab enabled, deploy/org tabs disabled", () => {
    const krsFile = Parser.parse(SYSTEM_ONLY).value;
    const { svg } = buildAllViewsSvg(krsFile);

    // System pane exists
    expect(svg).toContain('id="krs-system-root"');
    // System tab is enabled (has anchor link)
    expect(svg).toContain('href="#krs-system-root"');
    // Deploy and org tabs are disabled
    expect(svg).toMatch(/class="krs-tab krs-tab--deploy krs-tab--disabled"/);
    expect(svg).toMatch(/class="krs-tab krs-tab--org krs-tab--disabled"/);
    // System tab is NOT disabled
    expect(svg).not.toMatch(/class="krs-tab krs-tab--system krs-tab--disabled"/);
  });

  it("system + deploy: both enabled, org disabled", () => {
    const krsFile = Parser.parse(SYSTEM_WITH_DEPLOY).value;
    const { svg } = buildAllViewsSvg(krsFile);

    expect(svg).toContain('id="krs-system-root"');
    expect(svg).toContain('id="krs-deploy-root"');
    expect(svg).not.toMatch(/class="krs-tab krs-tab--system krs-tab--disabled"/);
    expect(svg).not.toMatch(/class="krs-tab krs-tab--deploy krs-tab--disabled"/);
    expect(svg).toMatch(/class="krs-tab krs-tab--org krs-tab--disabled"/);
  });

  it("all three views: all tabs enabled", () => {
    const krsFile = Parser.parse(ALL_THREE_VIEWS).value;
    const { svg } = buildAllViewsSvg(krsFile);

    expect(svg).toContain('id="krs-system-root"');
    expect(svg).toContain('id="krs-deploy-root"');
    expect(svg).toContain('id="krs-org-root"');
    // No tab element should have the disabled class
    expect(svg).not.toMatch(/class="krs-tab krs-tab--\w+ krs-tab--disabled"/);
  });

  it("tab bar always has three tabs", () => {
    const krsFile = Parser.parse(SYSTEM_ONLY).value;
    const { svg } = buildAllViewsSvg(krsFile);

    // Match krs-tab--system/deploy/org but not krs-tab-bar
    const matches = [...svg.matchAll(/class="krs-tab krs-tab--/g)];
    expect(matches.length).toBe(3);
  });

  // #2044: bundled drill level back button must paint after the canvas rect.
  it("drill-down back button paints on top of the level canvas rect", () => {
    const krsFile = Parser.parse(`
system ECommerce {
  service OrderService {
    domain OrderDomain { usecase CreateOrder {} }
  }
}
`).value;
    const { svg } = buildAllViewsSvg(krsFile);
    const start = svg.indexOf('id="krs-system-OrderService"');
    const nextLevel = svg.indexOf('<g id="krs-system-', start + 1);
    const region = svg.slice(start, nextLevel === -1 ? undefined : nextLevel);
    const firstRectIdx = region.indexOf("<rect");
    const backIdx = region.indexOf('<g class="krs-back-button"');
    expect(firstRectIdx).toBeGreaterThanOrEqual(0);
    expect(backIdx).toBeGreaterThan(firstRectIdx);
  });

  // Issue #1790 — the multi-view root <svg> must carry a viewBox matching its
  // width/height. Without it the preview's `max-width/height: 100%` shrinks the
  // viewport but cannot scale the content (no preserveAspectRatio mapping), so a
  // diagram larger than the pane is cropped to its top-left corner instead of
  // scaling to fit.
  it("root svg has a viewBox matching width/height (#1790)", () => {
    const krsFile = Parser.parse(ALL_THREE_VIEWS).value;
    const { svg } = buildAllViewsSvg(krsFile);

    const root = svg.match(/^<svg[^>]*>/)?.[0] ?? "";
    const width = root.match(/\bwidth="([^"]+)"/)?.[1];
    const height = root.match(/\bheight="([^"]+)"/)?.[1];
    expect(width).toBeDefined();
    expect(height).toBeDefined();
    expect(root).toContain(`viewBox="0 0 ${width} ${height}"`);
  });

  it("deploy is a single non-drillable level", () => {
    const krsFile = Parser.parse(SYSTEM_WITH_DEPLOY).value;
    const { svg } = buildAllViewsSvg(krsFile);

    expect(svg).toContain('id="krs-deploy-root"');
    // No sub-levels for deploy
    expect(svg).not.toContain('id="krs-deploy-AppServer"');
  });

  it("system drill-down links use krs-system-* prefix", () => {
    const krsFile = Parser.parse(SYSTEM_WITH_DRILLDOWN).value;
    const { svg } = buildAllViewsSvg(krsFile);

    expect(svg).toContain('id="krs-system-root"');
    expect(svg).toContain('id="krs-system-OrderService"');
    expect(svg).toContain('href="#krs-system-OrderService"');
  });

  // #4353: the bundle opened on the System pane whether or not it was drawn.
  // The browser side is AT-0041's e2e spec.
  it.each([
    ["system", ALL_THREE_VIEWS],
    ["system", "system S { service A {} }\norganization O { team T {} }"],
    ["deploy", "deploy P { oci api {} }\norganization O { team T {} }"],
    ["deploy", "deploy P { oci api {} }"],
    ["org", "organization O { team T {} }"],
  ])("opens on the first view with content: %s", (view, krs) => {
    const { svg } = buildAllViewsSvg(Parser.parse(krs).value);
    expect(opensOn(svg)).toEqual({ panes: [view], activeTab: view });
  });

  it("shows the system pane for an entity level's link", () => {
    const { svg } = buildAllViewsSvg(Parser.parse(ALL_THREE_VIEWS).value);
    expect(svg).toContain(
      ':not(:has([id^="krs-system-"]:target, [id^="krs-entity-"]:target)) .krs-pane--system { display: none; }',
    );
  });

  it("is at least as wide as its tab bar (#4353)", () => {
    const krsFile = Parser.parse("organization O { team T {} }").value;
    const { svg } = buildAllViewsSvg(krsFile, undefined, "icon");
    // The level itself is narrower, or this proves nothing.
    expect(Number(svg.match(/id="krs-org-root".*?viewBox="0 0 (\S+) /)?.[1])).toBeLessThan(300);
    expect(svg).toMatch(/^<svg[^>]* viewBox="0 0 300 /);
  });

  it("gives a pane the height below the tab bar, so its bottom is not cut off (#4353)", () => {
    const { svg } = buildAllViewsSvg(Parser.parse(ALL_THREE_VIEWS).value);
    const height = Number(svg.match(/^<svg[^>]* height="([^"]+)"/)?.[1]);
    const panes = [
      ...svg.matchAll(/class="krs-pane [^"]*" y="([^"]+)" width="[^"]+" height="([^"]+)"/g),
    ];
    expect(panes.map(([, y, h]) => Number(y) + Number(h))).toEqual([height, height, height]);
  });

  it("includes .krs-view drill-down CSS rules", () => {
    const krsFile = Parser.parse(SYSTEM_ONLY).value;
    const { svg } = buildAllViewsSvg(krsFile);

    expect(svg).toContain(".krs-view { display: none; }");
    expect(svg).toContain(
      ".krs-view:target, .krs-view:has(> .krs-anchor:target) { display: block; }",
    );
    expect(svg).toContain(".krs-root-level { display: block; }");
  });

  it("outer SVG has numeric width and height attributes", () => {
    const krsFile = Parser.parse(SYSTEM_ONLY).value;
    const { svg } = buildAllViewsSvg(krsFile);

    expect(svg).toMatch(/^<svg[^>]+width="\d+"/);
    expect(svg).toMatch(/^<svg[^>]+height="\d+"/);
  });

  it("applies styleSource to the rendered output", () => {
    const krsFile = Parser.parse(SYSTEM_ONLY).value;
    const withStyle = buildAllViewsSvg(krsFile, `service { color: #FF1234; }`);
    const without = buildAllViewsSvg(krsFile);

    expect(withStyle.svg).not.toEqual(without.svg);
    expect(withStyle.svg).toContain("#FF1234");
    expect(withStyle.diagnostics).toEqual([]);
  });

  it("returns diagnostics for malformed style source", () => {
    const krsFile = Parser.parse(SYSTEM_ONLY).value;
    const result = buildAllViewsSvg(krsFile, "service color: red;");

    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(result.svg).toContain("<svg");
  });

  // Resolver warnings are a model-level fact, independent of which view is
  // rendered — the all-views path must surface them too. See Issue #1438.
  it("surfaces resolver warnings (unassigned + dispersed domain) — Issue #1438", () => {
    const krsFile = Parser.parse(`
domain Orphan {}

system EC {
  service ECommerce { domain Order {} }
  service Legacy { domain Order {} }
}
`).value;
    const result = buildAllViewsSvg(krsFile);

    expect(result.warnings.some((w) => w.kind === "unassigned-domain")).toBe(true);
    expect(result.warnings.some((w) => w.kind === "domain-dispersal")).toBe(true);
  });

  it("returns an empty warnings array for a clean model — Issue #1438", () => {
    const krsFile = Parser.parse(SYSTEM_ONLY).value;
    const result = buildAllViewsSvg(krsFile);

    expect(result.warnings).toEqual([]);
  });
});

// ─── Legend plumbing for drill-down levels (Issue #1513) ─────────────────────
//
// Phase 0 + scope switching: every level of the single-SVG builders gets the
// legend options, and the renderer's exact-match filter decides which legends
// each level shows. Parity across the three logical render paths (top-level
// compile / drill-down / all-layers) is pinned per TPL-219.

const LEGEND_SCOPED = `
legend "U" { swatch #111111 "unscoped-entry" }
legend system "S" { swatch #222222 "system-entry" }
legend service "Sv" { swatch #333333 "service-entry" }
legend domain "Dm" { swatch #444444 "domain-entry" }
system Shop {
  service Order {
    label "Order"
    domain Billing {
      label "Billing"
      usecase Pay { label "Pay" }
    }
  }
}
`;

/**
 * Splits a multi-level SVG into per-level chunks keyed by their view id.
 * Chunks end at the next `<g id="krs-...">` of any view prefix so a trailing
 * system level does not swallow the deploy / org panes that follow it.
 */
function levelChunks(svg: string, prefix: string): Map<string, string> {
  const marker = '<g id="krs-';
  const idStart = '<g id="'.length;
  const chunks = new Map<string, string>();
  let from = svg.indexOf(marker);
  while (from !== -1) {
    const next = svg.indexOf(marker, from + marker.length);
    const chunk = next === -1 ? svg.slice(from) : svg.slice(from, next);
    const id = chunk.slice(idStart, chunk.indexOf('"', idStart));
    if (id.startsWith(prefix)) chunks.set(id, chunk);
    from = next;
  }
  return chunks;
}

describe("buildDrillDownSvg legend scope switching (Issue #1513)", () => {
  it("each level shows exactly the legends scoped to its depth", () => {
    const krsFile = Parser.parse(LEGEND_SCOPED).value;
    const { svg } = buildDrillDownSvg(krsFile);
    const chunks = levelChunks(svg, "krs-system-");

    const root = chunks.get("krs-system-root");
    expect(root).toBeDefined();
    expect(root).toContain("unscoped-entry");
    expect(root).toContain("system-entry");
    expect(root).not.toContain("service-entry");
    expect(root).not.toContain("domain-entry");

    const service = chunks.get("krs-system-Order");
    expect(service).toBeDefined();
    expect(service).toContain("service-entry");
    expect(service).not.toContain("unscoped-entry");
    expect(service).not.toContain("system-entry");
    expect(service).not.toContain("domain-entry");

    const domain = chunks.get("krs-system-Billing");
    expect(domain).toBeDefined();
    expect(domain).toContain("domain-entry");
    expect(domain).not.toContain("unscoped-entry");
    expect(domain).not.toContain("service-entry");
  });

  it("keeps drill-down levels legend-free for files using only pre-#1513 scopes", () => {
    const krsFile = Parser.parse(`
legend "U" { swatch #111111 "unscoped-entry" }
legend system "S" { swatch #222222 "system-entry" }
${TWO_LEVEL}
`).value;
    const { svg } = buildDrillDownSvg(krsFile);
    const chunks = levelChunks(svg, "krs-system-");

    expect(chunks.get("krs-system-root")).toContain("legend-footer");
    const offendingLevels = [...chunks.entries()]
      .filter(([id, chunk]) => id !== "krs-system-root" && chunk.includes("legend-footer"))
      .map(([id]) => id);
    expect(offendingLevels).toEqual([]);
  });
});

describe("buildAllViewsSvg legend scope switching (Issue #1513)", () => {
  it("renders the deploy-scoped legend on the bundled deploy pane", () => {
    const krsFile = Parser.parse(`
legend deploy "Dp" { swatch #666666 "deploy-entry" }
legend service "Sv" { swatch #333333 "service-entry" }
system Shop {
  service Order { label "Order" domain Billing {} }
}
deploy Production {
  oci "api" { realizes Order }
}
`).value;
    const { svg } = buildAllViewsSvg(krsFile);
    const deployChunk = levelChunks(svg, "krs-deploy-").get("krs-deploy-root");
    expect(deployChunk).toBeDefined();
    expect(deployChunk).toContain("deploy-entry");
    expect(deployChunk).not.toContain("service-entry");

    const serviceChunk = levelChunks(svg, "krs-system-").get("krs-system-Order");
    expect(serviceChunk).toContain("service-entry");
    expect(serviceChunk).not.toContain("deploy-entry");
  });
});

describe("logical render path parity for legends (TPL-219)", () => {
  it("drill-down and all-layers carry the same legends as the top-level compile", () => {
    const krsFile = Parser.parse(LEGEND_SCOPED).value;
    const drillDown = buildDrillDownSvg(krsFile).svg;
    const allLayers = buildAllLayersSvg(krsFile).svg;
    const allViews = buildAllViewsSvg(krsFile).svg;

    // Every legend declared for a logical depth must surface in all three
    // multi-level outputs; a missing one means a render path lost the
    // legend options again (parity drift).
    const entries = ["unscoped-entry", "system-entry", "service-entry", "domain-entry"];
    const lost = [
      ["drill-down", drillDown],
      ["all-layers", allLayers],
      ["all-views", allViews],
    ].flatMap(([path, svg]) => entries.filter((e) => !svg.includes(e)).map((e) => `${path}:${e}`));
    expect(lost).toEqual([]);
  });
});

describe("bundleSingleLevelViews", () => {
  const pane = (id: string, w: number, h: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect id="${id}" width="${w}" height="${h}"/></svg>`;

  // Issue #1790 — same invariant as buildAllViewsSvg: the bundled root <svg>
  // must carry a viewBox so it scales to fit the preview instead of being
  // cropped to the top-left.
  it("root svg has a viewBox matching width/height (#1790)", () => {
    const svg = bundleSingleLevelViews({
      system: pane("sys", 1600, 1200),
      deploy: pane("dep", 800, 600),
      org: pane("org", 400, 300),
    });
    expect(svg).not.toBeNull();
    const root = svg!.match(/^<svg[^>]*>/)?.[0] ?? "";
    const width = root.match(/\bwidth="([^"]+)"/)?.[1];
    const height = root.match(/\bheight="([^"]+)"/)?.[1];
    expect(width).toBeDefined();
    expect(height).toBeDefined();
    expect(root).toContain(`viewBox="0 0 ${width} ${height}"`);
  });

  // #4353: the comparison's bundle opens by the same rule as buildAllViewsSvg.
  it.each([
    ["system", { system: pane("s", 400, 300), org: pane("o", 400, 300) }],
    ["deploy", { deploy: pane("d", 400, 300), org: pane("o", 400, 300) }],
    ["org", { org: pane("o", 240, 100) }],
  ])("opens on the first view given: %s", (view, panes) => {
    const svg = bundleSingleLevelViews(panes)!;
    expect(opensOn(svg)).toEqual({ panes: [view], activeTab: view });
  });

  it("returns null when no panes are provided", () => {
    expect(bundleSingleLevelViews({})).toBeNull();
  });
});

// Two teams (payments owns Billing/Wallet, catalog owns Search/Catalog);
// Billing carries a drill-down domain so deeper levels exist. `owns
// BillingDomain` puts an owned node on a deeper level: grouping resolves per
// level against the nodes drawn there (#1983), so Billing's drill level draws
// its own payments frame around BillingDomain.
const GROUPED = `
system Shop {
  service Billing {
    label "Billing"
    domain BillingDomain { label "Billing Domain" }
  }
  service Wallet { label "Wallet" }
  service Search { label "Search" }
  service Catalog { label "Catalog" }

  Billing -> Wallet "debit"
  Search -> Catalog "read"
}

organization Org {
  team "payments" {
    label "Payments"
    owns Billing
    owns BillingDomain
    owns Wallet
  }
  team "catalog" {
    label "Catalog"
    owns Search
    owns Catalog
  }
}
`;

describe("buildDrillDownSvg with groupBy: team (#1879)", () => {
  it("is a no-op when groupBy is omitted (opt-in; byte-identical)", () => {
    const krsFile = Parser.parse(GROUPED).value;
    const grouped = buildDrillDownSvg(
      krsFile,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ).svg;
    expect(grouped).toBe(buildDrillDownSvg(krsFile).svg);
    expect(grouped).not.toContain('data-group="true"');
  });

  it("draws team frames on every level with members and keeps the full structure", () => {
    const krsFile = Parser.parse(GROUPED).value;
    const { svg } = buildDrillDownSvg(
      krsFile,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      "team",
    );
    expect(svg).toContain('data-container-id="__group_[&quot;Org&quot;,&quot;payments&quot;]__"');
    expect(svg).toContain('data-container-id="__group_[&quot;Org&quot;,&quot;catalog&quot;]__"');
    // Root level: payments + catalog. Billing's drill level: a third frame
    // around the owned BillingDomain (#1983 — grouping resolves per level).
    expect(svg.match(/data-group="true"/g)?.length).toBe(3);
    // Full structure — no collapse stub, every member drawn.
    expect(svg).not.toContain("__group_collapsed_");
    for (const id of ["Billing", "Wallet", "Search", "Catalog"]) {
      expect(svg).toContain(`data-node-id="${id}"`);
    }
  });
});

describe("buildAllViewsSvg with groupBy: team (#1879)", () => {
  it("is a no-op when groupBy is omitted (opt-in)", () => {
    const krsFile = Parser.parse(GROUPED).value;
    const grouped = buildAllViewsSvg(
      krsFile,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ).svg;
    expect(grouped).toBe(buildAllViewsSvg(krsFile).svg);
    expect(grouped).not.toContain('data-group="true"');
  });

  it("frames the system-view levels by team, leaving org/deploy panes untouched", () => {
    const krsFile = Parser.parse(GROUPED).value;
    const { svg } = buildAllViewsSvg(
      krsFile,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      "team",
    );
    // System pane levels get grouped — root (payments + catalog) plus
    // Billing's drill level (payments around BillingDomain, #1983). No
    // collapse.
    expect(svg).toContain('data-container-id="__group_[&quot;Org&quot;,&quot;payments&quot;]__"');
    expect(svg).toContain('data-container-id="__group_[&quot;Org&quot;,&quot;catalog&quot;]__"');
    expect(svg.match(/data-group="true"/g)?.length).toBe(3);
    expect(svg).not.toContain("__group_collapsed_");
  });
});

describe("store-scoped ER projection on the database drill-down page (#2721)", () => {
  const KRS = `
system EC {
  service S {
    domain Ordering {
      entity Order {
        table OrderDB.orders
        Order -> LineItem "has"
        Order --> Shipment "ships as"
      }
      entity LineItem { table OrderDB.line_items }
      entity Shipment { table OrderDB.shipments }
    }
  }
  database OrderDB {
    table orders {}
    table line_items {}
    table shipments {}
  }
}
`;
  function databasePage(svg: string): string {
    const start = svg.indexOf('id="krs-system-OrderDB"');
    expect(start).toBeGreaterThan(-1);
    return svg.slice(start);
  }

  it("draws the projected relations on the database page, coloured by [projected] rather than dashed (TC-A8)", () => {
    const { svg } = buildDrillDownSvg(Parser.parse(KRS).value);
    const page = databasePage(svg);
    expect(page).toContain('data-edge-from="orders" data-edge-to="line_items"');
    expect(page).toContain('data-edge-from="orders" data-edge-to="shipments"');
    // Builtin `[projected]` colour (dark theme). Colour is the only axis the tag
    // owns: the sync relation stays solid, the async one stays dashed (TPL-510).
    expect(page).toContain('stroke="#38BDF8"');
    // The visible stroke, past the transparent hit-line every edge opens with
    // (#2632).
    const strokeOf = (to: string): string | undefined =>
      new RegExp(
        `<g data-edge-from="orders" data-edge-to="${to}"[^>]*>(?:\\s*<[^>]*krs-edge__hitline[^>]*>)?\\s*(<(?:line|path)[^>]*>)`,
      ).exec(page)?.[1];
    const syncStroke = strokeOf("line_items");
    const asyncStroke = strokeOf("shipments");
    expect(syncStroke).toBeDefined();
    expect(asyncStroke).toBeDefined();
    expect(syncStroke).toContain('stroke="#38BDF8"');
    expect(syncStroke).not.toContain("stroke-dasharray");
    expect(asyncStroke).toContain('stroke="#38BDF8"');
    expect(asyncStroke).toContain("stroke-dasharray");
  });

  it("keeps the leaves' page free of relations when no entity maps into the store (TC-A9)", () => {
    const { svg } = buildDrillDownSvg(
      Parser.parse(`database OrderDB { table orders {} table customers {} }`).value,
    );
    expect(databasePage(svg)).not.toContain("data-edge-from=");
  });
});
