import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Parser } from "../parser/parser.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { ImportResolver } from "../fs/import-resolver.js";
import { compile } from "../compile/compile.js";
import { buildDrillDownSvg } from "./drill-down-svg.js";
import { anchorId } from "./svg-renderer.js";
import { withUnassignedSystem } from "../view/unassigned-system.js";
import type { KrsNode } from "../types/ast.js";
import { resetRegistryToBuiltins } from "./shapes.js";
import { buildSystemAnchorPaths } from "./system-anchor-paths.js";
import { systemAnchorOwners } from "./anchor-owner.js";

// #4189: a hash names a system level by its leaf id, and `nodePathIndex` covers
// only service / domain / client (and top-level infra). A usecase level reloaded
// or opened from a copied link fell back to the root. `buildSystemAnchorPaths`
// gives every other drillable id the level the static bundle shows for it, and
// the bundle's anchor owner reads the same map, so the two surfaces agree
// (TPL-1827).

beforeEach(() => {
  resetRegistryToBuiltins();
});

const anchorPaths = (src: string) => buildSystemAnchorPaths(Parser.parse(src).value);

const levelIds = (svg: string): string[] =>
  [...svg.matchAll(/<g id="(krs-system-[^"]+)" class="krs-view[^"]*">/g)].map((m) => m[1]);

describe("buildSystemAnchorPaths", () => {
  it("gives a usecase with children its full drill path", () => {
    const paths = anchorPaths(`
system Shop {
  database OrderDB { table Orders {} }
  service OrderService {
    domain Ordering {
      usecase PlaceOrder { resource OrderDB.Orders }
    }
  }
}
`);
    expect(paths.get("PlaceOrder")).toEqual(["Shop", "OrderService", "Ordering", "PlaceOrder"]);
  });

  it("leaves out an id the node-path index covers and a usecase with no level", () => {
    // `OrderDB` sits inside the system, where the index (top-level infra only)
    // does not reach it; the bundle gives it a level, so it is here too.
    const paths = anchorPaths(`
system Shop {
  database OrderDB { table Orders {} }
  service OrderService {
    domain Ordering {
      usecase PlaceOrder { resource OrderDB.Orders }
      usecase Empty {}
    }
  }
}
`);
    expect([...paths.keys()]).toEqual(["OrderDB", "PlaceOrder"]);
    expect(paths.get("OrderDB")).toEqual(["Shop", "OrderDB"]);
  });

  it("writes a top-level node's usecase without a system segment, as the index does", () => {
    const paths = anchorPaths(`
system Shop { service Api {} }
service Parked {
  domain Inbox {
    usecase Read { resource Store.Mail }
  }
}
storage Store { bucket Mail {} }
`);
    expect(paths.get("Read")).toEqual(["Parked", "Inbox", "Read"]);
  });

  it("names the first level the walk reaches for a shared usecase id, which the bundle shows", () => {
    const src = `
system Shop {
  database DB { table T {} }
  service A { domain DA { usecase Same { resource DB.T } } }
  service B { domain DB2 { usecase Same { resource DB.T } } }
}
`;
    const file = Parser.parse(src).value;
    const paths = buildSystemAnchorPaths(file);
    expect(paths.get("Same")).toEqual(["Shop", "A", "DA", "Same"]);

    const { system } = systemAnchorOwners(file.nodePathIndex, [], paths);
    expect(system.namesNode(["Shop", "A", "DA", "Same"])).toBe(true);
    expect(system.namesNode(["Shop", "B", "DB2", "Same"])).toBe(false);
    // One level for the anchor in the bundle.
    const ids = levelIds(buildDrillDownSvg(file).svg);
    expect(ids.filter((id) => id === anchorId("system", "Same"))).toHaveLength(1);
  });

  it("is carried on the org compile result, which the app restores a hash through", () => {
    const result = compile(
      `system Shop {
  database DB { table T {} }
  service S { domain D { usecase U { resource DB.T } } }
}`,
      { diagramType: "org" },
    );
    expect(result.diagramType).toBe("org");
    if (result.diagramType !== "org") return;
    expect(result.systemAnchorPaths.get("U")).toEqual(["Shop", "S", "D", "U"]);
  });
});

const EXAMPLES = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../examples");

function walk(dir: string, out: string[]): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

describe("every system level a shipped example's bundle emits restores in the app (#4189)", () => {
  const logical = (absolute: string) => `/${relative(EXAMPLES, absolute).split(sep).join("/")}`;
  const files = walk(EXAMPLES, []).sort();
  const entries = files.filter((f) => f.endsWith(".krs")).map(logical);
  const fs = new InMemoryFileSystemProvider();

  beforeAll(async () => {
    for (const file of files) await fs.writeFile(logical(file), readFileSync(file, "utf8"));
  });

  it("finds each anchor in the node-path index or the anchor paths", async () => {
    let usecaseLevels = 0;
    const missing: string[] = [];
    for (const entry of entries) {
      const { krsFile } = await new ImportResolver(fs).resolve(entry);
      const paths = buildSystemAnchorPaths(krsFile);
      // The app looks a hash up by the id it parses, which is sanitized; the
      // raw-vs-sanitized gap is #4138's, so compare in the sanitized space.
      const restorable = new Set(
        [...krsFile.nodePathIndex.keys(), ...paths.keys()].map((id) => anchorId("system", id)),
      );
      for (const id of levelIds(buildDrillDownSvg(krsFile).svg)) {
        if (id === anchorId("system", "root")) continue;
        if (!restorable.has(id)) missing.push(`${entry} ${id}`);
      }
      const usecases = new Set<string>();
      const collect = (node: KrsNode): void => {
        if (node.kind === "usecase") usecases.add(node.id);
        node.children.forEach(collect);
      };
      withUnassignedSystem(krsFile).forEach(collect);
      usecaseLevels += [...paths.keys()].filter((id) => usecases.has(id)).length;
    }
    expect(missing).toEqual([]);
    // The corpus measures the usecase case only if it has usecase levels.
    expect(usecaseLevels).toBeGreaterThan(0);
  });
});
