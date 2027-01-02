import { describe, it, expect } from "vitest";
import { Parser } from "../parser/parser.js";
import { extractTeamDependencies } from "./team-dependency-extract.js";
import {
  formatTeamDependenciesAsCsv,
  formatTeamDependenciesAsMarkdown,
} from "./team-dependency-format.js";

const MODEL = `
system Shop {
  service Checkout {
    domain Cart {
      Cart -> Authorization "Authorize card"
      Cart --> Picking "Reserve stock"
    }
  }
  service Payments {
    domain Authorization { Authorization -> Settlement "post entry" }
    domain Settlement {}
  }
  service Fulfillment {
    domain Picking {}
    domain Shipping { Shipping -> Settlement "Settle" }
  }
  service Platform {}

  Checkout -> Platform "Read config"
}

organization Shop {
  team checkout { label "Checkout Team" owns Checkout }
  team payments {
    label "Payments Team"
    owns Payments
    team pci { label "PCI WG" owns Settlement }
  }
  team fulfillment { label "Fulfillment Team" owns Fulfillment }
}
`;

const report = extractTeamDependencies(Parser.parse(MODEL).value);

describe("formatTeamDependenciesAsMarkdown", () => {
  const md = formatTeamDependenciesAsMarkdown(report);

  it("draws a team x team matrix whose marks are the .krs arrows", () => {
    expect(md).toContain(
      "| from \\ to | Checkout Team | Payments Team | PCI WG | Fulfillment Team |",
    );
    // Checkout depends on Payments synchronously and on Fulfillment asynchronously.
    expect(md).toContain("| Checkout Team | — | -> |  | --> |");
  });

  it("parenthesizes a nested pair so it reads as present but not cross-team", () => {
    // `pci` is a sub-team of `payments`, so an edge between their holdings is
    // real but not a path across the org.
    const nestedRow = md.split("\n").find((l) => l.startsWith("| Payments Team |"))!;
    expect(nestedRow).toContain("(->)");
  });

  it("carries provenance, with `~` on endpoints whose team was inherited", () => {
    expect(md).toContain("## Dependencies");
    expect(md).toContain(
      '| Checkout Team | Payments Team | sync | cross-team | 1 | Shop.Checkout.Cart~ -> Shop.Payments.Authorization~ "Authorize card" |',
    );
  });

  it("lists the unowned remainder rather than presenting a partial join as complete", () => {
    expect(md).toContain("## Unowned endpoints");
    expect(md).toContain("| Shop.Platform | service |");
    expect(md).toContain("endpoint(s) name a node no team owns");
  });

  it("says so when nothing was derived, instead of printing an empty table", () => {
    const none = extractTeamDependencies(
      Parser.parse(`system S { service A {} }\norganization O { team t { owns A } }`).value,
    );
    expect(formatTeamDependenciesAsMarkdown(none)).toContain("_(no team dependencies derived)_");
    expect(formatTeamDependenciesAsMarkdown(none)).toContain(
      "_(every endpoint resolved to a team)_",
    );
  });

  it("says a model with no organization has no matrix, without going silent", () => {
    const none = extractTeamDependencies(Parser.parse(`system S { service A {} }`).value);
    const noOrgMd = formatTeamDependenciesAsMarkdown(none);
    expect(noOrgMd).toContain("_(no organization declared)_");
    // No matrix to draw, but the sections that report what the join covered
    // still run — see `still reports the unowned remainder…` below.
    expect(noOrgMd).not.toContain("| from \\ to |");
    expect(noOrgMd).toContain("## Unowned endpoints");
  });
});

describe("formatTeamDependenciesAsCsv", () => {
  const csv = formatTeamDependenciesAsCsv(report);
  const rows = csv.trim().split("\n");

  it("is tidy data: one row per fact, discriminated by `relation`", () => {
    expect(rows[0]).toBe(
      "relation,from_team,to_team,edge_kind,node,node_kind,inside_kind,edges,via,from_team_path,to_team_path",
    );
    expect(rows).toContain(
      `cross-team,checkout,payments,sync,,,,1,"Shop.Checkout.Cart~ -> Shop.Payments.Authorization~ ""Authorize card""",Shop.checkout,Shop.payments`,
    );
  });

  it("carries the nested pair with its own relation value rather than dropping it", () => {
    expect(rows.some((r) => r.startsWith("nested,payments,pci,sync,"))).toBe(true);
  });

  it("carries unowned endpoints in the same table so one pass reads both facts", () => {
    expect(rows.some((r) => r.startsWith("unowned,,,,Shop.Platform,service,,"))).toBe(true);
  });

  it("quotes a field containing a comma", () => {
    const withComma = extractTeamDependencies(
      Parser.parse(`
system S {
  service A { domain Da { Da -> Db "read, then write" } }
  service B { domain Db {} }
}
organization O { team ta { owns A } team tb { owns B } }
`).value,
    );
    expect(formatTeamDependenciesAsCsv(withComma)).toContain(
      '"S.A.Da~ -> S.B.Db~ ""read, then write"""',
    );
  });
});

describe("markdown / csv robustness", () => {
  it("escapes a `|` in a label so the table keeps its column count", () => {
    const piped = extractTeamDependencies(
      Parser.parse(`
system S {
  service A { domain Da { Da -> Db "a | b" } }
  service B { domain Db {} }
}
organization O { team ta { label "Alpha | Beta" owns A } team tb { owns B } }
`).value,
    );
    const md = formatTeamDependenciesAsMarkdown(piped);
    const rows = md.split("\n").filter((l) => l.startsWith("|"));
    // Drop escaped pipes, then count the real column separators.
    const columns = rows.map((r) => r.split("\\|").join("").split("|").length);
    // Header, separator and body row of the matrix all declare 3 columns.
    expect(columns.slice(0, 3)).toEqual([columns[0], columns[0], columns[0]]);
    expect(md).toContain("Alpha \\| Beta");
  });

  it("still reports the unowned remainder when the model declares no organization", () => {
    // The default surface must not be silent about a join that covered
    // nothing while the csv projection reports it.
    const noOrg = extractTeamDependencies(
      Parser.parse(`system S { service A {} service B {} A -> B }`).value,
    );
    const md = formatTeamDependenciesAsMarkdown(noOrg);
    expect(md).toContain("_(no organization declared)_");
    expect(md).toContain("## Unowned endpoints");
    expect(md).toContain("| S.A | service |");
  });
});

describe("structural overlap projections (#2637)", () => {
  const OVERLAP = extractTeamDependencies(
    Parser.parse(`
system Shop {
  service Checkout { domain Pricing {} }
  service Payments {}
}
organization Shop {
  team checkout { label "Checkout Team" owns Checkout }
  team payments { label "Payments Team" owns Payments owns Pricing }
}
`).value,
  );

  it("gets its own markdown section, not a row among the dependencies", () => {
    const md = formatTeamDependenciesAsMarkdown(OVERLAP);
    expect(md).toContain("## Structural overlap");
    expect(md).toContain(
      "| Shop.Checkout.Pricing | Payments Team | Shop.Checkout | Checkout Team |",
    );
    // A containment fact must not be counted as an edge-induced dependency.
    expect(md).toContain("_(no team dependencies derived)_");
  });

  it("says so in markdown when no ownership crosses containment", () => {
    const flat = extractTeamDependencies(
      Parser.parse(`system S { service A {} }\norganization O { team t { owns A } }`).value,
    );
    expect(formatTeamDependenciesAsMarkdown(flat)).toContain(
      "_(no ownership crosses containment)_",
    );
  });

  it("is a csv row discriminated by its own relation value", () => {
    const rows = formatTeamDependenciesAsCsv(OVERLAP).trim().split("\n");
    expect(
      rows.some((r) =>
        r.startsWith(
          "structural-overlap,payments,checkout,,Shop.Checkout.Pricing,domain,service,,",
        ),
      ),
    ).toBe(true);
  });

  it("emits one csv row per team pair rather than joining ids with a separator", () => {
    // A team id may contain `|` (`team "x|y"` parses), so a joined field cannot
    // be split back — the hazard `dependencyKey` and `pairKey` already refuse.
    const coOwned = extractTeamDependencies(
      Parser.parse(`
system S {
  service A { domain Da {} }
}
organization O {
  team "x|y" { owns A }
  team "p,q" { owns Da }
  team plain { owns Da }
}
`).value,
    );
    const rows = formatTeamDependenciesAsCsv(coOwned)
      .trim()
      .split("\n")
      .filter((r) => r.startsWith("structural-overlap"));
    // Two inner teams x one enclosing team = two rows, each carrying one id.
    expect(rows).toHaveLength(2);
    expect(rows.some((r) => r.startsWith(`structural-overlap,"p,q",x|y,`))).toBe(true);
    expect(rows.some((r) => r.startsWith("structural-overlap,plain,x|y,"))).toBe(true);
  });

  it("keeps an owner of both sides out of the projections", () => {
    // The overlap exists because `za` crosses; `af` owns both sides and so is
    // part of no breach. It must appear in neither the markdown row nor as an
    // `af,af` csv pair.
    const shared = extractTeamDependencies(
      Parser.parse(`
system Shop {
  service Outer { domain Inner {} }
}
organization Shop {
  team af { owns Outer owns Inner }
  team za { owns Inner }
}
`).value,
    );
    const rows = formatTeamDependenciesAsCsv(shared)
      .trim()
      .split("\n")
      .filter((r) => r.startsWith("structural-overlap"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("structural-overlap,za,af,");
    expect(rows.some((r) => r.startsWith("structural-overlap,af,af,"))).toBe(false);
    expect(formatTeamDependenciesAsMarkdown(shared)).toContain(
      "| Shop.Outer.Inner | za | Shop.Outer | af | cross-team |",
    );
  });

  it("carries the nested / cross-team distinction into the markdown table", () => {
    const md = formatTeamDependenciesAsMarkdown(OVERLAP);
    expect(md).toContain("| node | owned by | inside | owned by | relation |");
    expect(md).toContain(
      "| Shop.Checkout.Pricing | Payments Team | Shop.Checkout | Checkout Team | cross-team |",
    );
  });
});
