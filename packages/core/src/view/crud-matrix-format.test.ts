import { describe, it, expect } from "vitest";
import { extractCrudMatrix } from "./crud-matrix-extract.js";
import { formatMatrixAsMarkdown, formatMatrixAsCsv } from "./crud-matrix-format.js";
import { Parser } from "../parser/parser.js";

const KRS = `
system EC {
  database OrderDB {
    table OrderTable { label "Order table" }
  }
  service Svc {
    domain D {
      usecase PlaceOrder {
        resource OrderDB.OrderTable { operations create, read }
      }
      usecase SearchOrders {
        resource OrderDB.OrderTable { operations read, list }
      }
    }
  }
}
`;

// The shape of `examples/*/migration/system.krs`: two services hold the same
// usecase, and their domains share an id and differ only by label.
const SAME_LABEL_KRS = `
system Shop {
  service Old {
    domain Order {
      label "Orders (old)"
      usecase PlaceOrder { label "Accept an order" resource DB.OrdersT { operations create } }
    }
  }
  service New {
    domain Order {
      label "Orders (new)"
      usecase PlaceOrder { label "Accept an order" resource DB.OrdersT { operations read } }
    }
  }
  database DB { table OrdersT }
}
`;

describe("formatMatrixAsMarkdown", () => {
  it("renders a header, rows, totals, and unknown-verbs footnote", () => {
    const matrix = extractCrudMatrix(Parser.parse(KRS).value.systems);
    const md = formatMatrixAsMarkdown(matrix);
    expect(md).toContain(
      "| service | domain | usecase \\ resource | Order table | ΣC | ΣR | ΣU | ΣD |",
    );
    expect(md).toContain("| Svc | D | PlaceOrder | CR | 1 | 1 | 0 | 0 |");
    expect(md).toContain("| Svc | D | SearchOrders | R? | 0 | 1 | 0 | 0 |");
    expect(md).toContain("|  |  | ΣC | 1 |");
    expect(md).toContain("> unrecognized verbs (?): list");
  });

  it("hides totals when showTotals=false", () => {
    const matrix = extractCrudMatrix(Parser.parse(KRS).value.systems);
    const md = formatMatrixAsMarkdown(matrix, { showTotals: false });
    expect(md).not.toContain("ΣC");
  });

  it("tells two usecases of one label apart by their service and domain (#4300)", () => {
    const md = formatMatrixAsMarkdown(
      extractCrudMatrix(Parser.parse(SAME_LABEL_KRS).value.systems),
    );
    expect(md).toContain("| Old | Orders (old) | Accept an order | C |");
    expect(md).toContain("| New | Orders (new) | Accept an order | R |");
  });

  it("escapes a pipe in a label, so the row keeps its cells", () => {
    const krs = `
system S {
  service Svc { label "s|v" domain D { label "Bill|Pay" usecase U { label "a|b" resource DB.T { operations read } } } }
  database DB { table T { label "x|y" } }
}
`;
    const md = formatMatrixAsMarkdown(extractCrudMatrix(Parser.parse(krs).value.systems));
    expect(md).toContain("| service | domain | usecase \\ resource | x\\|y | ΣC |");
    expect(md).toContain("| s\\|v | Bill\\|Pay | a\\|b | R | 0 | 1 | 0 | 0 |");
  });

  it.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
  ])("puts a space for a line break (%s) in a label, so the row stays one line", (_name, eol) => {
    const krs = `
system S {
  service Svc { label "s${eol}v" domain D { label "Bill${eol}Pay" usecase U { label "a${eol}b" resource DB.T { operations read } } } }
  database DB { table T { label "x${eol}y" } }
}
`;
    const matrix = extractCrudMatrix(Parser.parse(krs).value.systems);
    // The label holds the break itself, so the space is the formatter's.
    expect(matrix.rows[0].label).toBe(`a${eol}b`);
    const lines = formatMatrixAsMarkdown(matrix).trimEnd().split(/\r|\n/);
    expect(lines[0]).toBe("| service | domain | usecase \\ resource | x y | ΣC | ΣR | ΣU | ΣD |");
    expect(lines[2]).toBe("| s v | Bill Pay | a b | R | 0 | 1 | 0 | 0 |");
    expect(lines).toHaveLength(7);
  });

  it("gives every line as many cells as the header has", () => {
    const md = formatMatrixAsMarkdown(
      extractCrudMatrix(Parser.parse(SAME_LABEL_KRS).value.systems),
    );
    const counts = md
      .trim()
      .split("\n")
      .map((line) => line.split("|").length);
    expect(new Set(counts).size).toBe(1);
  });
});

describe("formatMatrixAsCsv", () => {
  it("emits header, rows, totals, and unknown_verbs column", () => {
    const matrix = extractCrudMatrix(Parser.parse(KRS).value.systems);
    const csv = formatMatrixAsCsv(matrix);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("service,domain,usecase,Order table,ΣC,ΣR,ΣU,ΣD,unknown_verbs");
    expect(lines).toContain("Svc,D,PlaceOrder,CR,1,1,0,0,");
    expect(lines).toContain("Svc,D,SearchOrders,R?,0,1,0,0,list");
  });

  it("names the service and the domain, and gives every line as many fields as the header has (#4300)", () => {
    const csv = formatMatrixAsCsv(extractCrudMatrix(Parser.parse(SAME_LABEL_KRS).value.systems));
    const lines = csv.trim().split("\n");
    expect(lines).toContain("Old,Orders (old),Accept an order,C,1,0,0,0,");
    expect(lines).toContain("New,Orders (new),Accept an order,R,0,1,0,0,");
    expect(lines).toContain(",,ΣC,1,,,,,");
    expect(new Set(lines.map((line) => line.split(",").length)).size).toBe(1);
  });
});
