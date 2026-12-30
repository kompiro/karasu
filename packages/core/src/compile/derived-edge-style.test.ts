import { describe, expect, it } from "vitest";
import { buildAllViewsSvg, compile, type CompileOptions } from "./compile.js";

/**
 * A line that karasu derives has a style of its own: amber for `[implicit]`, blue for
 * `[projected]`. The styles are kept by the two ids of a pair, and a derived line gave
 * way to any line the model writes on that pair, also one between two other nodes with
 * the same ids, on this canvas or on another page (#4413).
 */

const WRITTEN = "#94A3B8";
const IMPLICIT = "#F59E0B";
const PROJECTED = "#38BDF8";

const svgOf = (source: string, options: Partial<CompileOptions> = {}): string => {
  const result = compile(source, { diagramType: "system", ...options });
  if (result.diagramType !== "system") throw new Error("not a system diagram");
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result.svg;
};

/** The colour of the line with this label. */
const colorOf = (svg: string, label: string): string | undefined => {
  const start = svg.indexOf(`data-edge-label="${label}"`);
  expect(start).toBeGreaterThan(-1);
  return svg.slice(start).match(/stroke="(#[0-9A-Fa-f]{6})"/)?.[1];
};

const EXPANDED = (sibling: string) => `
system Shop {
  service Order {
    domain Cart {
      Cart -> ${sibling} "next"
      Cart -> Bill "bills"
    }
    domain ${sibling} {}
  }
  service Pay { domain Bill {} }
}`;

const SAME_IDS_AS_SERVICES = `
system Shop {
  service Order {
    domain Order { Order -> Pay "inside" }
    domain Pay {}
    domain Cart { Cart -> Bill "bills" }
  }
  service Pay { domain Bill {} }
}`;

const TWO_SYSTEMS = `
system Shop {
  service Api { Api -> Web "written" }
  service Web {}
}
system Admin {
  service Api { domain A { A -> B "derived" } }
  service Web { domain B {} }
}`;

describe("a derived line keeps its color beside a written line of the same two ids (#4413)", () => {
  it.each(["Item", "Pay"])(
    "from a domain of an expanded service, which has a line to its sibling %s",
    (sibling) => {
      const svg = svgOf(EXPANDED(sibling), { expandedContainers: new Set(["Order"]) });
      expect(colorOf(svg, "bills")).toBe(IMPLICIT);
      expect(colorOf(svg, "next")).toBe(WRITTEN);
    },
  );

  it("between two services, where two domains with their ids have a line on another page", () => {
    expect(colorOf(svgOf(SAME_IDS_AS_SERVICES), "bills")).toBe(IMPLICIT);
    const page = svgOf(SAME_IDS_AS_SERVICES, { viewPath: ["Shop", "Order"] });
    expect(colorOf(page, "inside")).toBe(WRITTEN);
  });

  it("in the bundle of all views", () => {
    expect(colorOf(buildAllViewsSvg(SAME_IDS_AS_SERVICES).svg, "bills")).toBe(IMPLICIT);
  });

  it.each([
    ["after", TWO_SYSTEMS],
    ["before", TWO_SYSTEMS.replace(/(\nsystem Shop[^]*?\n\})(\nsystem Admin[^]*\})/, "$2$1")],
  ])("in a system that stands %s one with the written line", (_, source) => {
    const svg = svgOf(source);
    expect(colorOf(svg, "written")).toBe(WRITTEN);
    expect(colorOf(svg, "derived")).toBe(IMPLICIT);
  });

  it("between two tables, where two domains with their ids have a line", () => {
    const svg = svgOf(
      `
system Shop {
  service S {
    domain Order {
      Order -> Item "domains"
      entity Order {
        Order -> Item "entities"
        table DB.Order
      }
      entity Item { table DB.Item }
    }
    domain Item {}
  }
  database DB {
    table Order {}
    table Item {}
  }
}`,
      { viewPath: ["Shop", "DB"] },
    );
    expect(colorOf(svg, "entities")).toBe(PROJECTED);
  });

  it("and its direction, which moves only the derived line's cards", () => {
    const tops = (styleSource: string) => {
      const svg = svgOf(TWO_SYSTEMS, { styleSource });
      return ["Shop.Api", "Shop.Web", "Admin.Api", "Admin.Web"].map((path) => {
        const card = svg.slice(svg.indexOf(`data-node-path="${path}"`));
        return Number(card.match(/ y="([\d.]+)"/)?.[1]);
      });
    };
    const [shopApi, shopWeb, adminApi, adminWeb] = tops("edge[implicit] { direction: up; }");
    expect(shopApi).toBeLessThan(shopWeb);
    expect(adminApi).toBeGreaterThan(adminWeb);
  });

  it("and its direction, when a second line of another kind is derived on the pair", () => {
    const top = (svg: string, id: string) =>
      Number(svg.slice(svg.indexOf(`data-node-id="${id}"`)).match(/ y="([\d.]+)"/)?.[1]);
    const svg = svgOf(
      `
system S {
  service A {
    domain a1 {
      a1 -> b1 "sync"
      a1 --> b2 "async"
    }
  }
  service B { domain b1 {} domain b2 {} }
}`,
      { styleSource: "edge[sync] { direction: up; }" },
    );
    expect(top(svg, "A")).toBeGreaterThan(top(svg, "B"));
  });
});
