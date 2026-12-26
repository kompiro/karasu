import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { matrix } from "./matrix.js";

let tmpDir: string;
let krsPath: string;
let stdoutSpy: ReturnType<typeof vi.spyOn>;
let exitSpy: ReturnType<typeof vi.spyOn>;

const KRS = `
system EC {
  database OrderDB {
    table OrderTable { label "Order table" }
  }
  service Svc {
    domain D {
      usecase PlaceOrder { resource OrderDB.OrderTable { operations create, read } }
      usecase Search { resource OrderDB.OrderTable { operations read } }
    }
  }
}
`;

const SAME_ID_KRS = `
system Shop {
  service Shop1 {
    domain Orders { usecase Create { label "Create order" resource DB.OrdersT { operations create } } }
    domain Users { usecase Create { label "Create user" resource DB.UsersT { operations create } } }
  }
  database DB { table OrdersT table UsersT }
}
`;

beforeEach(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), "karasu-matrix-test-"));
  krsPath = join(tmpDir, "index.krs");
  await writeFile(krsPath, KRS, "utf-8");
  stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  exitSpy = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("matrix CLI", () => {
  it("writes markdown to stdout by default", async () => {
    await matrix(krsPath, {});
    const out = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(out).toContain(
      "| service | domain | usecase \\ resource | Order table | ΣC | ΣR | ΣU | ΣD |",
    );
    expect(out).toContain("| Svc | D | PlaceOrder | CR | 1 | 1 | 0 | 0 |");
    expect(exitSpy).not.toHaveBeenCalled();
  });

  // Every format looks its cells and totals up on its own, so each is checked.
  it.each([
    [
      "md",
      [
        "| Shop1 | Orders | Create order | C |  | 1 | 0 | 0 | 0 |",
        "| Shop1 | Users | Create user |  | C | 1 | 0 | 0 | 0 |",
      ],
    ],
    ["csv", ["Shop1,Orders,Create order,C,,1,0,0,0,", "Shop1,Users,Create user,,C,1,0,0,0,"]],
    ["svg", [">Create order<", ">Create user<", ">Shop1<", ">Orders<", ">Users<"]],
  ] as const)(
    "gives usecases that share an id in two domains a row each in %s (#4300)",
    async (format, rows) => {
      await writeFile(krsPath, SAME_ID_KRS, "utf-8");
      await matrix(krsPath, { format });
      const out = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
      for (const row of rows) expect(out).toContain(row);
    },
  );

  it("draws one write cell and one total per usecase of a shared id in svg (#4300)", async () => {
    await writeFile(krsPath, SAME_ID_KRS, "utf-8");
    await matrix(krsPath, { format: "svg" });
    const out = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(out.match(/font-weight="bold" fill="#111827">C</g)).toHaveLength(2);
    // A row and a column total of 1 for each; a total that is not found prints 0.
    expect(out.match(/>1</g)).toHaveLength(4);
  });

  it("writes csv to file when --format csv -o is given", async () => {
    const outPath = join(tmpDir, "matrix.csv");
    await matrix(krsPath, { format: "csv", output: outPath });
    const content = await readFile(outPath, "utf-8");
    expect(content).toContain("service,domain,usecase,Order table,ΣC,ΣR,ΣU,ΣD");
  });

  it("writes svg to file when --format svg is given", async () => {
    const outPath = join(tmpDir, "matrix.svg");
    await matrix(krsPath, { format: "svg", output: outPath });
    const content = await readFile(outPath, "utf-8");
    expect(content.startsWith("<svg")).toBe(true);
    expect(content).toContain("Order table");
  });

  it("rejects unknown --format", async () => {
    await matrix(krsPath, { format: "xml" as never });
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("filters rows by --service", async () => {
    await matrix(krsPath, { service: ["Other"] });
    const out = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(out).not.toContain("PlaceOrder");
  });

  it("--no-totals hides ΣC headers", async () => {
    await matrix(krsPath, { noTotals: true });
    const out = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(out).not.toContain("ΣC");
  });

  // AT-1062 AT-N: default is show-all; --omit-empty drops rows/columns whose
  // every cell is empty (an operation-less usecase / an unreferenced table).
  it("--omit-empty drops empty rows/columns; the default keeps them", async () => {
    const sparseKrs = `
system EC {
  database OrderDB {
    table OrderTable { label "Order table" }
    table AuditTable { label "Audit table" }
  }
  service Svc {
    domain D {
      usecase PlaceOrder { resource OrderDB.OrderTable { operations create, read } }
      usecase Ponder {}
    }
  }
}
`;
    await writeFile(krsPath, sparseKrs, "utf-8");

    await matrix(krsPath, {});
    const shown = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(shown).toContain("Ponder");
    expect(shown).toContain("Audit table");

    stdoutSpy.mockClear();
    await matrix(krsPath, { omitEmpty: true });
    const omitted = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(omitted).toContain("PlaceOrder");
    expect(omitted).not.toContain("Ponder");
    expect(omitted).not.toContain("Audit table");
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("--writes-only drops read-only rows and keeps writing usecases", async () => {
    await matrix(krsPath, { writesOnly: true });
    const out = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(out).toContain("PlaceOrder");
    expect(out).not.toContain("Search");
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("--external / --no-external filter [external] resource columns", async () => {
    const externalKrs = `
system EC {
  database OrderDB {
    table OrderTable { label "Order table" }
  }
  service Svc {
    domain D {
      usecase PlaceOrder {
        resource OrderDB.OrderTable { operations create, read }
        resource PaymentAPI [external] {
          label "Payment API"
          operations create
        }
      }
    }
  }
}
`;
    await writeFile(krsPath, externalKrs, "utf-8");

    await matrix(krsPath, { external: true });
    const externalOnly = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(externalOnly).toContain("Payment API");
    expect(externalOnly).not.toContain("Order table");

    stdoutSpy.mockClear();
    await matrix(krsPath, { noExternal: true });
    const withoutExternal = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(withoutExternal).toContain("Order table");
    expect(withoutExternal).not.toContain("Payment API");
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("picks up top-level (unassigned) blocks emitted by `karasu translate`", async () => {
    // Mirrors `karasu translate --from db ... --emit-bindings` output: top-level
    // `database` and `service` with no enclosing `system { ... }`. compileProject
    // now wraps these via withUnassignedSystem so matrix is no longer empty.
    const orphanKrs = `
database OrderDB {
  table OrdersTable { label "orders" }
}

service OrderDBService {
  domain OrderDBData {
    usecase ManageOrders {
      resource OrderDB.OrdersTable {
        operations select:read, insert:create, update, delete
      }
    }
  }
}
`;
    await writeFile(krsPath, orphanKrs, "utf-8");
    await matrix(krsPath, { service: ["OrderDBService"] });
    const out = stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(out).toContain("ManageOrders");
    // Column header uses the resource label ("orders"), not the id, but the
    // CRUD letters confirm the cell resolved correctly with no `?` suffix.
    expect(out).toContain("orders");
    expect(out).toContain("CRUD");
  });
});
