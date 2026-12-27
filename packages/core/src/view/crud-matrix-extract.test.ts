import { describe, it, expect } from "vitest";
import { extractCrudMatrix, formatCell, cellKey } from "./crud-matrix-extract.js";
import { Parser } from "../parser/parser.js";
import { withUnassignedSystem } from "./unassigned-system.js";
import type { SystemNode } from "../types/ast.js";

function parseSystems(krs: string): SystemNode[] {
  return Parser.parse(krs).value.systems;
}

function parseSystemsWithUnassigned(krs: string): SystemNode[] {
  return withUnassignedSystem(Parser.parse(krs).value);
}

const KRS = `
system EC {
  database OrderDB {
    table OrderTable { label "Order table" }
    table InventoryTable { label "Inventory table" }
  }
  queue EventBus {
    queue OrderCreated { label "Order created" }
  }

  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable {
          operations create, read
        }
        resource EventBus.OrderCreated {
          operations create
        }
      }
      usecase CancelOrder {
        resource OrderDB.OrderTable {
          operations update, delete
        }
      }
      usecase SearchOrders {
        resource OrderDB.OrderTable {
          operations read, list
        }
      }
      usecase OpaqueOrders {
        resource OrderDB.InventoryTable
      }
    }
  }
  service ReportService {
    domain Report {
      usecase ExportReport {
        resource OrderDB.OrderTable {
          operations read
        }
      }
    }
  }
}
`;

describe("extractCrudMatrix", () => {
  it("collects rows, columns, and cells with CRUD verbs", () => {
    const m = extractCrudMatrix(parseSystems(KRS));
    expect(m.rows.map((r) => r.usecaseId)).toEqual([
      "CancelOrder",
      "OpaqueOrders",
      "PlaceOrder",
      "SearchOrders",
      "ExportReport",
    ]);
    expect(m.columns.map((c) => c.resourceId)).toEqual([
      "OrderDB.InventoryTable",
      "OrderDB.OrderTable",
      "EventBus.OrderCreated",
    ]);
    const place = m.cells.get(cellKey("EC.OrderService.Order.PlaceOrder", "OrderDB.OrderTable"))!;
    expect(formatCell(place)).toBe("CR");
    expect(place.isWrite).toBe(true);
    const cancel = m.cells.get(cellKey("EC.OrderService.Order.CancelOrder", "OrderDB.OrderTable"))!;
    expect(formatCell(cancel)).toBe("UD");
    const search = m.cells.get(
      cellKey("EC.OrderService.Order.SearchOrders", "OrderDB.OrderTable"),
    )!;
    expect(formatCell(search)).toBe("R?");
    expect(search.unknownVerbs).toEqual(["list"]);
    const opaque = m.cells.get(
      cellKey("EC.OrderService.Order.OpaqueOrders", "OrderDB.InventoryTable"),
    )!;
    expect(formatCell(opaque)).toBe("?");
    expect(opaque.declared).toBe(false);
  });

  it("computes row and column totals", () => {
    const m = extractCrudMatrix(parseSystems(KRS));
    expect(m.rowTotals.get("EC.OrderService.Order.PlaceOrder")).toEqual({
      create: 2,
      read: 1,
      update: 0,
      delete: 0,
    });
    expect(m.columnTotals.get("OrderDB.OrderTable")).toEqual({
      create: 1,
      read: 3,
      update: 1,
      delete: 1,
    });
  });

  it("filters by service", () => {
    const m = extractCrudMatrix(parseSystems(KRS), { serviceFilter: ["ReportService"] });
    expect(m.rows.map((r) => r.usecaseId)).toEqual(["ExportReport"]);
  });

  it("filters by infra kind", () => {
    const m = extractCrudMatrix(parseSystems(KRS), { infraFilter: ["queue"] });
    expect(m.columns.map((c) => c.resourceId)).toEqual(["EventBus.OrderCreated"]);
  });

  it("filters writes-only", () => {
    const m = extractCrudMatrix(parseSystems(KRS), { writesOnly: true });
    expect(m.rows.map((r) => r.usecaseId).sort()).toEqual(["CancelOrder", "PlaceOrder"]);
  });

  it("default keeps empty rows/columns; --omit-empty drops them", () => {
    const empty = `
system S {
  database DB { table A }
  service Svc {
    domain D {
      usecase Touched { resource DB.A { operations read } }
      usecase Untouched
    }
  }
}`;
    const shown = extractCrudMatrix(parseSystems(empty));
    expect(shown.rows.map((r) => r.usecaseId)).toContain("Untouched");
    const omitted = extractCrudMatrix(parseSystems(empty), { omitEmpty: true });
    expect(omitted.rows.map((r) => r.usecaseId)).not.toContain("Untouched");
    expect(omitted.omitted.rows).toBe(1);
  });

  it("decorated verb (list:read) contributes to recognized set without ? suffix", () => {
    const krs = `
system S {
  database DB { table T { label "T" } }
  service Svc {
    domain D {
      usecase U {
        resource DB.T { operations list:read }
      }
    }
  }
}`;
    const m = extractCrudMatrix(parseSystems(krs));
    const cell = m.cells.get(cellKey("S.Svc.D.U", "DB.T"))!;
    expect(formatCell(cell)).toBe("R");
    expect(cell.hasUnknown).toBe(false);
    expect(cell.isWrite).toBe(false);
  });

  it("decorated 1:N (replace:create,delete) contributes to both ΣC and ΣD as a write", () => {
    const krs = `
system S {
  database DB { table T { label "T" } }
  service Svc {
    domain D {
      usecase U {
        resource DB.T { operations replace:create,delete }
      }
    }
  }
}`;
    const m = extractCrudMatrix(parseSystems(krs));
    const cell = m.cells.get(cellKey("S.Svc.D.U", "DB.T"))!;
    expect(formatCell(cell)).toBe("CD");
    expect(cell.isWrite).toBe(true);
    expect(m.columnTotals.get("DB.T")).toEqual({ create: 1, read: 0, update: 0, delete: 1 });
  });

  it("marks external resources via tag on usecase resource declaration", () => {
    const ext = `
system S {
  service Svc {
    domain D {
      usecase U {
        resource ExternalAPI [external] { operations read }
      }
    }
  }
}`;
    const m = extractCrudMatrix(parseSystems(ext));
    expect(m.columns[0].external).toBe(true);
  });
});

describe("extractCrudMatrix — usecases that share an id (#4300)", () => {
  // KRS016 is per immediate parent, so a usecase id repeats freely across
  // domains, services and systems. Each one is a row of its own.
  function letters(m: ReturnType<typeof extractCrudMatrix>): Record<string, string[]> {
    return Object.fromEntries(
      m.rows.map((r) => [
        r.label,
        m.columns.map((c) => formatCell(m.cells.get(cellKey(r.rowKey, c.resourceId)))),
      ]),
    );
  }

  const usecase = (label: string, table: string) =>
    `usecase Create { label "${label}" resource DB.${table} { operations create } }`;

  it.each([
    [
      "domains",
      `system S {
        database DB { table A table B }
        service X { domain D1 { ${usecase("one", "A")} } domain D2 { ${usecase("two", "B")} } }
      }`,
    ],
    [
      "services, in domains of one id",
      `system S {
        database DB { table A table B }
        service X { domain D { ${usecase("one", "A")} } }
        service Y { domain D { ${usecase("two", "B")} } }
      }`,
    ],
    [
      "systems, in services and domains of one id",
      `system S {
        database DB { table A table B }
        service X { domain D { ${usecase("one", "A")} } }
      }
      system T { service X { domain D { ${usecase("two", "B")} } } }`,
    ],
    [
      "paths that join to one string",
      `system S {
        database DB { table A table B }
        service "X.D" { domain E { ${usecase("one", "A")} } }
        service X { domain "D.E" { ${usecase("two", "B")} } }
      }`,
    ],
  ])("keeps a row per usecase across %s", (_name, krs) => {
    const m = extractCrudMatrix(parseSystems(krs));
    expect(letters(m)).toEqual({ one: ["C", ""], two: ["", "C"] });
    expect(m.rows.map((r) => m.rowTotals.get(r.rowKey)?.create)).toEqual([1, 1]);
    expect([...m.columnTotals.values()].map((t) => t.create)).toEqual([1, 1]);
  });

  it("filters and omits by row, not by the shared id", () => {
    const systems = parseSystems(`system S {
      database DB { table A }
      service X {
        domain D1 { usecase Create { label "writes" resource DB.A { operations create } } }
        domain D2 { usecase Create { label "reads" resource DB.A { operations read } } }
        domain D3 { usecase Create { label "empty" } }
      }
    }`);
    const labels = (options: Parameters<typeof extractCrudMatrix>[1]) =>
      extractCrudMatrix(systems, options).rows.map((r) => r.label);
    expect(labels({ writesOnly: true })).toEqual(["writes"]);
    expect(labels({ omitEmpty: true })).toEqual(["writes", "reads"]);
  });

  it("builds one cell key per row and column, whatever the ids hold", () => {
    expect(cellKey("a::b", "c")).not.toBe(cellKey("a", "b::c"));
  });
});

describe("extractCrudMatrix — order of the rows (#4300)", () => {
  const rowsOf = (krs: string): string[] =>
    extractCrudMatrix(parseSystems(krs)).rows.map((r) => r.rowKey);

  it("sorts by service, then domain, then usecase", () => {
    const krs = `
system S {
  service Z { domain A { usecase A {} } }
  service Shop {
    domain Ordering { usecase Place {} usecase Cancel {} }
    domain Billing { usecase Refund {} usecase Charge {} }
  }
}`;
    expect(rowsOf(krs)).toEqual([
      "S.Shop.Billing.Charge",
      "S.Shop.Billing.Refund",
      "S.Shop.Ordering.Cancel",
      "S.Shop.Ordering.Place",
      "S.Z.A.A",
    ]);
  });

  it("sorts by the labels, not the ids", () => {
    const krs = `
system S {
  service Api { label "Shop" domain D { usecase U {} } }
  service Shop { label "Api"
    domain A { label "Second" usecase A {} }
    domain B { label "First" usecase B { label "y" } usecase C { label "x" } }
  }
}`;
    expect(rowsOf(krs)).toEqual(["S.Shop.B.C", "S.Shop.B.B", "S.Shop.A.A", "S.Api.D.U"]);
  });

  it("sorts the domains without a service by their labels too", () => {
    const domains = `domain A { label "Zeta" usecase P {} } domain B { label "Alpha" usecase Q {} }`;
    expect(rowsOf(`system S { ${domains} }`)).toEqual(["S.B.Q", "S.A.P"]);
    const { rows } = extractCrudMatrix(parseSystemsWithUnassigned(domains));
    expect(rows.map((r) => r.rowKey)).toEqual(["__unassigned__.B.Q", "__unassigned__.A.P"]);
  });

  it.each([
    [
      "two domains of one service",
      `system S { service Shop {
  domain A { label "Same" usecase P {} usecase R {} }
  domain B { label "Same" usecase Q {} usecase T {} }
} }`,
      ["S.Shop.A.P", "S.Shop.A.R", "S.Shop.B.Q", "S.Shop.B.T"],
    ],
    [
      "two services",
      `system S {
  service X { label "Same" domain A { usecase P {} } domain C { usecase R {} } }
  service Y { label "Same" domain B { usecase Q {} } }
}`,
      ["S.X.A.P", "S.X.C.R", "S.Y.B.Q"],
    ],
    [
      "one domain in two systems",
      `system S1 { service X { domain A { usecase P {} usecase R {} } } }
system S2 { service X { domain A { usecase Q {} } } }`,
      ["S1.X.A.P", "S1.X.A.R", "S2.X.A.Q"],
    ],
    [
      "one service in two systems",
      `system S1 { service X { domain A { usecase P {} } domain C { usecase R {} } } }
system S2 { service X { domain B { usecase Q {} } } }`,
      ["S1.X.A.P", "S1.X.C.R", "S2.X.B.Q"],
    ],
    [
      "two ids that localeCompare holds equal",
      `system S { service X {
  domain "A" { label "L" usecase P {} usecase R {} }
  domain "A\u200b" { label "L" usecase Q {} usecase T {} }
} }`,
      ["S.X.A.P", "S.X.A.R", "S.X.A\u200b.Q", "S.X.A\u200b.T"],
    ],
  ])("keeps the rows of each together where %s share a label", (_name, krs, order) => {
    expect(rowsOf(krs)).toEqual(order);
  });
});

describe("extractCrudMatrix — top-level (unassigned) blocks via withUnassignedSystem", () => {
  // Mirrors the shape produced by `karasu translate --from db ... --emit-bindings`,
  // which emits `database` and `service` at the top level (no enclosing
  // `system { ... }`). The usecases sit in a domain because `.krs language
  // v2.0` (#2677) no longer accepts a usecase directly under a service.
  // Without `withUnassignedSystem` wrapping, these orphans
  // were invisible to extractCrudMatrix and the matrix came out empty.
  const ORPHAN_KRS = `
database OrderDB {
  table OrdersTable { label "orders" }
  table PaymentsTable { label "payments" }
}

service OrderDBService {
  domain OrderDBData {
    usecase ManageOrders {
      resource OrderDB.OrdersTable {
        operations select:read, insert:create, update, delete
      }
    }
    usecase ManagePayments {
      resource OrderDB.PaymentsTable {
        operations select:read, insert:create, update, delete
      }
    }
  }
}
`;

  it("collects rows and columns from top-level blocks when wrapped", () => {
    const m = extractCrudMatrix(parseSystemsWithUnassigned(ORPHAN_KRS));
    expect(m.rows.map((r) => r.usecaseId)).toEqual(["ManageOrders", "ManagePayments"]);
    expect(m.columns.map((c) => c.resourceId)).toEqual([
      "OrderDB.OrdersTable",
      "OrderDB.PaymentsTable",
    ]);
  });

  it("resolves CRUD decoration on orphan-block usecases without `?` suffix", () => {
    const m = extractCrudMatrix(parseSystemsWithUnassigned(ORPHAN_KRS));
    const cell = m.cells.get(
      cellKey("__unassigned__.OrderDBService.OrderDBData.ManageOrders", "OrderDB.OrdersTable"),
    )!;
    expect(formatCell(cell)).toBe("CRUD");
    expect(cell.isWrite).toBe(true);
  });

  it("returns empty matrix without wrapping (regression guard)", () => {
    // Documents the prior bug: without withUnassignedSystem the matrix is empty
    // because parseSystems returns krsFile.systems which excludes top-level
    // orphans. compileProject now wraps internally, so consumers reading
    // result.systems do not have to.
    const m = extractCrudMatrix(parseSystems(ORPHAN_KRS));
    expect(m.rows).toEqual([]);
    expect(m.columns).toEqual([]);
  });
});
