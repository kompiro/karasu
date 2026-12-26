import { describe, it, expect } from "vitest";
import { extractCrudMatrix } from "../view/crud-matrix-extract.js";
import { renderMatrixAsSvg } from "./matrix-svg.js";
import { Parser } from "../parser/parser.js";

const KRS = `
system EC {
  database OrderDB { table OrderTable { label "Order table" } }
  service Svc {
    domain D {
      usecase PlaceOrder { resource OrderDB.OrderTable { operations create, read } }
      usecase Search { resource OrderDB.OrderTable { operations read, list } }
    }
  }
}
`;

describe("renderMatrixAsSvg", () => {
  it("emits an SVG containing column header, cell labels, and totals", () => {
    const m = extractCrudMatrix(Parser.parse(KRS).value.systems);
    const svg = renderMatrixAsSvg(m);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    expect(svg).toContain("Order table");
    expect(svg).toContain(">CR<");
    expect(svg).toContain(">R?<");
    expect(svg).toContain(">ΣC<");
    expect(svg).toContain("unrecognized verbs (?): list");
  });

  it("hides totals when showTotals=false", () => {
    const m = extractCrudMatrix(Parser.parse(KRS).value.systems);
    const svg = renderMatrixAsSvg(m, { showTotals: false });
    expect(svg).not.toContain(">ΣC<");
  });

  it("draws the domain between the usecase and the resources, wide enough for its label (#4300)", () => {
    const domainLabel = "注文と返品と配送をまとめて扱うドメイン";
    const krs = KRS.replace("domain D {", `domain D { label "${domainLabel}"`);
    const svg = renderMatrixAsSvg(extractCrudMatrix(Parser.parse(krs).value.systems));
    const xOf = (label: string) =>
      Number(new RegExp(`<text x="([\\d.]+)"[^>]*>${label}<`).exec(svg)![1]);
    // One cell per usecase, at the x of the header.
    expect(svg.split(`>${domainLabel}<`)).toHaveLength(3);
    expect(xOf(domainLabel)).toBe(xOf("domain"));
    expect(xOf("PlaceOrder")).toBeLessThan(xOf("domain"));
    // The resource header is centred; its column starts after 19 full-width glyphs.
    expect(xOf("Order table")).toBeGreaterThan(xOf("domain") + domainLabel.length * 13);
  });
});
