import { describe, expect, it } from "vitest";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { compileSystemDiff } from "./compile-diff.js";

/**
 * The view of a service in a compare draws the cards of both sides on one canvas, so
 * a card beside the frame on one side may have the id of a card of the other (#4346).
 */

async function compare(before: string, after: string, viewPath = ["Shop", "Sales"]) {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/p/before.krs", before);
  await fs.writeFile("/p/after.krs", after);
  const { svg } = await compileSystemDiff({
    beforeEntryPath: "/p/before.krs",
    afterEntryPath: "/p/after.krs",
    fs,
    viewPath,
  });
  const all = (pattern: RegExp): string[] =>
    [...svg.matchAll(pattern)].map(([tag, id, to]) => {
      const state = /data-diff-state="([^"]*)"/.exec(tag)?.[1] ?? "none";
      return to === undefined ? `${id} ${state}` : `${id} -> ${to} ${state}`;
    });
  return {
    svg,
    cards: all(/<g data-node-id="([^"]*)"[^>]*>/g).sort(),
    edges: all(/<g data-edge-from="([^"]*)" data-edge-to="([^"]*)"[^>]*>/g).sort(),
  };
}

describe("a removed domain with the id of a domain of another service (#4346)", () => {
  it("draws both, each with its own edge", async () => {
    const { svg, cards, edges } = await compare(
      `system Shop {
  service Sales {
    domain Order { Order -> Billing }
    domain Billing { label "Billing (old)" }
  }
  service Finance { domain Ledger {} }
}`,
      `system Shop {
  service Sales { domain Order { Order -> Shop.Finance.Billing } }
  service Finance {
    domain Ledger {}
    domain Billing { label "Billing (new)" }
  }
}`,
    );
    expect(svg).toContain(">Billing (old)<");
    expect(svg).toContain(">Billing (new)<");
    expect(cards).toEqual(["Billing removed", "Finance.Billing none", "Order unchanged"]);
    expect(edges).toEqual(["Order -> Billing removed", "Order -> Finance.Billing none"]);
  });
});

describe("a path without its system, where the systems change order (#4346)", () => {
  it("keys the ghosts against the cards of the service that is drawn", async () => {
    const admin = "system Admin { service Sales { domain Report {} } }";
    const { svg, cards } = await compare(
      `${admin}
system Shop {
  service Sales { domain Order {} domain Billing { label "Billing (old)" } }
  service Finance {}
}`,
      `system Shop {
  service Sales { domain Order { Order -> Shop.Finance.Billing } }
  service Finance { domain Billing { label "Billing (new)" } }
}
${admin}`,
      ["Sales"],
    );
    expect(svg).toContain(">Billing (old)<");
    expect(cards).toEqual(["Billing removed", "Finance.Billing none", "Order unchanged"]);
  });
});

describe("a user with the id of a card of the other side (#4346)", () => {
  const FINANCE = "service Finance { domain Buyer {} }";

  it("draws a removed user beside a domain of another service that is new here", async () => {
    const { cards, edges } = await compare(
      `system Shop { user Buyer {} Buyer -> Sales service Sales { domain Order {} } ${FINANCE} }`,
      `system Shop { service Sales { domain Order { Order -> Shop.Finance.Buyer } } ${FINANCE} }`,
    );
    expect(cards).toEqual(["Buyer none", "Order unchanged", "Shop.Buyer removed"]);
    expect(edges).toEqual(["Order -> Buyer none", "Shop.Buyer -> Sales removed"]);
  });

  it("keeps a user unchanged when a domain with its id is removed", async () => {
    const { cards, edges } = await compare(
      "system Shop { user Order {} Order -> Sales service Sales { domain Pay {} domain Order {} } }",
      "system Shop { user Order {} Order -> Sales service Sales { domain Pay {} } }",
    );
    expect(cards).toEqual(["Order removed", "Pay unchanged", "Shop.Order unchanged"]);
    expect(edges).toEqual(["Shop.Order -> Sales unchanged"]);
  });

  it("tells a removed user from one whose key spells its quoted id", async () => {
    const { cards, edges } = await compare(
      `system Shop { user Order {} user "Shop.Order" {} Order -> Sales
  "Shop.Order" -> Sales
  service Sales { domain Pay {} } }`,
      "system Shop { user Order {} Order -> Sales service Sales { domain Pay {} domain Order {} } }",
    );
    expect(cards).toHaveLength(4);
    expect(new Set(cards).size).toBe(4);
    expect(cards.filter((card) => card.endsWith(" removed"))).toHaveLength(1);
    expect(cards).toContain("Shop.Order unchanged");
    expect(edges.map((edge) => edge.split(" ").at(-1)).sort()).toEqual(["removed", "unchanged"]);
  });
});

describe("one user declared twice, which the model reports (#4346)", () => {
  it("keeps a card for each, the same on both sides", async () => {
    const model = `system Shop {
  user Buyer { label "one" } user Buyer { label "two" }
  Buyer -> Sales
  service Sales { domain Order {} }
}`;
    const { cards } = await compare(model, model);
    expect(cards).toEqual(["Buyer unchanged", "Order unchanged", "Shop.Buyer unchanged"]);
  });
});

describe("a new service of another system with the id of a removed card (#4346)", () => {
  it("draws both", async () => {
    const { cards } = await compare(
      `system Shop { service Sales { domain Pay {} domain "Mail.Post" {} } }
system Mail { service Post {} }`,
      `system Shop { service Sales { domain Pay {} } Sales -> Mail.Post }
system Mail { service Post {} }`,
    );
    expect(cards).toHaveLength(3);
    expect(new Set(cards.map((card) => card.split(" ")[0])).size).toBe(3);
  });
});
