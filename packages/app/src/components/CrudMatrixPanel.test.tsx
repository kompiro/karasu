// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { CrudMatrixPanel } from "./CrudMatrixPanel.js";
import { Parser } from "@karasu-tools/core";

afterEach(cleanup);

const KRS = `
system EC {
  database OrderDB {
    table OrderTable { label "Order table" }
  }
  queue Bus {
    queue Created { label "Order created" }
  }
  service OrderService {
    label "Order service"
    domain D {
      usecase PlaceOrder {
        label "Place order"
        resource OrderDB.OrderTable { operations create, read }
        resource Bus.Created { operations create }
      }
    }
  }
  service ReportService {
    label "Report service"
    domain R {
      usecase ExportReport {
        label "Export report"
        resource OrderDB.OrderTable { operations read }
      }
    }
  }
}
`;

function parseSystems() {
  return Parser.parse(KRS).value.systems;
}

describe("CrudMatrixPanel", () => {
  it("renders rows for each usecase, columns for each infra resource, and totals", () => {
    render(<CrudMatrixPanel systems={parseSystems()} />);
    expect(screen.getByText("Place order")).toBeTruthy();
    expect(screen.getByText("Export report")).toBeTruthy();
    expect(screen.getByText("Order table")).toBeTruthy();
    // CR cell for PlaceOrder × OrderTable
    expect(screen.getAllByText("CR").length).toBeGreaterThan(0);
  });

  it("filters rows by service via dropdown", () => {
    render(<CrudMatrixPanel systems={parseSystems()} />);
    const select = screen.getAllByRole("combobox")[0];
    fireEvent.change(select, { target: { value: "ReportService" } });
    expect(screen.queryByText("Place order")).toBeNull();
    expect(screen.getByText("Export report")).toBeTruthy();
  });

  it("filters columns by infra kind", () => {
    render(<CrudMatrixPanel systems={parseSystems()} />);
    const selects = screen.getAllByRole("combobox");
    fireEvent.change(selects[1], { target: { value: "queue" } });
    expect(screen.queryByText("Order table")).toBeNull();
    expect(screen.getByText("Order created")).toBeTruthy();
  });

  it("gives usecases that share an id in two domains a row each (#4300)", () => {
    const krs = `
system Shop {
  service Shop1 {
    domain Orders { usecase Create { label "Create order" resource DB.OrdersT { operations create } } }
    domain Users { usecase Create { label "Create user" resource DB.UsersT { operations create } } }
  }
  database DB { table OrdersT table UsersT }
}
`;
    render(<CrudMatrixPanel systems={Parser.parse(krs).value.systems} />);
    const cells = (label: string) =>
      [...screen.getByText(label).closest("tr")!.children].map((td) => td.textContent);
    expect(cells("Create order")).toEqual(["Create order", "Orders", "C", "", "1", "0", "0", "0"]);
    expect(cells("Create user")).toEqual(["Create user", "Users", "", "C", "1", "0", "0", "0"]);
  });

  it("shows the label of the domain, and as many cells in every row as in the header (#4300)", () => {
    const krs = KRS.replace("domain D {", 'domain D {\n      label "Ordering"');
    const { container } = render(<CrudMatrixPanel systems={Parser.parse(krs).value.systems} />);
    const grid = [...container.querySelectorAll("tr")].map((tr) =>
      [...tr.children].map((cell) => cell.textContent),
    );
    expect(grid[0].slice(0, 2)).toEqual(["usecase \\ resource", "domain"]);
    expect(grid.find((row) => row[0] === "Place order")?.[1]).toBe("Ordering");
    // `domain R` has no label, so its id is shown.
    expect(grid.find((row) => row[0] === "Export report")?.[1]).toBe("R");
    expect(new Set(grid.map((row) => row.length)).size).toBe(1);
  });
});
