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

  it("draws the service and the domain left of the usecase, each wide enough for its label (#4300)", () => {
    const domainLabel = "注文と返品と配送をまとめて扱うドメイン";
    const serviceLabel = "注文から配送までを受け持つ基幹のサービス";
    const krs = KRS.replace("service Svc {", `service Svc { label "${serviceLabel}"`).replace(
      "domain D {",
      `domain D { label "${domainLabel}"`,
    );
    const svg = renderMatrixAsSvg(extractCrudMatrix(Parser.parse(krs).value.systems));
    const xOf = (label: string) =>
      Number(new RegExp(`<text x="([\\d.]+)"[^>]*>${label}<`).exec(svg)![1]);
    // One cell per usecase, at the x of the header.
    expect(svg.split(`>${serviceLabel}<`)).toHaveLength(3);
    expect(svg.split(`>${domainLabel}<`)).toHaveLength(3);
    expect(xOf(serviceLabel)).toBe(xOf("service"));
    expect(xOf(domainLabel)).toBe(xOf("domain"));
    // A full-width glyph is 13px, so each column starts after the label before it.
    expect(xOf("domain")).toBeGreaterThan(xOf("service") + serviceLabel.length * 13);
    const usecaseX = xOf("usecase \\\\ resource");
    expect(usecaseX).toBeGreaterThan(xOf("domain") + domainLabel.length * 13);
    expect(xOf("PlaceOrder")).toBe(usecaseX);
    expect(xOf("Order table")).toBeGreaterThan(usecaseX);
    // The first total row has its label in the usecase column.
    expect(svg).toMatch(new RegExp(`<text x="${usecaseX}"[^>]*>ΣC<`));
  });
});
