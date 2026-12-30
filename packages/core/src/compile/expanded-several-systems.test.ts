import { describe, expect, it } from "vitest";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { compile } from "./compile.js";
import { compileSystemDiff } from "./compile-diff.js";

/**
 * Only a canvas of one system draws the frame of a service expanded in place, its
 * lines and its ⊖ button. The app keeps the expanded services while the text is
 * edited, so it asks for them on a canvas of several systems too. That canvas lost
 * the service, every line of the view with it, and drew no ⊖ (#4096).
 */

const SHOP = `system Shop {
  user U {}
  service Order {
    domain Cart { Cart -> Item "asks" }
  }
  service Stock {
    domain Item {}
  }
  U -> Order "buys"
}`;
const EXPANDED: ReadonlySet<string> = new Set(["Order", "Stock"]);

/** A model with several frames on the root, and what the second one adds. */
const SEVERAL: [string, string][] = [
  ["a second system", `${SHOP}\nsystem Admin { service Console {} }`],
  [
    "a second system with an expanded service too",
    `${SHOP}\nsystem Admin { service Order { domain Cart {} } }`,
  ],
  ["a system before it", `system Admin { service Console {} }\n${SHOP}`],
  ["a top-level service", `${SHOP}\nservice Console {}`],
  [
    "a line between the systems",
    `${SHOP}\nsystem Admin {\n  service Console {\n    Console -> Shop.Order.Cart "reads"\n  }\n}`,
  ],
];

const draw = (source: string, expandedContainers?: ReadonlySet<string>) => {
  const result = compile(source, {
    diagramType: "system",
    interactive: true,
    nodeControls: true,
    expandedContainers,
  });
  if (result.diagramType !== "system") throw new Error("not a system diagram");
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result;
};

const compare = async (
  before: string,
  after: string,
  expandedContainers?: ReadonlySet<string>,
): Promise<string> => {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/before.krs", before);
  await fs.writeFile("/after.krs", after);
  const result = await compileSystemDiff({
    beforeEntryPath: "/before.krs",
    afterEntryPath: "/after.krs",
    fs,
    viewPath: [],
    interactive: true,
    nodeControls: true,
    expandedContainers,
  });
  return result.svg;
};

describe("a service expanded in place, on a canvas of several systems (#4096)", () => {
  it.each(SEVERAL)("is drawn as if it was never expanded, beside %s", (_, source) => {
    const { svg, nodeMetadataByPath } = draw(source, EXPANDED);
    const plain = draw(source);
    expect(svg).toBe(plain.svg);
    expect(nodeMetadataByPath).toEqual(plain.nodeMetadataByPath);
    expect(svg).toContain('data-node-path="Shop.Order"');
    expect(svg).toContain('data-edge-label="buys"');
    expect(svg).not.toContain("data-expand-node");
  });

  it("is open again on a canvas of one system", () => {
    const { svg } = draw(SHOP, EXPANDED);
    expect(svg).toContain('data-node-path="Shop.Order.Cart"');
    expect(svg).toContain('data-edge-label="buys"');
    expect(svg).toContain('data-expand-node="Order"');
  });

  // One system on each side is still a canvas of two frames when they differ.
  it.each([
    ["the system is renamed", SHOP, SHOP.replace("system Shop", "system Store")],
    ["a second system is added", SHOP, SEVERAL[0][1]],
    ["a second system is removed", SEVERAL[0][1], SHOP],
    ["the first system is removed", SEVERAL[2][1], SHOP],
    ["a model of two systems is removed", SEVERAL[0][1], ""],
    [
      "a system is put around a top-level service",
      "service Order { domain Cart {} }",
      "system Shop { service Order { domain Cart {} } }",
    ],
  ])("stays a card in a compare where %s", async (_, before, after) => {
    const svg = await compare(before, after, EXPANDED);
    expect(svg).toBe(await compare(before, after));
    expect(svg).toMatch(/data-node-path="(\w+\.)?Order"/);
    expect(svg).not.toContain("data-expand-node");
  });

  it("is open in a compare of one system", async () => {
    const svg = await compare(SHOP, SHOP.replace("user U {}", "user U {}\n  user V {}"), EXPANDED);
    expect(svg).toContain('data-node-path="Shop.Order.Cart"');
    expect(svg).toContain('data-expand-node="Order"');
  });
});
