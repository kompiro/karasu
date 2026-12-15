import { describe, it, expect } from "vitest";
import { compile } from "../index.js";

/** The edges a page draws, as `from kind to`. */
function edgesOn(krs: string, viewPath: string[]): string[] {
  const { svg } = compile(krs, { viewPath });
  return [
    ...svg.matchAll(/data-edge-from="([^"]*)" data-edge-to="([^"]*)" data-edge-kind="(\w+)"/g),
  ]
    .map(([, from, to, kind]) => `${from} ${kind} ${to}`)
    .sort();
}

describe("the page of a system draws what the root draws of it (#3660)", () => {
  // One edge of every family a frame of the root derives from its content.
  const SYSTEM = `system S {
  service Orders {
    delivers App
    domain Cart { Cart -> Charge }
    domain Checkout {
      Checkout -> Charge
      Checkout --> Charge
      usecase Place { resource Store.orders }
    }
  }
  service Billing { domain Charge }
  client App {}
  database Store { table orders {} }
  Billing -> Orders "asks"
}`;

  it("draws the derived edges as well as the written ones", () => {
    const page = edgesOn(SYSTEM, ["S"]);
    expect(page).toEqual(edgesOn(SYSTEM, []));
    expect(page).toEqual([
      "Billing sync Orders",
      "Orders async Billing",
      "Orders sync App",
      "Orders sync Billing",
      "Orders sync Store",
    ]);
  });

  it("opens the domain edges behind a derived edge", () => {
    const { svg } = compile(SYSTEM, { viewPath: ["S"] });
    expect(svg).toContain("data-domain-edges=");
  });

  it("draws the second system of a file the same way", () => {
    expect(edgesOn(`system First { service A {} }\n${SYSTEM}`, ["S"])).toEqual(edgesOn(SYSTEM, []));
  });
});
