import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { InMemoryFileSystemProvider } from "./in-memory-provider";
import { BlockOwnership } from "./block-ownership";
import { ImportResolver } from "./import-resolver";
import { analyze } from "../resolver/warnings";
import { buildAllViewsSvg, compile, compileProject } from "../compile/compile";
import { boundaryScopeKey, type KrsNode } from "../types/ast";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("ImportResolver", () => {
  let fs: InMemoryFileSystemProvider;
  let resolver: ImportResolver;

  beforeEach(() => {
    fs = new InMemoryFileSystemProvider();
    resolver = new ImportResolver(fs);
  });

  describe("single file (no imports)", () => {
    it("resolves a single krs file", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `system Test {
          service Svc
        }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.krsFile.systems).toHaveLength(1);
      expect(result.krsFile.systems[0].id).toBe("Test");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    });

    it("returns error diagnostic for missing file", async () => {
      const result = await resolver.resolve("/missing.krs");
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({ severity: "error", code: "file-not-found" }),
      );
    });
  });

  describe("style imports", () => {
    it("resolves @import for style files", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `@import "default.krs.style"
system Test {
  service Svc
}`,
      );
      await fs.writeFile(
        "/project/default.krs.style",
        `user {
  background-color: #1D4ED8;
  shape: user;
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.styleSheets).toHaveLength(1);
      expect(result.styleSheets[0].rules).toHaveLength(1);
      expect(result.styleSheets[0].rules[0].properties["background-color"]).toBe("#1D4ED8");
    });

    it("returns warning diagnostic for missing style file", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `@import "missing.krs.style"
system Test {
  service Svc
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({ severity: "warning", code: "style-file-not-found" }),
      );
    });
  });

  describe("node imports", () => {
    it("resolves import { X } from another file", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { Payment } from "services/payment.krs"
system EC {
  service ECommerce
}`,
      );
      await fs.writeFile(
        "/project/services/payment.krs",
        `system EC {
  service Payment [external]
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      // EC system should have both ECommerce and Payment
      const ecSystem = result.krsFile.systems.find((s) => s.id === "EC");
      expect(ecSystem).toBeDefined();
      const childIds = ecSystem!.children.map((c) => c.id);
      expect(childIds).toContain("ECommerce");
      expect(childIds).toContain("Payment");
    });

    // Regression coverage for #412 — `examples/ja/ec-platform/05-multifile/` was
    // the originating reproduction (top-level `service` in one file, named-
    // imported and stub-referenced from a `system` in another). TPL-1160
    // checklist item 5 ("top-level 宣言を named import で `system` 内に取り込む
    // `.krs`") is locked in by this test plus the two that follow (tag
    // preservation and multi-system fan-out). The end-to-end variant that runs
    // the same scenario against the actual example files lives at the bottom
    // of this file under the ec-platform/05-multifile suite.
    it("fills stub in system.children when importing a top-level service by name", async () => {
      await fs.writeFile(
        "/project/system.krs",
        `import { ECommerce } from "./ecommerce.krs"
system ECPlatform {
  service ECommerce
}`,
      );
      await fs.writeFile(
        "/project/ecommerce.krs",
        `service ECommerce {
  label "ECサイト"
  domain Order {
    label "受注"
    usecase PlaceOrder { label "注文を受け付ける" }
  }
}`,
      );

      const result = await resolver.resolve("/project/system.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      // ECommerce should be a child of ECPlatform with its domains
      const system = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(system).toBeDefined();
      const ecommerce = system!.children.find((c) => c.id === "ECommerce");
      expect(ecommerce).toBeDefined();
      expect(ecommerce!.children.map((c) => c.id)).toContain("Order");

      // Top-level services should not include ECommerce (it was merged into the system)
      expect(result.krsFile.services.map((s) => s.id)).not.toContain("ECommerce");
    });

    it("preserves stub tags when importing a top-level service by name", async () => {
      await fs.writeFile(
        "/project/system.krs",
        `import { ECommerce } from "./ecommerce.krs"
system ECPlatform {
  service ECommerce [external]
}`,
      );
      await fs.writeFile(
        "/project/ecommerce.krs",
        `service ECommerce {
  label "ECサイト"
  domain Order { label "受注" }
}`,
      );

      const result = await resolver.resolve("/project/system.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      const system = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      const ecommerce = system!.children.find((c) => c.id === "ECommerce");
      expect(ecommerce).toBeDefined();
      // Stub tag [external] must be preserved
      expect(ecommerce!.tags).toContain("external");
      // Definition content must be present
      expect(ecommerce!.children.map((c) => c.id)).toContain("Order");
    });

    it("fills stubs in all systems when multiple systems reference the same top-level service", async () => {
      await fs.writeFile(
        "/project/system.krs",
        `import { ECommerce } from "./ecommerce.krs"
system ECPlatform {
  service ECommerce
}
system Legacy {
  service ECommerce
}`,
      );
      await fs.writeFile(
        "/project/ecommerce.krs",
        `service ECommerce {
  domain Order { label "受注" }
}`,
      );

      const result = await resolver.resolve("/project/system.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      for (const sysId of ["ECPlatform", "Legacy"]) {
        const system = result.krsFile.systems.find((s) => s.id === sysId);
        const ecommerce = system!.children.find((c) => c.id === "ECommerce");
        expect(ecommerce).toBeDefined();
        expect(ecommerce!.children.map((c) => c.id)).toContain("Order");
      }
    });

    it("adds top-level service as system child when referenced only in edges (no stub)", async () => {
      await fs.writeFile(
        "/project/system.krs",
        `import { ECommerce } from "./ecommerce.krs"
import { Payment } from "./payment.krs"
system ECPlatform {
  service Inventory { domain Stock { usecase CheckStock {} } }
  ECommerce -> Payment "決済を処理する"
  ECommerce -> Inventory "在庫を確認する"
}`,
      );
      await fs.writeFile(
        "/project/ecommerce.krs",
        `service ECommerce {
  label "ECサイト"
  domain Order { usecase PlaceOrder {} }
}`,
      );
      await fs.writeFile(
        "/project/payment.krs",
        `service Payment {
  label "決済サービス"
  domain Billing { usecase Charge {} }
}`,
      );

      const result = await resolver.resolve("/project/system.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      const system = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(system).toBeDefined();
      const childIds = system!.children.map((c) => c.id);

      // ECommerce and Payment are referenced in edges → added as children with full definitions
      expect(childIds).toContain("ECommerce");
      expect(childIds).toContain("Payment");

      const ecommerce = system!.children.find((c) => c.id === "ECommerce");
      expect(ecommerce!.children.map((c) => c.id)).toContain("Order");

      const payment = system!.children.find((c) => c.id === "Payment");
      expect(payment!.children.map((c) => c.id)).toContain("Billing");

      // Should not appear at top level
      expect(result.krsFile.services.map((s) => s.id)).not.toContain("ECommerce");
      expect(result.krsFile.services.map((s) => s.id)).not.toContain("Payment");
    });

    it.each([
      ["B", true],
      ["Shop.B", true],
      ["Shop.B.D", true],
      ["Other.B", false],
    ])(
      "an edge to %s puts the top-level service B in the system: %s (#3655)",
      async (target, joins) => {
        await fs.writeFile(
          "/project/index.krs",
          `import { B } from "lib.krs"
system Shop {
  service A {}
  A -> ${target}
}`,
        );
        await fs.writeFile("/project/lib.krs", `service B { domain D {} }`);

        const { krsFile } = await resolver.resolve("/project/index.krs");
        expect(krsFile.systems[0].children.map((c) => c.id)).toEqual(joins ? ["A", "B"] : ["A"]);
        expect(krsFile.services.map((s) => s.id)).toEqual(joins ? [] : ["B"]);
      },
    );

    it("keeps top-level service in services when not referenced in any system edges", async () => {
      await fs.writeFile(
        "/project/system.krs",
        `import { SharedLib } from "./shared.krs"
system ECPlatform {
  service Inventory {}
}`,
      );
      await fs.writeFile(
        "/project/shared.krs",
        `service SharedLib {
  domain Core { usecase DoSomething {} }
}`,
      );

      const result = await resolver.resolve("/project/system.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      // SharedLib has no edges in ECPlatform → stays at top level
      const system = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(system!.children.map((c) => c.id)).not.toContain("SharedLib");
      expect(result.krsFile.services.map((s) => s.id)).toContain("SharedLib");
    });

    it("reports error for non-existent identifier", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { NonExistent } from "other.krs"
system Test {
  service Svc
}`,
      );
      await fs.writeFile(
        "/project/other.krs",
        `system Test {
  service Actual
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({
          severity: "error",
          code: "import-id-not-found",
          params: expect.objectContaining({ id: "NonExistent" }),
        }),
      );
    });

    it("reports error for missing import file", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { X } from "missing.krs"
system Test {
  service Svc
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({ severity: "error", code: "file-not-found" }),
      );
    });

    it("merges deploy nodes into existing deploy block matched by id", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { PaymentService } from "payment.krs"
deploy Production {
  label "prod-env"
  oci OrderService {
    image "order:latest"
  }
}`,
      );
      await fs.writeFile(
        "/project/payment.krs",
        `deploy Production {
  label "payment-infra"
  oci PaymentService {
    image "payment:latest"
  }
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      // Deploy blocks should be merged by id ("Production"), not by label
      // (labels differ: "prod-env" vs "payment-infra")
      expect(result.krsFile.deploys).toHaveLength(1);
      const nodeIds = result.krsFile.deploys[0].nodes.map((n) => n.id);
      expect(nodeIds).toContain("OrderService");
      expect(nodeIds).toContain("PaymentService");
    });

    describe("deploy unit id uniqueness on the named-import path (#2713)", () => {
      const unitFile = (id: string) =>
        `deploy prod {\n  oci ${id} {\n    image "${id}:latest"\n  }\n}`;

      it("reports the same unit id named from two files, keeping one unit", async () => {
        // The wildcard path has always raised this; the named path appended
        // unconditionally, so one collision was an error assembled one way and
        // silent the other. Both now run the same guard.
        await fs.writeFile("/p/a.krs", unitFile("app"));
        await fs.writeFile("/p/b.krs", unitFile("app"));
        await fs.writeFile(
          "/p/main.krs",
          `import { app } from "./a.krs"\nimport { app } from "./b.krs"\n`,
        );

        const result = await resolver.resolve("/p/main.krs");
        const dup = result.diagnostics.filter((d) => d.code === "duplicate-node-in-deploy");
        expect(dup).toHaveLength(1);
        expect(dup[0].severity).toBe("error");
        expect(dup[0].params).toEqual({ nodeId: "app", deployId: "prod" });
        expect(result.krsFile.deploys[0].nodes.map((n) => n.id)).toEqual(["app"]);
      });

      it("takes one unit from an id listed twice in one import, without a diagnostic", async () => {
        // The identical object arriving twice is a redundant listing, not a
        // collision — reporting it would be the unit conflicting with itself.
        // Silent and idempotent, like re-listing one id in `facets`.
        await fs.writeFile("/p/a.krs", unitFile("app"));
        await fs.writeFile("/p/main.krs", `import { app, app } from "./a.krs"\n`);

        const result = await resolver.resolve("/p/main.krs");
        expect(
          result.diagnostics.filter((d) => d.code === "duplicate-node-in-deploy"),
        ).toHaveLength(0);
        expect(result.krsFile.deploys[0].nodes.map((n) => n.id)).toEqual(["app"]);
      });

      it("reports a source-local collision exactly once when the named import opens the block", async () => {
        // One mistake, one report. The parser already saw this collision inside
        // `a.krs`, so the merge folds the repeat instead of saying it again.
        await fs.writeFile(
          "/p/a.krs",
          `deploy prod {\n  oci app { image "one" }\n  oci app { image "two" }\n}`,
        );
        await fs.writeFile("/p/main.krs", `import { app } from "./a.krs"\n`);

        const result = await resolver.resolve("/p/main.krs");
        expect(
          result.diagnostics.filter((d) => d.code === "duplicate-node-in-deploy"),
        ).toHaveLength(1);
        expect(result.krsFile.deploys[0].nodes.map((n) => n.id)).toEqual(["app"]);
      });

      it.each([
        ["wildcard", `import "./a.krs"`],
        ["named", `import { app } from "./a.krs"`],
      ])(
        "reports a source-local collision once when a %s import merges into an open block",
        async (_name, importLine) => {
          // Both merge paths fold through `DeployOrgMerge.mergeDeployUnits`. Before #2713 the
          // parser said nothing here, so the merge's report was the only one;
          // adding the per-file check would have made every such collision
          // report twice had the merge not stopped repeating it.
          await fs.writeFile(
            "/p/a.krs",
            `deploy prod {\n  oci app { image "one" }\n  oci app { image "two" }\n}`,
          );
          await fs.writeFile(
            "/p/main.krs",
            `${importLine}\ndeploy prod {\n  oci web { image "w" }\n}\n`,
          );

          const result = await resolver.resolve("/p/main.krs");
          expect(
            result.diagnostics.filter((d) => d.code === "duplicate-node-in-deploy"),
          ).toHaveLength(1);
          expect(result.krsFile.deploys[0].nodes.map((n) => n.id)).toEqual(["web", "app"]);
        },
      );

      it("leaves distinct unit ids alone", async () => {
        await fs.writeFile("/p/a.krs", unitFile("app"));
        await fs.writeFile("/p/b.krs", unitFile("web"));
        await fs.writeFile(
          "/p/main.krs",
          `import { app } from "./a.krs"\nimport { web } from "./b.krs"\n`,
        );

        const result = await resolver.resolve("/p/main.krs");
        expect(
          result.diagnostics.filter((d) => d.code === "duplicate-node-in-deploy"),
        ).toHaveLength(0);
        expect(result.krsFile.deploys[0].nodes.map((n) => n.id)).toEqual(["app", "web"]);
      });
    });
  });

  describe("path syntax (Issue #927)", () => {
    it("resolves a 3-segment path Sys.Svc.Dom", async () => {
      await fs.writeFile(
        "/project/main.krs",
        `import { ECPlatform.ECommerce.Order } from "./services.krs"
deploy Production {
  oci app {
    runtime "k"
    realizes Order
  }
}`,
      );
      await fs.writeFile(
        "/project/services.krs",
        `system ECPlatform {
  service ECommerce {
    domain Order {}
    domain Catalog {}
  }
}`,
      );

      const result = await resolver.resolve("/project/main.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      // ECPlatform should exist with ECommerce as ancestor stub of Order
      const sys = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(sys).toBeDefined();
      const svc = sys!.children.find((c) => c.id === "ECommerce");
      expect(svc).toBeDefined();
      const dom = svc!.children.find((c) => c.id === "Order");
      expect(dom).toBeDefined();
      expect(dom!.kind).toBe("domain");

      // Catalog (sibling not requested) should NOT have been imported.
      const catalog = svc!.children.find((c) => c.id === "Catalog");
      expect(catalog).toBeUndefined();
    });

    it("resolves a 2-segment path Sys.Svc (equivalent to bare-id Svc)", async () => {
      await fs.writeFile(
        "/project/main.krs",
        `import { ECPlatform.ECommerce } from "./services.krs"`,
      );
      await fs.writeFile(
        "/project/services.krs",
        `system ECPlatform {
  service ECommerce { domain Order {} }
}`,
      );

      const result = await resolver.resolve("/project/main.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      const sys = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      const svc = sys!.children.find((c) => c.id === "ECommerce");
      expect(svc).toBeDefined();
      // The leaf is copied with its full subtree, so Order comes along.
      expect(svc!.children.some((c) => c.id === "Order")).toBe(true);
    });

    it("disambiguates same-id services across different systems via path", async () => {
      await fs.writeFile(
        "/project/main.krs",
        `import { OrderSystemV2.OrderService } from "./services.krs"`,
      );
      await fs.writeFile(
        "/project/services.krs",
        `system OrderSystemV1 {
  service OrderService { domain Legacy {} }
}
system OrderSystemV2 {
  service OrderService { domain Modern {} }
}`,
      );

      const result = await resolver.resolve("/project/main.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      // Only V2 should be present.
      const v1 = result.krsFile.systems.find((s) => s.id === "OrderSystemV1");
      expect(v1).toBeUndefined();
      const v2 = result.krsFile.systems.find((s) => s.id === "OrderSystemV2");
      expect(v2).toBeDefined();
      const svc = v2!.children.find((c) => c.id === "OrderService");
      expect(svc!.children.some((c) => c.id === "Modern")).toBe(true);
      expect(svc!.children.some((c) => c.id === "Legacy")).toBe(false);
    });

    it("emits import-path-not-found when nothing matches the path", async () => {
      await fs.writeFile("/project/main.krs", `import { Missing.Foo } from "./services.krs"`);
      await fs.writeFile("/project/services.krs", `system ECPlatform { service ECommerce {} }`);

      const result = await resolver.resolve("/project/main.krs");
      // Suffix narrowing (#2088 D2) starts at the last segment: no node named
      // `Foo` exists at all, so that segment is the one reported.
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({
          severity: "error",
          code: "import-path-not-found",
          params: expect.objectContaining({ failedAt: 1 }),
        }),
      );
    });

    it("emits import-path-not-found when an intermediate segment is missing", async () => {
      await fs.writeFile(
        "/project/main.krs",
        `import { ECPlatform.NotThere.Order } from "./services.krs"`,
      );
      await fs.writeFile(
        "/project/services.krs",
        `system ECPlatform {
  service ECommerce { domain Order {} }
}`,
      );

      const result = await resolver.resolve("/project/main.krs");
      const diag = result.diagnostics.find((d) => d.code === "import-path-not-found");
      expect(diag).toBeDefined();
      if (diag?.code !== "import-path-not-found") throw new Error("kind mismatch");
      // Right-to-left narrowing (#2088 D2): `Order` matched, and the segment
      // that emptied the pool is `NotThere` — reported as "no ancestor with
      // that id above Order".
      expect(diag.params.failedAt).toBe(1);
      expect(diag.params.lastResolvedId).toBe("Order");
    });

    it("does not affect wildcard imports — they continue to take the whole file", async () => {
      await fs.writeFile(
        "/project/main.krs",
        `import "./services.krs"
deploy Production { oci app { runtime "k" realizes Order } }`,
      );
      await fs.writeFile(
        "/project/services.krs",
        `system ECPlatform { service ECommerce { domain Order {} } }`,
      );

      const result = await resolver.resolve("/project/main.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
      // Whole system imported.
      const sys = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(sys!.children.some((c) => c.id === "ECommerce")).toBe(true);
    });

    it("merges multiple leaves under one shared ancestor stub when listed in the same import block", async () => {
      // Two paths in the same import statement share the ancestor walk, so
      // ECommerce ends up as a single stub holding both Order and Catalog.
      await fs.writeFile(
        "/project/main.krs",
        `import { ECPlatform.ECommerce.Order, ECPlatform.ECommerce.Catalog } from "./services.krs"`,
      );
      await fs.writeFile(
        "/project/services.krs",
        `system ECPlatform {
  service ECommerce {
    domain Order {}
    domain Catalog {}
    domain Member {}
  }
}`,
      );

      const result = await resolver.resolve("/project/main.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      const sys = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      const svcs = sys!.children.filter((c) => c.id === "ECommerce");
      expect(svcs).toHaveLength(1); // single shared stub
      const childIds = svcs[0].children.map((c) => c.id);
      expect(childIds).toContain("Order");
      expect(childIds).toContain("Catalog");
      expect(childIds).not.toContain("Member"); // not requested
    });
  });

  describe("chained imports", () => {
    it("resolves A -> B -> C chain", async () => {
      await fs.writeFile(
        "/project/a.krs",
        `import { Svc2, Svc3 } from "b.krs"
system Chain {
  service Svc1
}`,
      );
      await fs.writeFile(
        "/project/b.krs",
        `import { Svc3 } from "c.krs"
system Chain {
  service Svc2
}`,
      );
      await fs.writeFile(
        "/project/c.krs",
        `system Chain {
  service Svc3
}`,
      );

      const result = await resolver.resolve("/project/a.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      const chainSystem = result.krsFile.systems.find((s) => s.id === "Chain");
      expect(chainSystem).toBeDefined();
      const childIds = chainSystem!.children.map((c) => c.id);
      expect(childIds).toContain("Svc1");
      expect(childIds).toContain("Svc2");
      expect(childIds).toContain("Svc3");
    });
  });

  describe("circular import detection", () => {
    it("detects circular krs imports", async () => {
      await fs.writeFile(
        "/project/a.krs",
        `import { Y } from "b.krs"
system Circular {
  service X
}`,
      );
      await fs.writeFile(
        "/project/b.krs",
        `import { X } from "a.krs"
system Circular {
  service Y
}`,
      );

      const result = await resolver.resolve("/project/a.krs");
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({
          severity: "warning",
          code: "circular-import",
        }),
      );
    });

    it("loads a sheet one file imports twice once, with no warning (#3513)", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `@import "a.krs.style"
@import "a.krs.style"
system Test {
  service Svc
}`,
      );
      await fs.writeFile("/project/a.krs.style", `user { background-color: #000; }`);

      const result = await resolver.resolve("/project/index.krs");
      expect(result.styleSheets.map((s) => s.sheetId)).toEqual(["/project/a.krs.style"]);
      expect(result.diagnostics).toEqual([]);
    });
  });

  /**
   * A sheet cannot `@import`, so a style import is never part of a cycle: a
   * sheet reached again is a DAG re-arrival (TPL-1381), and it is one sheet at
   * its first position. A path is relative to the file that declares it, so an
   * imported file finds the sheet beside it (#3714). One row per import form
   * that can carry a file's `@import` into the importer.
   */
  describe("style imports carried through the import graph (#3513, #3714)", () => {
    const FORMS = [
      ["whole-file", (_id: string, path: string) => `import "${path}"`],
      ["named", (id: string, path: string) => `import { ${id} } from "${path}"`],
    ] as const;

    it.each(FORMS)(
      "%s: two files that @import one sheet load it once, with no warning",
      async (_form, importOf) => {
        await fs.writeFile(
          "/project/index.krs",
          `${importOf("A", "a.krs")}\n${importOf("B", "b.krs")}\n`,
        );
        await fs.writeFile(
          "/project/a.krs",
          `@import "shared.krs.style"\nsystem A {\n  service A1\n}\n`,
        );
        await fs.writeFile(
          "/project/b.krs",
          `@import "shared.krs.style"\nsystem B {\n  service B1\n}\n`,
        );
        await fs.writeFile("/project/shared.krs.style", `user { background-color: #000; }`);

        const result = await resolver.resolve("/project/index.krs");
        expect(result.styleSheets.map((s) => s.sheetId)).toEqual(["/project/shared.krs.style"]);
        expect(result.diagnostics).toEqual([]);
      },
    );

    it.each(FORMS)(
      "%s: an imported file in a subdirectory resolves @import beside itself",
      async (_form, importOf) => {
        await fs.writeFile("/project/index.krs", `${importOf("Q", "sub/q.krs")}\n`);
        await fs.writeFile(
          "/project/sub/q.krs",
          `@import "t.krs.style"\nsystem Q {\n  service Q1\n}\n`,
        );
        await fs.writeFile("/project/sub/t.krs.style", `user { background-color: #000; }`);

        const result = await resolver.resolve("/project/index.krs");
        expect(result.styleSheets.map((s) => s.sheetId)).toEqual(["/project/sub/t.krs.style"]);
        expect(result.diagnostics).toEqual([]);
      },
    );

    it("a directory import carries the @import of a file in it, resolved beside that file", async () => {
      await fs.writeFile("/project/index.krs", `import "sub/"\n`);
      await fs.writeFile(
        "/project/sub/q.krs",
        `@import "t.krs.style"\nsystem Q {\n  service Q1\n}\n`,
      );
      await fs.writeFile("/project/sub/t.krs.style", `user { background-color: #000; }`);

      const result = await resolver.resolve("/project/index.krs");
      expect(result.styleSheets.map((s) => s.sheetId)).toEqual(["/project/sub/t.krs.style"]);
      expect(result.diagnostics).toEqual([]);
    });

    it("resolves a file's @import once, beside it, when a second path reaches it from another directory", async () => {
      // b.krs reaches sub/a.krs again through `../`: the cached resolution is
      // reused as it is, never resolved a second time against b's directory.
      await fs.writeFile("/project/index.krs", `import "sub/a.krs"\nimport "x/b.krs"\n`);
      await fs.writeFile(
        "/project/sub/a.krs",
        `@import "t.krs.style"\nsystem A {\n  service A1\n}\n`,
      );
      await fs.writeFile(
        "/project/x/b.krs",
        `import "../sub/a.krs"\nsystem B {\n  service B1\n}\n`,
      );
      await fs.writeFile("/project/sub/t.krs.style", `user { background-color: #000; }`);

      const result = await resolver.resolve("/project/index.krs");
      expect(result.styleSheets.map((s) => s.sheetId)).toEqual(["/project/sub/t.krs.style"]);
      expect(result.diagnostics).toEqual([]);
    });

    it("dedupes one sheet written two ways, including through ../", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `@import "sub/t.krs.style"
import "sub/q.krs"
import "other/r.krs"
system Main {
  service M1
}`,
      );
      await fs.writeFile(
        "/project/sub/q.krs",
        `@import "t.krs.style"\nsystem Q {\n  service Q1\n}\n`,
      );
      await fs.writeFile(
        "/project/other/r.krs",
        `@import "../sub/t.krs.style"\nsystem R {\n  service R1\n}\n`,
      );
      await fs.writeFile("/project/sub/t.krs.style", `user { background-color: #000; }`);

      const result = await resolver.resolve("/project/index.krs");
      expect(result.styleSheets.map((s) => s.sheetId)).toEqual(["/project/sub/t.krs.style"]);
      expect(result.diagnostics).toEqual([]);
    });

    it("keeps a sheet at the position where it is reached first", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `@import "first.krs.style"
import "x.krs"
system Main {
  service M1
}`,
      );
      await fs.writeFile(
        "/project/x.krs",
        `@import "second.krs.style"\n@import "first.krs.style"\nsystem X {\n  service X1\n}\n`,
      );
      await fs.writeFile("/project/first.krs.style", `user { background-color: #111; }`);
      await fs.writeFile("/project/second.krs.style", `user { background-color: #222; }`);

      const result = await resolver.resolve("/project/index.krs");
      expect(result.styleSheets.map((s) => s.sheetId)).toEqual([
        "/project/first.krs.style",
        "/project/second.krs.style",
      ]);
    });
  });

  describe("organization and ownerIndex merging", () => {
    it("merges organizations and ownerIndex from the parsed file", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `system MySystem {
  service ECommerce {}
  service Payment {}
}
organization Corp {
  team ecTeam {
    label "EC開発チーム"
    owns ECommerce
    owns Payment
  }
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.krsFile.organizations).toHaveLength(1);
      // ownerIndex is keyed by each owned node's full path (#2548).
      expect(result.krsFile.ownerIndex.get("MySystem.ECommerce")).toBe("ecTeam");
      expect(result.krsFile.ownerIndex.get("MySystem.Payment")).toBe("ecTeam");
    });
  });

  describe("edge merging", () => {
    it("merges edges related to imported nodes", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { Payment } from "payment.krs"
system EC {
  service ECommerce
  ECommerce -> Payment "pay"
}`,
      );
      await fs.writeFile(
        "/project/payment.krs",
        `system EC {
  service Payment [external]
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const ecSystem = result.krsFile.systems.find((s) => s.id === "EC");
      expect(ecSystem).toBeDefined();

      // Payment should be merged into the system
      const childIds = ecSystem!.children.map((c) => c.id);
      expect(childIds).toContain("Payment");

      // The edge ECommerce -> Payment should exist in the original system
      expect(ecSystem!.edges).toContainEqual(
        expect.objectContaining({ from: "ECommerce", to: "Payment" }),
      );
    });

    it.each(["B", "Shop.B", "Shop.B.D"])(
      "brings the edge to a child written as %s (#3655)",
      async (target) => {
        await fs.writeFile(
          "/project/index.krs",
          `import { B } from "lib.krs"
system Shop { service A {} }`,
        );
        await fs.writeFile(
          "/project/lib.krs",
          `system Shop {
  service A {}
  service B { domain D {} }
  service C {}
  A -> ${target} "asks"
  A -> Shop.C "not asked for"
}`,
        );

        const result = await resolver.resolve("/project/index.krs");
        const [shop] = result.krsFile.systems;
        expect(shop.edges.map((e) => [e.to, e.label])).toEqual([[target, "asks"]]);
      },
    );

    it.each(["B.D", '"B.D"', "Shop.B.Gone", '"B.gone"'])(
      "brings an edge that names the child as %s, which no view draws, to be reported (#3655)",
      async (target) => {
        await fs.writeFile(
          "/project/index.krs",
          `import { B } from "lib.krs"
system Shop { service A {} }`,
        );
        await fs.writeFile(
          "/project/lib.krs",
          `system Shop {
  service A {}
  service B { domain D {} }
  service C {}
  A -> ${target} "asks"
  A -> C.Gone "not asked for"
}`,
        );

        const { krsFile } = await resolver.resolve("/project/index.krs");
        expect(krsFile.systems[0].edges.map((e) => e.label)).toEqual(["asks"]);
        const reported = analyze(krsFile, []).filter((w) =>
          [
            "unresolved-edge-endpoint",
            "cross-system-ref-unresolved",
            "edge-endpoint-not-at-scope",
          ].includes(w.kind),
        );
        expect(reported).toHaveLength(1);
      },
    );

    it("leaves an edge through a child that stands for another system in its file (#3655)", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { Erp } from "lib.krs"
system Shop { service A {} }`,
      );
      await fs.writeFile(
        "/project/lib.krs",
        `import "erp.krs"
system Shop {
  service A {}
  service Erp [external] {}
  A -> Erp.Ledger "posts"
}`,
      );
      await fs.writeFile("/project/erp.krs", `system Erp { service Ledger {} }`);

      const { krsFile } = await resolver.resolve("/project/index.krs");
      expect(krsFile.systems[0].children.map((c) => c.id)).toContain("Erp");
      expect(krsFile.systems[0].edges).toEqual([]);

      // It names a node of the service itself here, so it comes along to be reported.
      await fs.writeFile(
        "/project/lib.krs",
        `system Shop {
  service A {}
  service Erp [external] { domain Ledger {} }
  A -> Erp.Ledger "posts"
}`,
      );
      const own = (await new ImportResolver(fs).resolve("/project/index.krs")).krsFile;
      expect(own.systems[0].edges.map((e) => e.label)).toEqual(["posts"]);
    });

    it("keeps edges over the same pair that differ in kind or label (#2780)", async () => {
      // The spec's dedup identity is (from, to, kind, label). This path once
      // compared only (from, to): the importer's `->` decided the arrow for
      // the imported `-->`, and the labelled edge vanished altogether.
      await fs.writeFile(
        "/project/index.krs",
        `import { Payment } from "payment.krs"
system EC {
  service ECommerce
  ECommerce -> Payment
}`,
      );
      await fs.writeFile(
        "/project/payment.krs",
        `system EC {
  service Payment
  ECommerce --> Payment
  ECommerce -> Payment "refund"
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const ecSystem = result.krsFile.systems.find((s) => s.id === "EC")!;
      expect(
        ecSystem.edges.map((e) => `${e.from}-${e.kind}->${e.to} ${e.label ?? ""}`).sort(),
      ).toEqual([
        "ECommerce-async->Payment ",
        "ECommerce-sync->Payment ",
        "ECommerce-sync->Payment refund",
      ]);
    });

    it("does not duplicate the same edge declared on both sides of a named import", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { Payment } from "payment.krs"
system EC {
  service ECommerce
  ECommerce -> Payment "pay"
}`,
      );
      await fs.writeFile(
        "/project/payment.krs",
        `system EC {
  service Payment
  ECommerce -> Payment "pay"
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const ecSystem = result.krsFile.systems.find((s) => s.id === "EC")!;
      expect(ecSystem.edges).toHaveLength(1);
    });
  });

  describe("wildcard import", () => {
    it("merges all system blocks from the imported file", async () => {
      await fs.writeFile(
        "/project/platform.krs",
        `import "team-ec.krs"
import "team-payment.krs"`,
      );
      await fs.writeFile(
        "/project/team-ec.krs",
        `system ECPlatform {
  service OrderService
}`,
      );
      await fs.writeFile(
        "/project/team-payment.krs",
        `system ECPlatform {
  service PaymentService
}`,
      );

      const result = await resolver.resolve("/project/platform.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      const ecSystem = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(ecSystem).toBeDefined();
      const childIds = ecSystem!.children.map((c) => c.id);
      expect(childIds).toContain("OrderService");
      expect(childIds).toContain("PaymentService");
    });

    it("merges edges from same-named system across files", async () => {
      await fs.writeFile(
        "/project/platform.krs",
        `import "team-ec.krs"
import "team-payment.krs"`,
      );
      await fs.writeFile(
        "/project/team-ec.krs",
        `system ECPlatform {
  service OrderService
  OrderService -> PaymentService
}`,
      );
      await fs.writeFile(
        "/project/team-payment.krs",
        `system ECPlatform {
  service PaymentService
}`,
      );

      const result = await resolver.resolve("/project/platform.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);

      const ecSystem = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(ecSystem).toBeDefined();
      expect(ecSystem!.edges).toContainEqual(
        expect.objectContaining({ from: "OrderService", to: "PaymentService" }),
      );
    });

    it.each([
      ["A -> B", "A -> Shop.B"],
      ["A -> Shop.B", "A -> B"],
    ])("is one edge when one file writes `%s` and another `%s` (#3655)", async (one, other) => {
      await fs.writeFile(
        "/project/platform.krs",
        `import "one.krs"
import "other.krs"
system Shop {
  service A
  service B
}`,
      );
      await fs.writeFile("/project/one.krs", `system Shop { ${one} "asks" }`);
      // One end that differs in the kind and one in the label stay edges of their own.
      await fs.writeFile(
        "/project/other.krs",
        `system Shop {
  ${other} "asks"
  ${other.replace("->", "-->")} "asks"
  ${other} "tells"
}`,
      );

      const { krsFile } = await resolver.resolve("/project/platform.krs");
      const edges = krsFile.systems[0].edges.map((e) => [e.kind, e.label, e.loc.file]);
      expect(edges).toEqual([
        ["sync", "asks", "/project/one.krs"],
        ["async", "asks", "/project/other.krs"],
        ["sync", "tells", "/project/other.krs"],
      ]);
    });

    it.each(["A -> B", "A -> Shop.B"])(
      "counts two lines of one file the same when the second is `%s` (#3655)",
      async (second) => {
        const lib = `system Shop { service A {} service B {}\n A -> B\n ${second}\n}`;
        await fs.writeFile("/project/lib.krs", lib);
        await fs.writeFile("/project/index.krs", `import "lib.krs"\nsystem Shop { service C {} }`);
        const countIn = async (entry: string) =>
          (await resolver.resolve(entry)).krsFile.systems[0].edges.length;

        // Two as they are written, one where the block they arrive in unions them.
        expect(await countIn("/project/lib.krs")).toBe(2);
        expect(await countIn("/project/index.krs")).toBe(1);
      },
    );

    it("keeps a path and a quoted id that join to one string, dedups each (#3655)", async () => {
      await fs.writeFile(
        "/project/platform.krs",
        `import "path.krs"
import "quoted.krs"
system Shop {
  service A
  service B
  service "Shop.B"
  A -> Shop.B
  A -> "Shop.B"
}`,
      );
      await fs.writeFile("/project/path.krs", `system Shop { A -> Shop.B }`);
      await fs.writeFile("/project/quoted.krs", `system Shop { A -> "Shop.B" }`);

      const result = await resolver.resolve("/project/platform.krs");
      const [shop] = result.krsFile.systems;
      const targets = shop.edges.map((e) => e.toPath ?? [e.to]);
      expect(targets).toHaveLength(2);
      expect(targets).toEqual(expect.arrayContaining([["Shop", "B"], ["Shop.B"]]));
    });

    it("keeps same-pair edges that differ in kind or label, dedups the exact duplicate (#2780)", async () => {
      // The spec's dedup identity is (from, to, kind, label). The system
      // reopen once left `kind` out, so whichever file merged first decided
      // whether the call was sync or async.
      await fs.writeFile(
        "/project/platform.krs",
        `import "team-ec.krs"
import "team-payment.krs"`,
      );
      await fs.writeFile(
        "/project/team-ec.krs",
        `system ECPlatform {
  service OrderService
  OrderService -> PaymentService "pay"
}`,
      );
      await fs.writeFile(
        "/project/team-payment.krs",
        `system ECPlatform {
  service PaymentService
  OrderService -> PaymentService "pay"
  OrderService --> PaymentService "pay"
  OrderService -> PaymentService "refund"
}`,
      );

      const result = await resolver.resolve("/project/platform.krs");
      const ecSystem = result.krsFile.systems.find((s) => s.id === "ECPlatform")!;
      expect(ecSystem.edges.map((e) => `${e.from}-${e.kind}->${e.to} ${e.label}`).sort()).toEqual([
        "OrderService-async->PaymentService pay",
        "OrderService-sync->PaymentService pay",
        "OrderService-sync->PaymentService refund",
      ]);
    });

    it("merges different systems from the imported file", async () => {
      await fs.writeFile("/project/index.krs", `import "services.krs"`);
      await fs.writeFile(
        "/project/services.krs",
        `system SystemA {
  service SvcA
}
system SystemB {
  service SvcB
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
      expect(result.krsFile.systems).toHaveLength(2);
      const ids = result.krsFile.systems.map((s) => s.id);
      expect(ids).toContain("SystemA");
      expect(ids).toContain("SystemB");
    });

    it("reports error for duplicate node ID in same-named system", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import "a.krs"
import "b.krs"`,
      );
      await fs.writeFile(
        "/project/a.krs",
        `system MySystem {
  service Duplicate {
    domain A {}
  }
}`,
      );
      await fs.writeFile(
        "/project/b.krs",
        `system MySystem {
  service Duplicate {
    domain B {}
  }
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({
          severity: "error",
          code: "duplicate-node-in-system",
          params: expect.objectContaining({ nodeId: "Duplicate" }),
        }),
      );
    });

    it("warns for top-level service declared outside any system block (Case B)", async () => {
      await fs.writeFile("/project/index.krs", `import "services.krs"`);
      await fs.writeFile(
        "/project/services.krs",
        `service StandaloneService

system MySystem {
  service OtherService
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({
          severity: "warning",
          code: "service-outside-system",
          params: expect.objectContaining({ serviceId: "StandaloneService" }),
        }),
      );
      // OtherService should be merged without warning
      const sys = result.krsFile.systems.find((s) => s.id === "MySystem");
      expect(sys).toBeDefined();
      expect(sys!.children.map((c) => c.id)).toContain("OtherService");
    });

    it("merges deploy blocks from wildcard import", async () => {
      await fs.writeFile("/project/index.krs", `import "infra.krs"`);
      await fs.writeFile(
        "/project/infra.krs",
        `deploy Production {
  oci OrderService {
    image "order:latest"
  }
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
      expect(result.krsFile.deploys).toHaveLength(1);
      expect(result.krsFile.deploys[0].id).toBe("Production");
    });

    it("merges same-named deploy blocks from wildcard import", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import "ec.krs"
import "payment.krs"`,
      );
      await fs.writeFile(
        "/project/ec.krs",
        `deploy Production {
  oci OrderService {
    image "order:latest"
  }
}`,
      );
      await fs.writeFile(
        "/project/payment.krs",
        `deploy Production {
  oci PaymentService {
    image "payment:latest"
  }
}`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
      expect(result.krsFile.deploys).toHaveLength(1);
      expect(result.krsFile.deploys[0].nodes).toHaveLength(2);
      const nodeIds = result.krsFile.deploys[0].nodes.map((n) => n.id);
      expect(nodeIds).toContain("OrderService");
      expect(nodeIds).toContain("PaymentService");
    });

    it("resolves two-pass edge: edge references service defined in later-loaded file", async () => {
      await fs.writeFile(
        "/project/platform.krs",
        `import "team-ec.krs"
import "team-payment.krs"`,
      );
      // OrderService references PaymentService which is in the second imported file
      await fs.writeFile(
        "/project/team-ec.krs",
        `system ECPlatform {
  service OrderService
  OrderService -> PaymentService
}`,
      );
      await fs.writeFile(
        "/project/team-payment.krs",
        `system ECPlatform {
  service PaymentService
}`,
      );

      const result = await resolver.resolve("/project/platform.krs");
      // No "not found" error for PaymentService — two-pass ensures all files are loaded first
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
      const ecSystem = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(ecSystem!.children.map((c) => c.id)).toContain("PaymentService");
    });
  });

  describe("directory import", () => {
    it("merges all .krs files in the directory", async () => {
      await fs.writeFile("/project/index.krs", `import "teams/"`);
      await fs.writeFile(
        "/project/teams/ec.krs",
        `system ECPlatform {
          service ECommerce
        }`,
      );
      await fs.writeFile(
        "/project/teams/payment.krs",
        `system ECPlatform {
          service Payment
        }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
      const ec = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(ec).toBeDefined();
      expect(ec!.children.map((c) => c.id)).toContain("ECommerce");
      expect(ec!.children.map((c) => c.id)).toContain("Payment");
    });

    it("loads files in alphabetical order", async () => {
      await fs.writeFile("/project/index.krs", `import "teams/"`);
      // b.krs declares duplicate ID that would error only if processed after a.krs
      await fs.writeFile(
        "/project/teams/a.krs",
        `system S {
          service Alpha
        }`,
      );
      await fs.writeFile(
        "/project/teams/b.krs",
        `system S {
          service Beta
        }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      // Alpha and Beta merged into same system S — no duplicate error
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
      const s = result.krsFile.systems.find((sys) => sys.id === "S");
      expect(s!.children.map((c) => c.id)).toEqual(["Alpha", "Beta"]);
    });

    it("excludes non-.krs files", async () => {
      await fs.writeFile("/project/index.krs", `import "assets/"`);
      await fs.writeFile("/project/assets/styles.krs.style", `user { background-color: #fff; }`);
      await fs.writeFile("/project/assets/system.krs", `system S { service Svc }`);

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
      expect(result.krsFile.systems).toHaveLength(1);
    });

    it("returns error diagnostic for missing directory", async () => {
      await fs.writeFile("/project/index.krs", `import "missing/"`);

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({
          severity: "error",
          code: "directory-not-found",
        }),
      );
    });

    it("does not double-merge a file imported both directly and via directory", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import "teams/ec.krs"
import "teams/"`,
      );
      await fs.writeFile(
        "/project/teams/ec.krs",
        `system ECPlatform {
          service ECommerce
        }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
      const ec = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      // ECommerce should appear exactly once
      expect(ec!.children.filter((c) => c.id === "ECommerce")).toHaveLength(1);
    });

    it("does not warn about circular import when entry file is in the imported directory", async () => {
      // system.krs lives in the same directory it imports — self-reference must be silently skipped
      await fs.writeFile(
        "/project/teams/system.krs",
        `import "./"

system ECPlatform {
  user Customer [human]
  Customer -> ECommerce "商品を購入する"
}`,
      );
      await fs.writeFile(
        "/project/teams/ec.krs",
        `system ECPlatform {
          service ECommerce
        }`,
      );

      const result = await resolver.resolve("/project/teams/system.krs");
      expect(result.diagnostics.filter((d) => d.severity === "warning")).toHaveLength(0);
      expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
      const sys = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(sys!.children.map((c) => c.id)).toContain("ECommerce");
    });
  });

  // End-to-end regression test for #412 (named import + top-level service +
  // stub reference inside a `system` block). Runs the actual example files
  // through ImportResolver — complementary to the synthetic-fixture unit
  // tests in `describe("node imports")` above. Closes TPL-1160
  // checklist item 5's coverage at the integration level so a refactor of
  // `mergeNamedImport` / `BareIdImports` that breaks the user-visible
  // example fails CI before #412 reappears.
  describe("ec-platform/05-multifile end-to-end (#412 / TPL-1160)", () => {
    it("merges both ECommerce and Payment into ECPlatform with full content preserved", async () => {
      const exampleDir = resolve(__dirname, "../../../../examples/ja/ec-platform/05-multifile");
      const provider = new InMemoryFileSystemProvider();
      await provider.writeFile(
        "/project/system.krs",
        readFileSync(resolve(exampleDir, "system.krs"), "utf8"),
      );
      await provider.writeFile(
        "/project/ecommerce.krs",
        readFileSync(resolve(exampleDir, "ecommerce.krs"), "utf8"),
      );
      await provider.writeFile(
        "/project/payment.krs",
        readFileSync(resolve(exampleDir, "payment.krs"), "utf8"),
      );

      const localResolver = new ImportResolver(provider);
      const result = await localResolver.resolve("/project/system.krs");

      expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);

      const platform = result.krsFile.systems.find((s) => s.id === "ECPlatform");
      expect(platform).toBeDefined();

      // Both imported top-level services must end up as children of the system
      // (the #412 failure mode left them as orphan top-level services and the
      // ECPlatform diagram rendered without them).
      const childIds = platform!.children.map((c) => c.id);
      expect(childIds).toContain("ECommerce");
      expect(childIds).toContain("Payment");
      expect(childIds).toContain("Inventory"); // declared inline — sanity check

      // Full content from the imported files must be preserved through the
      // merge — not just the id. ECommerce.Order and Payment have their
      // domains intact.
      const ecommerce = platform!.children.find((c) => c.id === "ECommerce");
      expect(ecommerce!.children.map((c) => c.id)).toContain("Order");
      const payment = platform!.children.find((c) => c.id === "Payment");
      expect(payment!.children.length).toBeGreaterThan(0);

      // Imported services must NOT leak into the top-level services array
      // (the #412 symptom included orphan top-level services rendered next to
      // the system instead of inside it).
      expect(result.krsFile.services.map((s) => s.id)).not.toContain("ECommerce");
      expect(result.krsFile.services.map((s) => s.id)).not.toContain("Payment");
    });
  });

  // ─── Spec §"Multi-file import semantics" (S1–S7) — Issue #1381 ─────────────
  // Locked in by TPL-1381 through TPL-2170.
  describe("multi-file import semantics (#1381)", () => {
    it("S5: DAG re-arrival of the same file is not a cycle — no circular-import warning", async () => {
      // index.krs → admin.krs → auth.krs   (named import)
      // index.krs → auth.krs               (wildcard import, second arrival)
      await fs.writeFile(
        "/project/index.krs",
        `import "admin.krs"
         import "auth.krs"
         system Blog { label "Top" }`,
      );
      await fs.writeFile(
        "/project/admin.krs",
        `import { Inner } from "auth.krs"
         system Blog { client AdminApp { } AdminApp -> Inner }`,
      );
      await fs.writeFile("/project/auth.krs", "system Blog { service Inner { } }");

      const result = await resolver.resolve("/project/index.krs");
      const cycleWarnings = result.diagnostics.filter((d) => d.code === "circular-import");
      expect(cycleWarnings).toEqual([]);
    });

    it("S5: a true cycle still produces a circular-import warning", async () => {
      await fs.writeFile("/project/a.krs", `import "b.krs"\nsystem X { }`);
      await fs.writeFile("/project/b.krs", `import "a.krs"\nsystem X { }`);

      const result = await resolver.resolve("/project/a.krs");
      const cycleWarnings = result.diagnostics.filter((d) => d.code === "circular-import");
      expect(cycleWarnings.length).toBeGreaterThan(0);
    });

    it("S2: whole-file import preserves all top-level + nested nodes after a named import preceded it", async () => {
      // The #1381 failure mode: admin.krs named-imports {Inner} from auth.krs;
      // then index.krs's `import "auth.krs"` previously returned an empty
      // KrsFile and silently dropped Outer / Db / SupportUser.
      await fs.writeFile(
        "/project/index.krs",
        `import "admin.krs"
         import "auth.krs"
         system Blog { label "Top" }`,
      );
      await fs.writeFile(
        "/project/admin.krs",
        `import { Inner } from "auth.krs"
         system Blog { client AdminApp { } AdminApp -> Inner }`,
      );
      await fs.writeFile(
        "/project/auth.krs",
        `system Blog {
           user SupportUser [human] { }
           service Inner { }
           service Outer { }
           database Db { table t }
         }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const blog = result.krsFile.systems.find((s) => s.id === "Blog");
      expect(blog).toBeDefined();
      const childIds = blog!.children.map((c) => c.id);
      // Every child declared in auth.krs's `system Blog` must end up in the
      // merged system, regardless of which import path brought it in.
      expect(childIds).toEqual(expect.arrayContaining(["SupportUser", "Inner", "Outer", "Db"]));
    });

    it("S3: reopened `system` merges children and root entry wins for `label`", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import "reader.krs"
         system Blog { label "Root choice" }`,
      );
      await fs.writeFile(
        "/project/reader.krs",
        `system Blog {
           label "Reader slice"
           user Reader [human] { }
           service Delivery { }
         }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const blog = result.krsFile.systems.find((s) => s.id === "Blog");
      expect(blog).toBeDefined();
      expect(blog!.label).toBe("Root choice");
      // Children from the imported file are still merged in.
      expect(blog!.children.map((c) => c.id)).toEqual(
        expect.arrayContaining(["Reader", "Delivery"]),
      );
      // The non-empty conflict surfaces as a warning.
      const conflicts = result.diagnostics.filter((d) => d.code === "system-property-conflict");
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].params).toMatchObject({
        blockId: "Blog",
        blockKind: "system",
        property: "label",
        chosen: "Root choice",
        ignored: "Reader slice",
      });
    });

    it("S3: importer with no `label` adopts the imported file's value silently", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import "reader.krs"
         system Blog { }`,
      );
      await fs.writeFile(
        "/project/reader.krs",
        `system Blog {
           label "Reader slice"
           user Reader [human] { }
         }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const blog = result.krsFile.systems.find((s) => s.id === "Blog");
      expect(blog!.label).toBe("Reader slice");
      expect(result.diagnostics.filter((d) => d.code === "system-property-conflict")).toEqual([]);
    });

    describe("S3: the value closest to the entry wins, whatever the import order (#3713)", () => {
      // y.krs carries a label from two levels down (z.krs); x.krs declares one a
      // single level down. x is closer, so it wins in either import order, and
      // the warning points at the declaration that lost.
      async function writeChain(order: "y-first" | "x-first", body: (label: string) => string) {
        const lines =
          order === "y-first"
            ? ['import "y.krs"', 'import "x.krs"']
            : ['import "x.krs"', 'import "y.krs"'];
        await fs.writeFile("/project/index.krs", `${lines.join("\n")}\n`);
        await fs.writeFile("/project/y.krs", `import "z.krs"\n${body("")}\n`);
        await fs.writeFile("/project/z.krs", body("FromZ"));
        await fs.writeFile("/project/x.krs", body("FromX"));
      }

      const BLOCKS = [
        [
          "system label",
          (v: string) => `system S {\n  ${v ? `label "${v}"` : ""}\n  service ${v || "Y"}Svc\n}`,
          (r: Awaited<ReturnType<ImportResolver["resolve"]>>) =>
            r.krsFile.systems.find((n) => n.id === "S")?.label,
          { blockKind: "system", property: "label" },
        ],
        [
          "system description",
          (v: string) =>
            `system S {\n  ${v ? `description "${v}"` : ""}\n  service ${v || "Y"}Svc\n}`,
          (r: Awaited<ReturnType<ImportResolver["resolve"]>>) =>
            r.krsFile.systems.find((n) => n.id === "S")?.properties.description,
          { blockKind: "system", property: "description" },
        ],
        [
          "deploy label",
          (v: string) => `deploy Prod {\n  ${v ? `label "${v}"` : ""}\n}`,
          (r: Awaited<ReturnType<ImportResolver["resolve"]>>) =>
            r.krsFile.deploys.find((d) => d.id === "Prod")?.label,
          { blockKind: "deploy", property: "label" },
        ],
        [
          "organization label",
          (v: string) => `organization Co {\n  ${v ? `label "${v}"` : ""}\n}`,
          (r: Awaited<ReturnType<ImportResolver["resolve"]>>) =>
            r.krsFile.organizations.find((o) => o.id === "Co")?.label,
          { blockKind: "organization", property: "label" },
        ],
      ] as const;

      for (const [name, body, read, params] of BLOCKS) {
        it.each(["y-first", "x-first"] as const)(`${name}: %s`, async (order) => {
          await writeChain(order, body);
          const result = await resolver.resolve("/project/index.krs");
          expect(read(result)).toBe("FromX");
          const conflicts = result.diagnostics.filter((d) => d.code === "system-property-conflict");
          expect(conflicts).toHaveLength(1);
          expect(conflicts[0].params).toMatchObject({
            ...params,
            chosen: "FromX",
            ignored: "FromZ",
          });
          expect(conflicts[0].loc?.file).toBe("/project/z.krs");
          // The other place is the block the value in use came from (#3762), not
          // y.krs, whose block the merge started from.
          const [kept, ...rest] = conflicts[0].related ?? [];
          expect(rest).toEqual([]);
          expect(kept).toMatchObject({ role: "kept", loc: { file: "/project/x.krs" } });
          expect(body("FromX").slice(kept.loc.start.offset)).toBe(body("FromX"));
        });
      }

      it("a named import of a deploy unit carries its file's distance", async () => {
        await fs.writeFile("/project/index.krs", `import { app } from "x.krs"\nimport "y.krs"\n`);
        await fs.writeFile(
          "/project/x.krs",
          `deploy Prod {\n  label "FromX"\n  oci app { runtime "Docker" }\n}\n`,
        );
        await fs.writeFile("/project/y.krs", `import "z.krs"\n`);
        await fs.writeFile(
          "/project/z.krs",
          `deploy Prod {\n  label "FromZ"\n  oci job { runtime "Docker" }\n}\n`,
        );

        const result = await resolver.resolve("/project/index.krs");
        expect(result.krsFile.deploys.find((d) => d.id === "Prod")?.label).toBe("FromX");
        const conflicts = result.diagnostics.filter((d) => d.code === "system-property-conflict");
        expect(conflicts.map((d) => [d.params, d.loc?.file])).toEqual([
          [expect.objectContaining({ chosen: "FromX", ignored: "FromZ" }), "/project/z.krs"],
        ]);
      });

      it("reports once, with the final winner, when an intermediate file's verdict is reversed at the root", async () => {
        // a.krs (1 step) imports b.krs; index also imports b.krs directly, so
        // b is 1 step away too and merged first: b wins the tie at the root,
        // though inside a.krs's own merge a's label won.
        await fs.writeFile("/project/index.krs", `import "b.krs"\nimport "a.krs"\n`);
        await fs.writeFile(
          "/project/a.krs",
          `import "b.krs"\nsystem S {\n  label "FromA"\n  service ASvc\n}\n`,
        );
        await fs.writeFile("/project/b.krs", `system S {\n  label "FromB"\n  service BSvc\n}\n`);

        const result = await resolver.resolve("/project/index.krs");
        const final = result.krsFile.systems.find((n) => n.id === "S")?.label;
        const conflicts = result.diagnostics.filter((d) => d.code === "system-property-conflict");
        expect(conflicts).toHaveLength(1);
        expect(conflicts[0].params).toMatchObject({ chosen: final });
        const winner = final === "FromA" ? "/project/a.krs" : "/project/b.krs";
        expect(conflicts[0].loc?.file).not.toBe(winner);
        expect(conflicts[0].related?.map((r) => r.loc.file)).toEqual([winner]);
      });

      // b.krs merges a.krs into its own block, but only `T` is named-imported
      // from b, so b's block never reaches the model. The warning must name the
      // value the model ended with, not the one b's merge settled on.
      for (const [name, body, read, params] of BLOCKS) {
        it(`${name}: a block merged only inside a named-import source does not decide the warning`, async () => {
          await fs.writeFile(
            "/project/index.krs",
            `import "a.krs"\nimport { T } from "b.krs"\n${body("Root")}\n`,
          );
          await fs.writeFile("/project/a.krs", body("A"));
          await fs.writeFile(
            "/project/b.krs",
            `import "a.krs"\n${body("B")}\nsystem T {\n  service TSvc\n}\n`,
          );

          const result = await resolver.resolve("/project/index.krs");
          expect(read(result)).toBe("Root");
          const conflicts = result.diagnostics.filter((d) => d.code === "system-property-conflict");
          expect(conflicts.map((d) => [d.params, d.loc?.file])).toEqual([
            [
              expect.objectContaining({ ...params, chosen: "Root", ignored: "A" }),
              "/project/a.krs",
            ],
          ]);
        });
      }

      it("keeps the closer origin when a closer file repeats the same value", async () => {
        // y.krs fills "L" from three levels down; x.krs repeats "L" one step
        // away; w.krs says "M" two steps away. "L" is declared closer than "M".
        await fs.writeFile(
          "/project/index.krs",
          `import "y.krs"\nimport "x.krs"\nimport "v.krs"\n`,
        );
        await fs.writeFile("/project/y.krs", `import "y2.krs"\n`);
        await fs.writeFile("/project/y2.krs", `import "z.krs"\n`);
        await fs.writeFile("/project/z.krs", `system S {\n  label "L"\n  service ZSvc\n}\n`);
        await fs.writeFile("/project/x.krs", `system S {\n  label "L"\n  service XSvc\n}\n`);
        await fs.writeFile("/project/v.krs", `import "w.krs"\n`);
        await fs.writeFile("/project/w.krs", `system S {\n  label "M"\n  service WSvc\n}\n`);

        const result = await resolver.resolve("/project/index.krs");
        expect(result.krsFile.systems.find((n) => n.id === "S")?.label).toBe("L");
      });

      it("counts the shortest path: a file imported directly and through another is one step away", async () => {
        await fs.writeFile(
          "/project/index.krs",
          `import "y.krs"\nimport "z.krs"\nimport "x.krs"\n`,
        );
        await fs.writeFile("/project/y.krs", `import "z.krs"\nsystem S {\n  service YSvc\n}\n`);
        await fs.writeFile("/project/z.krs", `system S {\n  label "FromZ"\n  service ZSvc\n}\n`);
        await fs.writeFile("/project/x.krs", `system S {\n  label "FromX"\n  service XSvc\n}\n`);

        const result = await resolver.resolve("/project/index.krs");
        // z and x are both one step away: a tie keeps the first merged (import order).
        expect(result.krsFile.systems.find((n) => n.id === "S")?.label).toBe("FromZ");
      });

      it("follows the open file: swapping the entry swaps the adopted value", async () => {
        await fs.writeFile(
          "/project/a.krs",
          `import "b.krs"\nsystem S {\n  label "FromA"\n  service ASvc\n}\n`,
        );
        await fs.writeFile(
          "/project/b.krs",
          `import "a.krs"\nsystem S {\n  label "FromB"\n  service BSvc\n}\n`,
        );

        const fromA = await resolver.resolve("/project/a.krs");
        const fromB = await new ImportResolver(fs).resolve("/project/b.krs");
        expect(fromA.krsFile.systems.find((n) => n.id === "S")?.label).toBe("FromA");
        expect(fromB.krsFile.systems.find((n) => n.id === "S")?.label).toBe("FromB");
      });
    });

    it("S4: same-id `deploy` and `organization` blocks merge across files", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import "reader.krs"
         import "editor.krs"
         system Blog { service Delivery { } service Drafting { } }`,
      );
      await fs.writeFile(
        "/project/reader.krs",
        `deploy Prod {
           oci readerContainer { runtime "Docker" realizes Delivery }
         }
         organization Co {
           team platform { owns Delivery }
         }`,
      );
      await fs.writeFile(
        "/project/editor.krs",
        `deploy Prod {
           oci editorContainer { runtime "Docker" realizes Drafting }
         }
         organization Co {
           team editorial { owns Drafting }
         }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const prod = result.krsFile.deploys.find((d) => d.id === "Prod");
      expect(prod).toBeDefined();
      expect(prod!.nodes.map((n) => n.id)).toEqual(
        expect.arrayContaining(["readerContainer", "editorContainer"]),
      );
      const org = result.krsFile.organizations.find((o) => o.id === "Co");
      expect(org).toBeDefined();
      expect(org!.teams.map((t) => t.id)).toEqual(
        expect.arrayContaining(["platform", "editorial"]),
      );
    });

    it("S4.5: same-id `database` declared in multiple files merges with an info diagnostic", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import "a.krs"
         import "b.krs"
         system X { }`,
      );
      await fs.writeFile(
        "/project/a.krs",
        `system X {
           database UserDB { table users }
         }`,
      );
      await fs.writeFile(
        "/project/b.krs",
        `system X {
           database UserDB { table sessions }
         }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const errors = result.diagnostics.filter((d) => d.severity === "error");
      expect(errors).toEqual([]);

      const infos = result.diagnostics.filter((d) => d.code === "infra-redeclared-across-files");
      expect(infos).toHaveLength(1);
      expect(infos[0].severity).toBe("info");
      expect(infos[0].params).toMatchObject({ blockId: "UserDB", blockKind: "database" });

      const sys = result.krsFile.systems.find((s) => s.id === "X")!;
      const userDb = sys.children.find((c) => c.id === "UserDB")!;
      const tableIds = userDb.children.map((c) => c.id).sort();
      expect(tableIds).toEqual(["sessions", "users"]);
    });

    it("S4.5: same `database` declaration reached via DAG re-arrival does not emit an info", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import "infra.krs"
         import "a.krs"
         system X { }`,
      );
      // Both a.krs and index.krs reach infra.krs — same instance via cache, must dedup silently.
      await fs.writeFile("/project/infra.krs", `system X { database UserDB { table users } }`);
      await fs.writeFile(
        "/project/a.krs",
        `import "infra.krs"
         system X {
           service Svc {
             domain D { usecase U { resource UserDB.users } }
           }
         }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const errors = result.diagnostics.filter((d) => d.severity === "error");
      expect(errors).toEqual([]);
      const infos = result.diagnostics.filter((d) => d.code === "infra-redeclared-across-files");
      expect(infos).toEqual([]);

      const sys = result.krsFile.systems.find((s) => s.id === "X")!;
      const userDb = sys.children.find((c) => c.id === "UserDB");
      expect(userDb).toBeDefined();
    });

    it("S4.5: same-id at file-root (top-level `database`) also merges + info", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import "a.krs"
         import "b.krs"
         system X { }`,
      );
      await fs.writeFile("/project/a.krs", `database UserDB { table users }`);
      await fs.writeFile("/project/b.krs", `database UserDB { table accounts }`);

      const result = await resolver.resolve("/project/index.krs");
      const infos = result.diagnostics.filter((d) => d.code === "infra-redeclared-across-files");
      expect(infos).toHaveLength(1);
      expect(infos[0].severity).toBe("info");

      expect(result.krsFile.databases).toHaveLength(1);
      const merged = result.krsFile.databases[0];
      expect(merged.id).toBe("UserDB");
      expect(merged.children.map((c) => c.id).sort()).toEqual(["accounts", "users"]);
    });

    it("S4.5 holds for named imports too: a chain rooted at an infra block reports the reopen (#2582 review)", async () => {
      // Named imports reach infra roots since #2576. Merging two declarations
      // of one block through that path has to say so, exactly as the
      // whole-file path does — otherwise the reopen is silent only when the
      // author happens to import by entry.
      await fs.writeFile(
        "/project/index.krs",
        `import { UserDB.users } from "a.krs"
         import { UserDB.orders } from "b.krs"
         system X { }`,
      );
      await fs.writeFile("/project/a.krs", `database UserDB { table users }`);
      await fs.writeFile("/project/b.krs", `database UserDB { table orders }`);

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);

      const infos = result.diagnostics.filter((d) => d.code === "infra-redeclared-across-files");
      expect(infos).toHaveLength(1);
      expect(infos[0].params).toMatchObject({ blockId: "UserDB", blockKind: "database" });

      // The union still happens; only the silence is fixed.
      const userDb = result.krsFile.databases.find((d) => d.id === "UserDB")!;
      expect(userDb.children.map((c) => c.id).sort()).toEqual(["orders", "users"]);
    });

    it("S4.5: a reopened infra block unions its own edges, not only its leaves (#2754)", async () => {
      // `mergeInfraBody` copied `children` and stopped, so an edge written in a
      // `database` body survived only when it happened to sit in the entry that
      // won. The leaves it connects were merged, so the block looked complete
      // while the relation between them was gone — the same "a reopened
      // database must not look like it lost something" line the leaf union
      // already holds.
      await fs.writeFile(
        "/project/index.krs",
        `import "a.krs"
         import "b.krs"
         system X { }`,
      );
      await fs.writeFile("/project/a.krs", `database UserDB { table users }`);
      await fs.writeFile(
        "/project/b.krs",
        `database UserDB {
           table sessions
           sessions -> users
         }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);

      const userDb = result.krsFile.databases.find((d) => d.id === "UserDB")!;
      expect(userDb.children.map((c) => c.id).sort()).toEqual(["sessions", "users"]);
      expect(userDb.edges.map((e) => `${e.from}->${e.to}`)).toEqual(["sessions->users"]);
    });

    it("S4.5: the same edge arriving from both entries is not duplicated (#2754)", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import "a.krs"
         import "b.krs"
         system X { }`,
      );
      const body = `database UserDB {
           table users
           table sessions
           sessions -> users
         }`;
      await fs.writeFile("/project/a.krs", body);
      await fs.writeFile("/project/b.krs", body);

      const result = await resolver.resolve("/project/index.krs");
      const userDb = result.krsFile.databases.find((d) => d.id === "UserDB")!;
      expect(userDb.edges.map((e) => `${e.from}->${e.to}`)).toEqual(["sessions->users"]);
    });

    it("S4.5: two edges over the same pair differing only in kind both survive (#2755 review)", async () => {
      // The spec's dedup identity is (from, to, kind, label). Leaving `kind`
      // out of it does not remove a duplicate, it erases the sync/async
      // distinction: whichever entry merged first would decide the arrow.
      await fs.writeFile(
        "/project/index.krs",
        `import "a.krs"
         import "b.krs"
         system X { }`,
      );
      await fs.writeFile(
        "/project/a.krs",
        `database UserDB {
           table users
           table sessions
           sessions -> users
         }`,
      );
      await fs.writeFile(
        "/project/b.krs",
        `database UserDB {
           table sessions
           sessions --> users
         }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const userDb = result.krsFile.databases.find((d) => d.id === "UserDB")!;
      expect(userDb.edges.map((e) => `${e.from}-${e.kind}->${e.to}`).sort()).toEqual([
        "sessions-async->users",
        "sessions-sync->users",
      ]);
    });

    it("a same-id leaf arriving through a named import is not dropped silently (#2582 review)", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { UserDB.users } from "a.krs"
         import { UserDB.users } from "b.krs"
         system X { }`,
      );
      await fs.writeFile("/project/a.krs", `database UserDB { table users { label "from a" } }`);
      await fs.writeFile("/project/b.krs", `database UserDB { table users { label "from b" } }`);

      const result = await resolver.resolve("/project/index.krs");
      const leafInfos = result.diagnostics.filter(
        (d) => d.code === "infra-leaf-redeclared-silently",
      );
      expect(leafInfos).toHaveLength(1);
      expect(leafInfos[0].params).toMatchObject({
        leafId: "users",
        leafKind: "table",
        infraId: "UserDB",
        infraKind: "database",
      });

      const userDb = result.krsFile.databases.find((d) => d.id === "UserDB")!;
      expect(userDb.children).toHaveLength(1);
      expect(userDb.children[0].label).toBe("from a");
    });

    it("two entries naming one declaration are one import, not a reopen (#2582 review)", async () => {
      // Same file, two entries: the block is declared once, so there is
      // nothing to report — the reopen check keys on the declaration, not on
      // how many entries reached it.
      await fs.writeFile(
        "/project/index.krs",
        `import { UserDB.users, UserDB.orders } from "a.krs"
         system X { }`,
      );
      await fs.writeFile("/project/a.krs", `database UserDB { table users\n table orders }`);

      const result = await resolver.resolve("/project/index.krs");
      expect(
        result.diagnostics.filter(
          (d) =>
            d.code === "infra-redeclared-across-files" ||
            d.code === "infra-leaf-redeclared-silently",
        ),
      ).toEqual([]);
      const userDb = result.krsFile.databases.find((d) => d.id === "UserDB")!;
      expect(userDb.children.map((c) => c.id).sort()).toEqual(["orders", "users"]);
    });

    it("S4.5: same-id leaf inside an infra body keeps the first and emits infra-leaf-redeclared-silently info", async () => {
      // Both files declare `database UserDB { table users }` with different bodies.
      // Per S4.5: the database itself merges (1 info), and the duplicated `table users`
      // is dropped silently with a leaf-level info pointing at the loss.
      await fs.writeFile(
        "/project/index.krs",
        `import "a.krs"
         import "b.krs"
         system X { }`,
      );
      await fs.writeFile(
        "/project/a.krs",
        `system X { database UserDB { table users { label "from a" } } }`,
      );
      await fs.writeFile(
        "/project/b.krs",
        `system X { database UserDB { table users { label "from b" } } }`,
      );

      const result = await resolver.resolve("/project/index.krs");
      const errors = result.diagnostics.filter((d) => d.severity === "error");
      expect(errors).toEqual([]);

      const leafInfos = result.diagnostics.filter(
        (d) => d.code === "infra-leaf-redeclared-silently",
      );
      expect(leafInfos).toHaveLength(1);
      expect(leafInfos[0].severity).toBe("info");
      expect(leafInfos[0].params).toMatchObject({
        leafId: "users",
        leafKind: "table",
        infraId: "UserDB",
        infraKind: "database",
      });

      // The leaf is deduped — first declaration wins.
      const sys = result.krsFile.systems.find((s) => s.id === "X")!;
      const userDb = sys.children.find((c) => c.id === "UserDB")!;
      const usersLeaves = userDb.children.filter((c) => c.id === "users");
      expect(usersLeaves).toHaveLength(1);
      expect(usersLeaves[0].label).toBe("from a");
    });

    it("S2 + S4: end-to-end on the examples/ja/multi-file-system fixture", async () => {
      // Drives the actual on-disk example so the spec & the impl are
      // exercised against the same fixture users will read.
      const exampleDir = resolve(__dirname, "../../../../examples/ja/multi-file-system");
      for (const name of ["index.krs", "reader.krs", "editor.krs", "moderation.krs", "infra.krs"]) {
        await fs.writeFile(`/proj/${name}`, readFileSync(resolve(exampleDir, name), "utf-8"));
      }
      const result = await resolver.resolve("/proj/index.krs");
      const errors = result.diagnostics.filter((d) => d.severity === "error");
      expect(errors).toEqual([]);

      const blog = result.krsFile.systems.find((s) => s.id === "Blog");
      expect(blog).toBeDefined();
      const childIds = blog!.children.map((c) => c.id);
      expect(childIds).toEqual(
        expect.arrayContaining([
          // reader.krs
          "Reader",
          "ReaderApp",
          "ArticleDelivery",
          // editor.krs
          "Editor",
          "EditorApp",
          "Authoring",
          // moderation.krs (the previously-dropped slice)
          "Moderator",
          "AdminApp",
          "Moderation",
          // infra.krs (external service)
          "Search",
        ]),
      );
      // Databases from infra.krs propagate as children of system Blog via
      // S3 system reopen — the canonical pattern declares them once inside
      // a reopened `system Blog { ... }` so the system-membership inference
      // attaches them cleanly. DAG re-arrival (S5) memoizes infra.krs so
      // reaching it through reader / editor / cms doesn't duplicate work.
      expect(childIds).toEqual(
        expect.arrayContaining(["ArticleDB", "DraftStore", "SearchIndex", "ModerationLog"]),
      );
      // deploy / organization (S4)
      const prod = result.krsFile.deploys.find((d) => d.id === "Production");
      expect(prod!.nodes.map((n) => n.id)).toEqual(
        expect.arrayContaining(["readerContainer", "authoringContainer", "moderationContainer"]),
      );
      const editorial = result.krsFile.organizations.find((o) => o.id === "Editorial");
      expect(editorial!.teams.map((t) => t.id)).toEqual(
        expect.arrayContaining(["platform", "editorial", "trustSafety"]),
      );
    });
  });

  // ─── #2032: reference-existence validated on the merged id-space ──────────
  //
  // `contains` / `owns` existence is only decidable after the cross-file
  // merge. The per-file parse verdict is dropped and re-derived on the merged
  // model, so a target declared in another file must NOT warn, while a target
  // that exists nowhere still must. Absence assertions pin the exact code +
  // severity so a broadened suppression can't hide a real miss (TPL-1608).
  describe("cross-file reference-existence diagnostics (#2032)", () => {
    const containsWarnings = (ds: { code: string; severity: string }[]) =>
      ds.filter((d) => d.code === "contains-target-not-found" && d.severity === "warning");
    const ownsWarnings = (ds: { code: string; severity: string }[]) =>
      ds.filter((d) => d.code === "owns-target-not-found" && d.severity === "warning");

    it("does not warn when a boundary contains a member declared in another file", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./billing.krs"
system Shop {
  service Orders {}
}
boundary cluster {
  label "Cluster"
  contains BillingDomain
}
`,
      );
      await fs.writeFile(
        "/p/billing.krs",
        `system Shop {
  service Billing {
    domain BillingDomain {}
  }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      expect(containsWarnings(result.diagnostics)).toHaveLength(0);
    });

    it("still warns when a boundary contains a genuinely nonexistent member", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./billing.krs"
system Shop {
  service Orders {}
}
boundary cluster {
  label "Cluster"
  contains NopeDomain
}
`,
      );
      await fs.writeFile(
        "/p/billing.krs",
        `system Shop {
  service Billing {
    domain BillingDomain {}
  }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      const warnings = containsWarnings(result.diagnostics);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatchObject({ params: { memberId: "NopeDomain" } });
    });

    // Scoped boundaries (#2036) share the `contains-target-not-found` code, so
    // the Pass-1 suppression hides their per-file verdict too. If `resolve()`
    // does not re-derive them, a bad member produces no diagnostic anywhere —
    // and the parser-level tests would not notice, since they call
    // `Parser.parse` directly rather than the path the CLI/app/LSP use.
    it("still warns when a scoped boundary contains a node that is not its child", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `system Shop {
  service Checkout {
    boundary core { contains Nope }
    domain Ledger {}
  }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      const warnings = containsWarnings(result.diagnostics);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatchObject({ params: { memberId: "Nope" } });
    });

    it("does not warn when a scoped member arrives via a system reopen in another file", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./billing.krs"
system Shop {
  boundary core { contains Billing }
}
`,
      );
      await fs.writeFile(
        "/p/billing.krs",
        `system Shop {
  service Billing {}
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      expect(containsWarnings(result.diagnostics)).toHaveLength(0);
    });

    it("does not warn when a team owns a service declared in another file", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./teams.krs"
system Shop {
  service Orders {}
}
`,
      );
      await fs.writeFile(
        "/p/teams.krs",
        `organization Acme {
  team Platform {
    owns Orders
  }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      expect(ownsWarnings(result.diagnostics)).toHaveLength(0);
    });

    it("still warns when a team owns a genuinely nonexistent target", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./teams.krs"
system Shop {
  service Orders {}
}
`,
      );
      await fs.writeFile(
        "/p/teams.krs",
        `organization Acme {
  team Platform {
    owns Ghost
  }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      const warnings = ownsWarnings(result.diagnostics);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatchObject({ params: { ownedId: "Ghost" } });
    });

    // #2082: the merged *tree* is the id-space, not the union of the per-file
    // `nodePathIndex`. A named import merges the node but not its index entry,
    // so consulting the index warned on a target the merged model resolves —
    // while the identical declaration reached through `import "…"` (the case
    // above) did not. Each shape below merges the target into the tree; the
    // control after them keeps the fix from degenerating into blanket silence.
    it("does not warn when a team owns a service brought in by a named import", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import { Payments } from "./billing.krs"
system Shop {
  service Orders {}
}
organization Acme {
  team Platform { owns Payments }
}
`,
      );
      await fs.writeFile(
        "/p/billing.krs",
        `system Shop {
  service Payments {}
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      // The target really is in the merged tree — otherwise the absence of a
      // warning would prove nothing.
      expect(result.krsFile.systems[0].children.map((c) => c.id)).toEqual(["Orders", "Payments"]);
      expect(ownsWarnings(result.diagnostics)).toHaveLength(0);
    });

    it("does not warn when a team owns a target of a path-form named import", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import { Billing.Payments } from "./billing.krs"
system Shop {
  service Orders {}
}
organization Acme {
  team Platform { owns Payments }
}
`,
      );
      await fs.writeFile(
        "/p/billing.krs",
        `system Billing {
  service Payments {}
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      const billing = result.krsFile.systems.find((s) => s.id === "Billing");
      expect(billing!.children.map((c) => c.id)).toEqual(["Payments"]);
      expect(ownsWarnings(result.diagnostics)).toHaveLength(0);
    });

    it("does not warn when a team owns a top-level service brought in by a named import", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import { Payments } from "./billing.krs"
system Shop {
  service Orders {}
}
organization Acme {
  team Platform { owns Payments }
}
`,
      );
      await fs.writeFile("/p/billing.krs", `service Payments {}\n`);

      const result = await resolver.resolve("/p/index.krs");
      expect(result.krsFile.services.map((s) => s.id)).toEqual(["Payments"]);
      expect(ownsWarnings(result.diagnostics)).toHaveLength(0);
    });

    it("still warns for a nonexistent target in a project that uses named imports", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import { Payments } from "./billing.krs"
system Shop {
  service Orders {}
}
organization Acme {
  team Platform { owns Ghost }
}
`,
      );
      await fs.writeFile(
        "/p/billing.krs",
        `system Shop {
  service Payments {}
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      const warnings = ownsWarnings(result.diagnostics);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatchObject({ params: { ownedId: "Ghost" } });
    });
  });
  // ─── #2173: facet declarations and membership across files ────────────────
  //
  // Both sides of the construct merge: the declarations share one flat
  // namespace, and `facetIndex` is rebuilt from the merged tree so it never
  // depends on a per-path merge remembering to carry it. The 1:N shape must
  // survive that merge — the `boundaryIndex` first-wins next door is exactly
  // the shape not to copy (TPL-2161).
  describe("facet across files (#2173)", () => {
    const notDeclared = (ds: { code: string; severity: string }[]) =>
      ds.filter((d) => d.code === "facet-not-declared");
    const duplicateFacet = (ds: { code: string; severity: string }[]) =>
      ds.filter((d) => d.code === "duplicate-facet-id" && d.severity === "error");

    it("merges declarations from an imported file", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./facets.krs"
system Shop {
  service Orders {
    facets pii
  }
}
`,
      );
      await fs.writeFile("/p/facets.krs", `facet pii {\n  label "Personal data"\n}\n`);

      const result = await resolver.resolve("/p/index.krs");
      expect(result.krsFile.facets.map((f) => f.id)).toEqual(["pii"]);
      expect(result.krsFile.facetIndex.get("Orders")).toEqual(new Set(["pii"]));
    });

    it("keeps membership from every file when a system is reopened across files", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./more.krs"
facet pii {}
facet pci {}
system Shop {
  service Orders {
    facets pii
  }
}
`,
      );
      await fs.writeFile(
        "/p/more.krs",
        `system Shop {
  database OrderDB {
    facets pii, pci
  }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      expect(result.krsFile.facetIndex.get("Orders")).toEqual(new Set(["pii"]));
      expect(result.krsFile.facetIndex.get("OrderDB")).toEqual(new Set(["pii", "pci"]));
    });

    // The upper bound of the guarantee above, stated so the previous test's
    // scope is not read as wider than it is: re-declaring the *same* node id
    // inside a reopened system is already an error, and the duplicate is
    // rejected with its facets, so there is no union to perform there.
    it("does not union across a re-declared node id — that is duplicate-node-in-system", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./other.krs"
facet pii {}
facet pci {}
system Shop {
  service Orders {
    facets pii
    domain A {}
  }
}
`,
      );
      await fs.writeFile(
        "/p/other.krs",
        `system Shop {
  service Orders {
    facets pci
    domain B {}
  }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      expect(result.diagnostics.map((d) => d.code)).toContain("duplicate-node-in-system");
      expect(result.krsFile.facetIndex.get("Orders")).toEqual(new Set(["pii"]));
    });

    // A path import reopens too (#3967): the second chain reaches the stub the
    // first one made, and S4.5's facet union holds there as well, for a root
    // block and for an infra block a chain passes through.
    it.each([
      ["a top-level block", (b: string) => b, "DB"],
      ["a block inside a system", (b: string) => `system S {\n${b}}\n`, "S.DB"],
    ])("keeps both files' facets when path imports reopen %s", async (_n, wrap, path) => {
      await fs.writeFile(
        "/p/index.krs",
        `import { ${path}.A } from "./a.krs"\nimport { ${path}.B } from "./b.krs"\nfacet pii {}\nfacet pci {}\n`,
      );
      await fs.writeFile("/p/a.krs", wrap(`database DB {\n  facets pii\n  table A\n}\n`));
      await fs.writeFile("/p/b.krs", wrap(`database DB {\n  facets pci\n  table B\n}\n`));

      const result = await resolver.resolve("/p/index.krs");
      expect(result.krsFile.facetIndex.get("DB")).toEqual(new Set(["pii", "pci"]));
      const reopened = result.diagnostics.filter((d) => d.code === "infra-redeclared-across-files");
      expect(reopened).toHaveLength(1);
    });

    // A named import of a system lands a copy whose children are the imported
    // file's own, so reopening an infra child in that copy wrote into the
    // declaration every other import of the file reads (#30 of #3848's review,
    // the infra part of #3847).
    it("leaves another importer's view of a named-imported system's infra block alone", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import { Unrelated } from "./a.krs"\nimport { S } from "./shared.krs"\nfacet pii {}\nfacet pci {}\n`,
      );
      await fs.writeFile(
        "/p/a.krs",
        `import { S } from "./shared.krs"\nimport "./extra.krs"\nsystem Unrelated {\n  service U {}\n}\n`,
      );
      await fs.writeFile(
        "/p/shared.krs",
        `system S {\n  database DB {\n    facets pii\n    table T\n  }\n}\n`,
      );
      await fs.writeFile(
        "/p/extra.krs",
        `system S {\n  database DB {\n    facets pci\n    table U\n  }\n}\n`,
      );

      const result = await resolver.resolve("/p/index.krs");
      const db = result.krsFile.systems
        .find((s) => s.id === "S")
        ?.children.find((c) => c.id === "DB");
      expect(result.krsFile.facetIndex.get("DB")).toEqual(new Set(["pii"]));
      expect(db?.children.map((c) => c.id)).toEqual(["T"]);
    });

    // A block one file's merge made (here x.krs's stub of DB) is x.krs's cached
    // resolution: another file's merge that reopens it writes into a copy of
    // its own, so an importer of x.krs sees only what x.krs imported.
    it("leaves a stub another file's merge made alone when this file reopens it", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import { Unrelated } from "./y.krs"\nimport { DB.A } from "./x.krs"\n`,
      );
      await fs.writeFile(
        "/p/x.krs",
        `import { DB.A } from "./a.krs"\nimport { DB.B } from "./b.krs"\n`,
      );
      await fs.writeFile(
        "/p/y.krs",
        `import "./x.krs"\nimport { DB.C } from "./c.krs"\nsystem Unrelated {\n  service U {}\n}\n`,
      );
      for (const [file, facet, table] of [
        ["a", "pa", "A"],
        ["b", "pb", "B"],
        ["c", "pc", "C"],
      ]) {
        await fs.writeFile(
          `/p/${file}.krs`,
          `database DB {\n  facets ${facet}\n  table ${table}\n}\n`,
        );
      }

      const result = await resolver.resolve("/p/index.krs");
      expect(result.krsFile.facetIndex.get("DB")).toEqual(new Set(["pa", "pb"]));
    });

    // Which declarations a reopened block already holds is recorded on the
    // block this merge writes into, not on a declaration other files share:
    // n.krs reopens a.krs's DB with b.krs's just as m.krs did before it.
    it("unions a path-imported declaration's facets in every file that reopens with it", async () => {
      await fs.writeFile("/p/index.krs", `import { X } from "./m.krs"\nimport "./n.krs"\n`);
      await fs.writeFile(
        "/p/m.krs",
        `import "./a.krs"\nimport { DB.B } from "./b.krs"\nsystem X {\n  service Y {}\n}\n`,
      );
      await fs.writeFile("/p/n.krs", `import "./a.krs"\nimport { DB.B } from "./b.krs"\n`);
      await fs.writeFile("/p/a.krs", `database DB {\n  facets pa\n  table A\n}\n`);
      await fs.writeFile("/p/b.krs", `database DB {\n  facets pb\n  table B\n}\n`);

      const result = await resolver.resolve("/p/index.krs");
      expect(result.krsFile.facetIndex.get("DB")).toEqual(new Set(["pa", "pb"]));
    });

    // A chain naming a declaration the block already stands for still adds a
    // leaf under it, so it writes into a block of this file's own as well: here
    // y.krs adds B, and x.krs's cached stub of DB must not gain it.
    it("adds a path-imported leaf to a block of this file's own, not to another file's stub", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./x.krs"\nimport "./extra.krs"\nimport "./y.krs"\n`,
      );
      await fs.writeFile("/p/source.krs", `database DB {\n  table A\n  table B\n}\n`);
      await fs.writeFile("/p/x.krs", `import { DB.A } from "./source.krs"\n`);
      await fs.writeFile("/p/extra.krs", `database DB {\n  table C\n}\n`);
      await fs.writeFile("/p/y.krs", `import "./x.krs"\nimport { DB.B } from "./source.krs"\n`);

      const result = await resolver.resolve("/p/index.krs");
      expect(result.krsFile.databases).toHaveLength(1);
      expect(result.krsFile.databases[0].children.map((c) => c.id).sort()).toEqual(["A", "B", "C"]);
    });

    // The copy a reopen writes into stands for the declaration it replaced, so
    // that declaration arriving again by another path is still the same block.
    it("treats a reopened block's declaration arriving again as the same block", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./infra1.krs"\nimport "./x.krs"\nimport "./y.krs"\n`,
      );
      await fs.writeFile("/p/infra1.krs", `database DB {\n  table A\n}\n`);
      await fs.writeFile("/p/infra2.krs", `database DB {\n  table B\n}\n`);
      await fs.writeFile("/p/x.krs", `import "./infra2.krs"\n`);
      await fs.writeFile("/p/y.krs", `import "./infra1.krs"\n`);

      const result = await resolver.resolve("/p/index.krs");
      const reopened = result.diagnostics.filter((d) => d.code === "infra-redeclared-across-files");
      expect(reopened).toHaveLength(1);
      expect(result.krsFile.databases).toHaveLength(1);
      expect(result.krsFile.databases[0].children.map((c) => c.id)).toEqual(["A", "B"]);
    });

    it("reports a duplicate declaration split across two files", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./other.krs"
facet pii {
  label "Here"
}
system Shop {}
`,
      );
      await fs.writeFile("/p/other.krs", `facet pii {\n  label "There"\n}\n`);

      const result = await resolver.resolve("/p/index.krs");
      const dupes = duplicateFacet(result.diagnostics);
      expect(dupes).toHaveLength(1);
      expect(dupes[0]).toMatchObject({ params: { facetId: "pii" } });
    });

    it("reports a duplicate inside one file exactly once, not twice", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `facet pii {
  label "First"
}
facet pii {
  label "Second"
}
system Shop {}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      // Suppressed per file and re-derived on the merged model — a naive
      // implementation would emit it in both passes.
      expect(duplicateFacet(result.diagnostics)).toHaveLength(1);
    });

    it("does not report distinct declarations from different files", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./other.krs"
facet pii {}
system Shop {}
`,
      );
      await fs.writeFile("/p/other.krs", `facet pci {}\n`);

      const result = await resolver.resolve("/p/index.krs");
      expect(duplicateFacet(result.diagnostics)).toHaveLength(0);
      expect(result.krsFile.facets.map((f) => f.id).sort()).toEqual(["pci", "pii"]);
    });

    // The reference check runs in `analyze()`, over the resolved model — this
    // pins that the merged model it receives can actually resolve the pair.
    it("leaves no undeclared reference when the declaration is imported", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./facets.krs"
system Shop {
  service Orders {
    facets pii
  }
}
`,
      );
      await fs.writeFile("/p/facets.krs", `facet pii {}\n`);

      const result = await resolver.resolve("/p/index.krs");
      const declared = new Set(result.krsFile.facets.map((f) => f.id));
      const referenced = [...result.krsFile.facetIndex.values()].flatMap((s) => [...s]);
      expect(referenced.filter((id) => !declared.has(id))).toEqual([]);
      expect(notDeclared(result.diagnostics)).toHaveLength(0);
    });

    // Slice B (#2544). An edge's membership is not in `facetIndex` (that map is
    // keyed by node id and an edge has none), so the merged-space requirement
    // has to be re-asserted for the edge path specifically: a declaration in an
    // imported file must satisfy an edge's reference (TPL-2032). Asserted by
    // running `analyze()` over the resolved model — `resolve()` itself only
    // reports parse and import diagnostics, never warnings.
    const edgeFacetWarnings = (file: Parameters<typeof analyze>[0]) =>
      analyze(file, []).filter((w) => w.kind === "facet-not-declared");

    const withEdgeFacet = async (facetId: string) => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./facets.krs"
system Shop {
  service Orders {}
  service Ledger {}
  Orders --> Ledger { facets ${facetId} }
}
`,
      );
      await fs.writeFile("/p/facets.krs", `facet pii {}\n`);
      return resolver.resolve("/p/index.krs");
    };

    it("resolves an edge's facets against a declaration in an imported file", async () => {
      const result = await withEdgeFacet("pii");
      expect(edgeFacetWarnings(result.krsFile)).toHaveLength(0);
    });

    it("reports an edge's facets when no file in the merge declares them", async () => {
      const result = await withEdgeFacet("pcl");
      const warnings = edgeFacetWarnings(result.krsFile);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatchObject({
        params: { subject: "Orders-->Ledger", facetId: "pcl" },
      });
    });
  });
  // #2075. `edge-endpoint-not-at-scope` compares an edge's endpoints against
  // the peers of the *instance* that declares it. That is only safe if the
  // cross-file system reopen really does merge into one node before `analyze()`
  // runs — asserted here against the real resolver rather than a concatenated
  // single-file approximation, which does NOT merge (see the same-file case in
  // `resolver/warnings.test.ts`).
  describe("edge-endpoint-not-at-scope across a system reopen (#2075)", () => {
    const notAtScope = (file: Parameters<typeof analyze>[0]) =>
      analyze(file, []).filter((w) => w.kind === "edge-endpoint-not-at-scope");

    it("does not warn when the edge's target arrives via a reopen in another file", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./moderation.krs"
system Blog {
  service Authoring { domain Drafting { usecase Write {} } }
  Authoring -> Moderation
}
`,
      );
      await fs.writeFile(
        "/p/moderation.krs",
        `system Blog {
  service Moderation { domain Review { usecase Approve {} } }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      // Precondition: the reopen collapsed to a single system node.
      expect(result.krsFile.systems).toHaveLength(1);
      expect(result.krsFile.systems[0].children.map((c) => c.id).sort()).toEqual([
        "Authoring",
        "Moderation",
      ]);
      expect(notAtScope(result.krsFile)).toHaveLength(0);
    });

    it("still warns when the target is nested below system scope in the other file", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./moderation.krs"
system Blog {
  service Authoring { domain Drafting { usecase Write {} } }
  Drafting -> Review
}
`,
      );
      await fs.writeFile(
        "/p/moderation.krs",
        `system Blog {
  service Moderation { domain Review { usecase Approve {} } }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      const warnings = notAtScope(result.krsFile);
      expect(warnings.map((w) => w.params)).toMatchObject([
        { endpointId: "Drafting", ownerId: "Authoring" },
        { endpointId: "Review", ownerId: "Moderation" },
      ]);
    });
  });
  // A node listed in `boundary p` in one file and `boundary q` in another
  // belongs to both — but neither file can see that on its own, so the per-file
  // build reported nothing and the fact went unobserved through the path the
  // CLI, app and LSP actually use (#2221). The failure here is silence, not a
  // false positive, so every case below asserts a *count* rather than an
  // absence (TPL-2221).
  describe("cross-file multi-membership is reported on the merged model (#2221)", () => {
    const multiMembership = (ds: { code: string; severity: string; params?: unknown }[]) =>
      ds.filter((d) => d.code === "duplicate-boundary-assignment" && d.severity === "info");

    const BODY = `system Shop {\n  service Billing {}\n}\n`;
    const PAYMENTS = `boundary payments {\n  contains Billing\n}\n`;
    const FINANCE = `boundary finance {\n  contains Billing\n}\n`;

    it("reports once when the two boundaries are declared in different files", async () => {
      await fs.writeFile("/p/index.krs", `import "./finance.krs"\n${BODY}${PAYMENTS}`);
      await fs.writeFile("/p/finance.krs", FINANCE);

      const result = await resolver.resolve("/p/index.krs");
      expect(result.krsFile.boundaryMembership.get("Shop.Billing")).toEqual([
        "payments",
        "finance",
      ]);
      const found = multiMembership(result.diagnostics);
      expect(found).toHaveLength(1);
      expect(found[0].params).toEqual({ nodeId: "Billing", existingBoundary: "payments" });
    });

    it("reports once — not twice — when both are declared in one file", async () => {
      // The per-file verdict is suppressed and re-derived, so the count must not
      // double up on the path where the parser already had the answer.
      await fs.writeFile("/p/index.krs", `${BODY}${PAYMENTS}${FINANCE}`);

      const result = await resolver.resolve("/p/index.krs");
      expect(multiMembership(result.diagnostics)).toHaveLength(1);
    });

    it("gives the same answer however the model is split across files", async () => {
      // The property the fix is really about: the diagnostic depends on what was
      // modelled, not on how the files were arranged.
      await fs.writeFile("/p/one.krs", `${BODY}${PAYMENTS}${FINANCE}`);
      await fs.writeFile("/p/split.krs", `import "./more.krs"\n${BODY}${PAYMENTS}`);
      await fs.writeFile("/p/more.krs", FINANCE);

      const together = await new ImportResolver(fs).resolve("/p/one.krs");
      const apart = await new ImportResolver(fs).resolve("/p/split.krs");
      expect(multiMembership(apart.diagnostics).length).toBe(
        multiMembership(together.diagnostics).length,
      );
      expect(apart.krsFile.boundaryMembership.get("Billing")).toEqual(
        together.krsFile.boundaryMembership.get("Billing"),
      );
    });

    it("has no cross-file path on a service, because a service reopen is an error", async () => {
      // Scoped membership resolves against the declaring node's direct children,
      // and a same-id non-infra child arriving from another file is
      // `duplicate-node-in-system` by design (ADR-1381) — so a scoped boundary
      // on a service cannot legitimately be split across files. Pinned here so
      // the absence of a scoped cross-file case reads as a decision, not a gap.
      //
      // The system node itself does merge, and a scoped boundary declared there
      // is currently dropped — tracked separately in #2246, not fenced here.
      await fs.writeFile(
        "/p/index.krs",
        `import "./more.krs"
system Shop {
  service Checkout {
    boundary core {
      contains Ledger
    }
    domain Ledger {}
  }
}
`,
      );
      await fs.writeFile(
        "/p/more.krs",
        `system Shop {
  service Checkout {
    boundary audit {
      contains Ledger
    }
  }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      expect(result.diagnostics.filter((d) => d.code === "duplicate-node-in-system")).toHaveLength(
        1,
      );
    });

    it("still reports it on the single-file compile path", async () => {
      // The suppression lives in the resolver, so `compile()` — which parses
      // directly — must keep the parser's verdict.
      const result = compile(`${BODY}${PAYMENTS}${FINANCE}`, { diagramType: "system" });
      expect(multiMembership(result.diagnostics)).toHaveLength(1);
    });

    it("keeps duplicate-boundary-id a per-file verdict", async () => {
      // Only the multi-membership fact moved to the merged model; a scope
      // declaring one id twice is visible without the merge, and re-emitting it
      // from the rebuild would double-report.
      await fs.writeFile(
        "/p/index.krs",
        `system Shop {
  service Checkout {
    boundary core {
      contains Ledger
    }
    boundary core {
      contains Cart
    }
    domain Ledger {}
    domain Cart {}
  }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      expect(result.diagnostics.filter((d) => d.code === "duplicate-boundary-id")).toHaveLength(1);
    });
  });

  // #2596: `nodePathIndex` was the last derived index still merged by a
  // first-wins union, so #2550's order-independence stopped at the file
  // boundary. Moving a block to another file flipped both the verdict and the
  // deep-permalink target, and the failure was the silent kind (TPL-2221):
  // cross-file collisions reported nothing at all. The index and its warning
  // are now one derivation over the merged tree.
  describe("node id multiplicity is decided on the merged model (#2596)", () => {
    const multiLocation = (
      ds: {
        code: string;
        severity: string;
        params?: unknown;
        loc?: { start: { line: number } };
      }[],
    ) => ds.filter((d) => d.code === "node-id-multiple-locations" && d.severity === "warning");

    const LEGACY = `system Legacy {\n  service Search @deprecated {}\n}\n`;
    const NEXT = `system Next {\n  service Search @migration_target {}\n}\n`;

    it("resolves a cross-file migration pair to the @migration_target node", async () => {
      // The dangerous direction: the entry file merged first, so the
      // @deprecated node being migrated AWAY from kept the index entry, and
      // bare-id navigation landed on it (TPL-1583's rule, cross-file).
      await fs.writeFile("/p/index.krs", `import "./next.krs"\n${LEGACY}`);
      await fs.writeFile("/p/next.krs", NEXT);

      const result = await resolver.resolve("/p/index.krs");
      expect(result.krsFile.nodePathIndex.get("Search")).toEqual(["Next", "Search"]);
      const found = multiLocation(result.diagnostics);
      expect(found).toHaveLength(1);
      expect(found[0].params).toEqual({ nodeId: "Search" });
      // Anchored on the LOSER, which here lives in the entry file (line 3 of
      // `import` + LEGACY). `loc` is the only handle a consumer has for finding
      // the declaration that lost the index entry, so pin it rather than the
      // count alone. Note a Diagnostic carries no file: when the loser sits in
      // an imported file, these offsets are read against the entry document
      // (tracked separately, see the PR discussion).
      expect(found[0].loc?.start.line).toBe(3);
    });

    it("reports a plain cross-file duplicate that used to be silent", async () => {
      await fs.writeFile("/p/index.krs", `import "./b.krs"\nsystem A {\n  service Search {}\n}\n`);
      await fs.writeFile("/p/b.krs", `system B {\n  service Search {}\n}\n`);

      const result = await resolver.resolve("/p/index.krs");
      expect(multiLocation(result.diagnostics)).toHaveLength(1);
      expect(result.krsFile.nodePathIndex.get("Search")).toEqual(["A", "Search"]);
    });

    it("gives the same answer however the model is split across files", async () => {
      // The migration pair, where priority — not position — decides: that answer
      // holds whatever the file layout is. The equal-priority tie below is the
      // part that does follow the layout.
      await fs.writeFile("/p/one.krs", `${LEGACY}${NEXT}`);
      await fs.writeFile("/p/split.krs", `import "./more.krs"\n${LEGACY}`);
      await fs.writeFile("/p/more.krs", NEXT);

      const together = await new ImportResolver(fs).resolve("/p/one.krs");
      const apart = await new ImportResolver(fs).resolve("/p/split.krs");
      // Pinned to the value, not just to each other: an index that answered
      // `undefined` on both paths would satisfy equality alone.
      expect(together.krsFile.nodePathIndex.get("Search")).toEqual(["Next", "Search"]);
      expect(apart.krsFile.nodePathIndex.get("Search")).toEqual(
        together.krsFile.nodePathIndex.get("Search"),
      );
      expect(multiLocation(together.diagnostics)).toHaveLength(1);
      expect(multiLocation(apart.diagnostics).length).toBe(
        multiLocation(together.diagnostics).length,
      );
    });

    it("reports once — not twice — when both declarations are in one file", async () => {
      // The per-file verdict is suppressed and re-derived, so the count must not
      // double up on the path where the parser already had the answer.
      await fs.writeFile("/p/index.krs", `${LEGACY}${NEXT}`);

      const result = await resolver.resolve("/p/index.krs");
      expect(multiLocation(result.diagnostics)).toHaveLength(1);
    });

    it("still reports it on the single-file compile path", async () => {
      // The suppression lives in the resolver, so `compile()` — which the LSP
      // shares by parsing directly — must keep the parser's verdict.
      const result = compile(`${LEGACY}${NEXT}`, { diagramType: "system" });
      expect(multiLocation(result.diagnostics)).toHaveLength(1);
    });

    it("breaks an equal-priority tie by the merged traversal order", async () => {
      // What the merged model does NOT make layout-independent, pinned so the
      // spec's claim stays honest. Priority decides first (the case above), and
      // only when it ties does traversal order settle it — which across files is
      // the entry file's own declarations before the imported ones. So the same
      // two unannotated declarations swap winners when they swap files, while
      // the warning is emitted either way. Narrowing this would need a
      // layout-free tie-break rule, which ADR-2550 deliberately did not adopt
      // (it rejected loc-order for the in-file case).
      const A = `system A {\n  service Search {}\n}\n`;
      const B = `system B {\n  service Search {}\n}\n`;
      await fs.writeFile("/p/a-entry.krs", `import "./b.krs"\n${A}`);
      await fs.writeFile("/p/b.krs", B);
      await fs.writeFile("/p/b-entry.krs", `import "./a.krs"\n${B}`);
      await fs.writeFile("/p/a.krs", A);

      const fromA = await new ImportResolver(fs).resolve("/p/a-entry.krs");
      const fromB = await new ImportResolver(fs).resolve("/p/b-entry.krs");
      expect(fromA.krsFile.nodePathIndex.get("Search")).toEqual(["A", "Search"]);
      expect(fromB.krsFile.nodePathIndex.get("Search")).toEqual(["B", "Search"]);
      expect(multiLocation(fromA.diagnostics)).toHaveLength(1);
      expect(multiLocation(fromB.diagnostics)).toHaveLength(1);
    });

    it("reports the wildcard stub collision, and leaves the named form silent", async () => {
      // The one layout where the rebuild adds a warning to an existing model.
      // A whole-file import does not put a top-level definition into a stub —
      // only `landDefinition` does — so the merged tree really holds two logical `Payment` nodes: the
      // childless stub drawn inside `EC`, and the parked definition carrying
      // `domain Billing`. Bare-id navigation lands on the stub, which is the
      // question the warning answers, and ADR-2550 already decided a parked
      // service colliding with a walked one is logical multiplicity — this only
      // extends that across files. The same import already draws
      // `service-outside-system`, so the layout was never silent to begin with.
      const DEFINITION = `service Payment {\n  domain Billing {}\n}\n`;
      const STUB = `system EC {\n  service Payment\n}\n`;
      await fs.writeFile("/p/wildcard.krs", `import "./payment.krs"\n${STUB}`);
      await fs.writeFile("/p/named.krs", `import { Payment } from "./payment.krs"\n${STUB}`);
      await fs.writeFile("/p/payment.krs", DEFINITION);

      const wildcard = await new ImportResolver(fs).resolve("/p/wildcard.krs");
      expect(multiLocation(wildcard.diagnostics)).toHaveLength(1);
      expect(wildcard.krsFile.nodePathIndex.get("Payment")).toEqual(["EC", "Payment"]);
      // Both nodes are really there — otherwise the warning would be a phantom.
      expect(wildcard.krsFile.systems[0].children.map((c) => c.id)).toEqual(["Payment"]);
      expect(wildcard.krsFile.services.map((s) => s.id)).toEqual(["Payment"]);

      // The named form merges the definition INTO the stub, so there is one
      // node and nothing to report. Unchanged by this PR.
      const named = await new ImportResolver(fs).resolve("/p/named.krs");
      expect(multiLocation(named.diagnostics)).toHaveLength(0);
      expect(named.krsFile.nodePathIndex.get("Payment")).toEqual(["EC", "Payment"]);
      expect(named.krsFile.services).toHaveLength(0);
    });

    it("counts one declaration once, however many merge paths reach it", async () => {
      // Importing one file both wholesale and by name brings the same
      // ServiceNode twice, and the merged tree holds it once (#4030).
      await fs.writeFile("/p/b.krs", `service Payment {\n  domain Billing {}\n}\n`);
      await fs.writeFile(
        "/p/wildcard-first.krs",
        `import "./b.krs"\nimport { Payment } from "./b.krs"\n`,
      );
      await fs.writeFile(
        "/p/named-first.krs",
        `import { Payment } from "./b.krs"\nimport "./b.krs"\n`,
      );

      for (const entry of ["/p/wildcard-first.krs", "/p/named-first.krs"]) {
        const result = await new ImportResolver(fs).resolve(entry);
        expect(multiLocation(result.diagnostics)).toHaveLength(0);
        expect(result.krsFile.services.map((s) => s.id)).toEqual(["Payment"]);
        expect(result.krsFile.nodePathIndex.get("Payment")).toEqual(["Payment"]);
      }
    });

    it("stays silent when one service is mounted into two systems by edge reference", async () => {
      // `landDefinition` puts the same node into every system whose edges
      // name it — a supported way to share a service. The node is then at two
      // paths in the merged tree, but there is still one declaration and no
      // rename that would resolve anything, so a warning would have no remedy.
      await fs.writeFile(
        "/p/index.krs",
        `import { Payment } from "./b.krs"
system A {
  service Cart {}
  Cart -> Payment
}
system B {
  service Order {}
  Order -> Payment
}
`,
      );
      await fs.writeFile("/p/b.krs", `service Payment {}\n`);

      const result = await new ImportResolver(fs).resolve("/p/index.krs");
      // Both systems really do carry it — the same object, which is the point.
      expect(result.krsFile.systems[0].children[1]).toBe(result.krsFile.systems[1].children[1]);
      expect(multiLocation(result.diagnostics)).toHaveLength(0);
      expect(result.krsFile.nodePathIndex.get("Payment")).toEqual(["A", "Payment"]);
    });

    it("does not report a collision confined to the un-imported part of a file", async () => {
      // The boundary of "decided on the merged model": a named import carries
      // only what it names, so `Legacy.Search` / `Next.Search` never enter the
      // project's model and nothing about them is reported there. Deliberate,
      // not a gap — they are not drawn, not navigable, and the editor still
      // reports them per file, since the LSP parses each document on its own.
      await fs.writeFile(
        "/p/index.krs",
        `import { Web } from "./b.krs"\nsystem Host {\n  service Web\n}\n`,
      );
      await fs.writeFile(
        "/p/b.krs",
        `system Legacy {\n  service Search {}\n}\nsystem Next {\n  service Search {}\n}\nsystem Web {\n  service Foo {}\n}\n`,
      );

      const result = await new ImportResolver(fs).resolve("/p/index.krs");
      expect(multiLocation(result.diagnostics)).toHaveLength(0);
      expect(result.krsFile.nodePathIndex.get("Search")).toBeUndefined();
      // The per-file verdict the editor shows is unchanged.
      expect(
        multiLocation(
          compile(
            `system Legacy {\n  service Search {}\n}\nsystem Next {\n  service Search {}\n}\n`,
            { diagramType: "system" },
          ).diagnostics,
        ),
      ).toHaveLength(1);
    });

    it("indexes a node that only a named import brought into the tree", async () => {
      // `mergeNamedImport` never carried an index entry, so a node it merged was
      // in the model and absent from the index: a bare-id permalink to `Ledger`
      // resolved to nothing even though the node is drawn. The rebuild walks the
      // merged tree, so reachability follows from being in it.
      await fs.writeFile(
        "/p/index.krs",
        `import { Payments } from "./billing.krs"
system Shop {
  service Payments
  service Orders {}
}
`,
      );
      await fs.writeFile("/p/billing.krs", `service Payments {\n  domain Ledger {}\n}\n`);

      const result = await resolver.resolve("/p/index.krs");
      // The node really is in the merged tree — otherwise the index entry below
      // would prove nothing.
      const payments = result.krsFile.systems[0].children.find((c) => c.id === "Payments");
      expect(payments!.children.map((c) => c.id)).toEqual(["Ledger"]);
      expect(result.krsFile.nodePathIndex.get("Ledger")).toEqual(["Shop", "Payments", "Ledger"]);
      expect(multiLocation(result.diagnostics)).toHaveLength(0);
    });
  });
  // A reopened `system` (or infra block) is merged into one node, and only the
  // merged node is drawn — so a scoped `boundary` declared on the incoming copy
  // used to be dropped on the floor: parsed, labelled, framing nothing (#2246,
  // TPL-1503). Carrying it across also makes a cross-file id collision possible
  // for the first time, which is why `duplicate-boundary-id` becomes a
  // merged-model verdict here (TPL-2221).
  describe("scoped boundaries survive a cross-file reopen (#2246)", () => {
    const duplicateId = (ds: { code: string; severity: string; params?: unknown }[]) =>
      ds.filter((d) => d.code === "duplicate-boundary-id" && d.severity === "error");

    it("carries a boundary declared in a reopened system", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `import "./more.krs"
system Shop {
  boundary edge {
    contains Web
  }
  service Web {}
}
`,
      );
      await fs.writeFile(
        "/p/more.krs",
        `system Shop {
  boundary core {
    contains Api
  }
  service Api {}
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      const scope = result.krsFile.scopedBoundaryMembership.get(boundaryScopeKey(["Shop"]));
      expect(scope?.get("Web")).toEqual(["edge"]);
      expect(scope?.get("Api")).toEqual(["core"]);
      expect(duplicateId(result.diagnostics)).toHaveLength(0);
    });

    it("carries a boundary declared in a reopened infra block", async () => {
      // database / queue / storage reopen through mergeInfraBody, a different
      // path from the system merge — both had the same gap.
      await fs.writeFile(
        "/p/index.krs",
        `import "./more.krs"
system Shop {
  database ShopDB {
    boundary hot {
      contains orders
    }
    table orders
  }
}
`,
      );
      await fs.writeFile(
        "/p/more.krs",
        `system Shop {
  database ShopDB {
    boundary cold {
      contains archive
    }
    table archive
  }
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      const scope = result.krsFile.scopedBoundaryMembership.get(
        boundaryScopeKey(["Shop", "ShopDB"]),
      );
      expect(scope?.get("orders")).toEqual(["hot"]);
      expect(scope?.get("archive")).toEqual(["cold"]);
    });

    it("reports a cross-file id collision in one scope, once", async () => {
      // Neither file declares `core` twice, so neither can see the collision —
      // the merged scope is the only place it exists.
      await fs.writeFile(
        "/p/index.krs",
        `import "./more.krs"
system Shop {
  boundary core {
    contains Web
  }
  service Web {}
}
`,
      );
      await fs.writeFile(
        "/p/more.krs",
        `system Shop {
  boundary core {
    contains Api
  }
  service Api {}
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      const found = duplicateId(result.diagnostics);
      expect(found).toHaveLength(1);
      expect(found[0].params).toEqual({ boundaryId: "core" });
      // The second block is unaddressable, so its member stays unindexed —
      // the same resolution the single-file case has always had.
      const scope = result.krsFile.scopedBoundaryMembership.get(boundaryScopeKey(["Shop"]));
      expect(scope?.get("Web")).toEqual(["core"]);
      expect(scope?.has("Api")).toBe(false);
    });

    it("does not double-report a collision that sits inside one file", async () => {
      await fs.writeFile(
        "/p/index.krs",
        `system Shop {
  boundary core {
    contains Web
  }
  boundary core {
    contains Api
  }
  service Web {}
  service Api {}
}
`,
      );

      const result = await resolver.resolve("/p/index.krs");
      expect(duplicateId(result.diagnostics)).toHaveLength(1);
    });

    it("still reports a collision on the single-file compile path", async () => {
      const result = compile(
        `system Shop {
  boundary core {
    contains Web
  }
  boundary core {
    contains Api
  }
  service Web {}
  service Api {}
}
`,
        { diagramType: "system" },
      );
      expect(duplicateId(result.diagnostics)).toHaveLength(1);
    });
  });

  // #2715 / TPL-2715: a `loc` is only an address together with the document it
  // indexes. Every declaration these verdicts anchor on sits in an imported
  // file, below a padding block the entry's line count never reaches, so a
  // position read against the entry cannot land on a real line by accident.
  describe("diagnostic file identity (#2715)", () => {
    const ENTRY = "/project/index.krs";
    const LEGACY = "/project/legacy.krs";
    const FACETS = "/project/facets.krs";
    const THEME = "/project/theme.krs.style";
    const padding = Array.from({ length: 12 }, (_, i) => `// padding ${i + 1}`).join("\n");

    /** The 1-based line / column `offset` falls on in `text`. */
    const positionAt = (text: string, offset: number) => {
      const before = text.slice(0, offset).split("\n");
      return { line: before.length, column: before[before.length - 1].length + 1 };
    };

    beforeEach(async () => {
      await fs.writeFile(
        ENTRY,
        `import "./legacy.krs"
import "./facets.krs"

system Next {
  label "Next"
  service Search
}
facet pii {
  label "PII"
}
`,
      );
      // `user Stray` is a per-file parse diagnostic; the second `Search` loses
      // the id to the entry's, so `node-id-multiple-locations` anchors here.
      await fs.writeFile(LEGACY, `${padding}\nsystem Legacy {\n  service Search\n}\nuser Stray\n`);
      // The entry declares `pii` first, so the duplicate is this one. Its label
      // for `Next` loses to the entry's, which the conflict's `related` points at: the one
      // position here in the entry, above any padding.
      await fs.writeFile(
        FACETS,
        `${padding}\nfacet pii {\n  label "Personal data"\n}\nsystem Next {\n  label "Old"\n}\n`,
      );
    });

    it("names the imported file on a per-file parse diagnostic", async () => {
      const result = await resolver.resolve(ENTRY);
      const stray = result.diagnostics.find((d) => d.code === "top-level-declaration");

      expect(stray?.loc?.file).toBe(LEGACY);
      const lines = (await fs.readFile(LEGACY)).split("\n");
      expect(lines[stray!.loc!.start.line - 1]).toContain("user Stray");
    });

    it("names the declaring file on verdicts decided on the merged model", async () => {
      const result = await resolver.resolve(ENTRY);
      const multiple = result.diagnostics.filter((d) => d.code === "node-id-multiple-locations");
      const duplicateFacet = result.diagnostics.filter((d) => d.code === "duplicate-facet-id");

      expect(multiple.map((d) => d.loc?.file)).toEqual([LEGACY]);
      expect(duplicateFacet.map((d) => d.loc?.file)).toEqual([FACETS]);
    });

    // The resolver-wide form of the two above: no code is special. A new
    // verdict that anchors on some other declaration kind is covered the day
    // it lands, which a per-code assertion would not do.
    it("gives every located diagnostic a file whose text resolves its position", async () => {
      const result = await resolver.resolve(ENTRY);
      const located = result.diagnostics.flatMap(({ code, loc, related = [] }) => [
        ...(loc ? [{ code: code as string, loc }] : []),
        ...related.map((r) => ({ code: `${code} (${r.role})`, loc: r.loc })),
      ]);

      // Not vacuous: every kind of producer is represented, `related` too (#3762).
      expect(new Set(located.map((d) => d.code))).toEqual(
        new Set([
          "top-level-declaration",
          "node-id-multiple-locations",
          "duplicate-facet-id",
          "system-property-conflict",
          "system-property-conflict (kept)",
        ]),
      );
      // Each row keeps its code, so a failure names the diagnostic that broke.
      const claimed = located.map((d) => ({
        code: d.code,
        line: d.loc.start.line,
        column: d.loc.start.column,
      }));
      const resolved = await Promise.all(
        located.map(async (d) => ({
          code: d.code,
          ...(d.loc.file === undefined
            ? { line: undefined, column: undefined }
            : positionAt(await fs.readFile(d.loc.file), d.loc.start.offset)),
        })),
      );
      expect(resolved).toEqual(claimed);
    });

    // Decided in compile, after the resolver has returned, so a hook inside the
    // resolver would not reach it. The file travels on the declaration's `loc`.
    it("names each file on a compile-stage verdict that spans files", async () => {
      await fs.writeFile(
        ENTRY,
        `import "./legacy.krs"\nsystem Next {\n  service A\n  service B\n  A -> B #shared\n}\n`,
      );
      await fs.writeFile(
        LEGACY,
        `${padding}\nsystem Legacy {\n  service C\n  service D\n  C -> D #shared\n}\n`,
      );

      const result = await compileProject(ENTRY, fs);
      const duplicate = result.diagnostics.filter((d) => d.code === "duplicate-edge-id");

      expect(duplicate.map((d) => d.loc?.file).sort()).toEqual([ENTRY, LEGACY].sort());
    });

    // Warnings carry the same `SourceRange`, and the app's diagnostics panel reads
    // it the way it reads a diagnostic's. Same whole-set contract.
    it("gives every located warning of a project compile a file whose text resolves its position", async () => {
      await fs.writeFile(ENTRY, `import "./legacy.krs"\nsystem Next {\n  service Api\n}\n`);
      // Two services in one system sharing a domain id: `domain-dispersal`,
      // anchored on declarations that live only in the imported file.
      await fs.writeFile(
        LEGACY,
        `${padding}\nsystem Legacy {\n  service Orders { domain Order {} }\n  service Billing { domain Order {} }\n}\n`,
      );

      const result = await compileProject(ENTRY, fs);
      const located = result.warnings.filter((w) => w.loc !== undefined);

      expect(located.map((w) => w.kind)).toContain("domain-dispersal");
      const claimed = located.map((w) => ({
        kind: w.kind,
        file: w.loc!.file,
        line: w.loc!.start.line,
        column: w.loc!.start.column,
      }));
      const resolved = await Promise.all(
        located.map(async (w) => ({
          kind: w.kind,
          file: w.loc!.file,
          ...(w.loc!.file === undefined
            ? { line: undefined, column: undefined }
            : positionAt(await fs.readFile(w.loc!.file), w.loc!.start.offset)),
        })),
      );
      expect(resolved).toEqual(claimed);
      expect(located.every((w) => w.loc!.file === LEGACY)).toBe(true);
    });

    // A compile handed both documents as strings has a path for neither, so a
    // sheet position could only be read against the `.krs`. It reports what is
    // wrong without claiming where, as it did before sheets had positions.
    it("gives a string-compiled style sheet's parse errors no position to misread", () => {
      const krs = `system Shop {\n  service Api\n}\n`;
      const style = `/* 1 */\n/* 2 */\n/* 3 */\nservice {\n  fill: #ffffff;\n}\n}\n`;

      for (const diagnostics of [
        compile(krs, { styleSource: style }).diagnostics,
        buildAllViewsSvg(krs, style).diagnostics,
      ]) {
        const mismatch = diagnostics.find((d) => d.code === "style-token-type-mismatch");
        expect(mismatch).toBeDefined();
        expect(mismatch!.loc).toBeUndefined();
      }
    });

    it("names the style sheet, with a position, on its parse diagnostics", async () => {
      await fs.writeFile(ENTRY, `@import "./theme.krs.style"\nsystem Shop {\n  service Api\n}\n`);
      await fs.writeFile(THEME, `/* 1 */\n/* 2 */\n/* 3 */\nservice {\n  fill: #ffffff;\n}\n}\n`);

      const result = await resolver.resolve(ENTRY);
      const mismatch = result.diagnostics.find((d) => d.code === "style-token-type-mismatch");

      expect(mismatch?.loc?.file).toBe(THEME);
      const text = await fs.readFile(THEME);
      expect(positionAt(text, mismatch!.loc!.start.offset)).toEqual({
        line: mismatch!.loc!.start.line,
        column: mismatch!.loc!.start.column,
      });
      // The stray brace is the last line; the entry has only four.
      expect(mismatch!.loc!.start.line).toBe(7);
    });
  });

  describe("a named system the importer already holds is not added twice (#3801)", () => {
    const lib = `system Anchor {\n  service A\n}\n`;
    it.each([
      ["whole-file, then named", `import "lib.krs"\nimport { Anchor } from "lib.krs"\n`],
      ["named, then whole-file", `import { Anchor } from "lib.krs"\nimport "lib.krs"\n`],
      ["named twice", `import { Anchor } from "lib.krs"\nimport { Anchor } from "lib.krs"\n`],
    ])("%s", async (_name, index) => {
      await fs.writeFile("/project/index.krs", index);
      await fs.writeFile("/project/lib.krs", lib);
      const result = await resolver.resolve("/project/index.krs");
      expect(result.krsFile.systems.map((s) => s.id)).toEqual(["Anchor"]);
      expect(result.diagnostics.filter((d) => d.severity !== "info")).toEqual([]);
    });

    // A path import leaves places, not declarations: what they stand for fills
    // them when it arrives, in any of the forms that bring it (#3846).
    it.each([
      ["its system", `import { Shop } from "lib.krs"\n`],
      ["the whole file", `import "lib.krs"\n`],
      ["the service by path", `import { Shop.Api } from "lib.krs"\n`],
      ["the service by its bare id", `import { Api } from "lib.krs"\n`],
    ])("a path import, then %s, gives the whole declaration (#3846)", async (_name, whole) => {
      await fs.writeFile(
        "/project/index.krs",
        `import { Shop.Api.Order } from "lib.krs"\n${whole}`,
      );
      await fs.writeFile(
        "/project/lib.krs",
        `system Shop {\n  service Api {\n    domain Order {}\n    domain Catalog {}\n  }\n}\n`,
      );
      const result = await resolver.resolve("/project/index.krs");
      expect(result.krsFile.systems.map((s) => s.id)).toEqual(["Shop"]);
      expect(result.diagnostics).toEqual([]);
      const api = result.krsFile.systems[0].children;
      expect(api.map((c) => [c.id, c.children.map((d) => d.id)])).toEqual([
        ["Api", ["Order", "Catalog"]],
      ]);
    });

    // What a named import lands is a copy: reopening it in one file must not
    // change what the imported file exports to another (CodeRabbit on #3801).
    it("reopening a named system leaves the imported file's own block unchanged", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { Unrelated } from "a.krs"\nimport { S } from "shared.krs"\n`,
      );
      await fs.writeFile(
        "/project/a.krs",
        `import { S } from "shared.krs"\nimport { S } from "extra.krs"\nsystem Unrelated {\n  service U\n}\n`,
      );
      await fs.writeFile("/project/shared.krs", `system S {\n  service Base\n}\n`);
      await fs.writeFile("/project/extra.krs", `system S {\n  service Extra\n}\n`);
      const result = await resolver.resolve("/project/index.krs");
      const s = result.krsFile.systems.find((n) => n.id === "S");
      expect(s?.children.map((c) => c.id)).toEqual(["Base"]);
    });

    it("a same-id system from another file reopens, as through a whole-file import", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { Anchor } from "lib.krs"\nsystem Anchor {\n  service B\n}\n`,
      );
      await fs.writeFile("/project/lib.krs", lib);
      const result = await resolver.resolve("/project/index.krs");
      expect(result.krsFile.systems).toHaveLength(1);
      expect(result.krsFile.systems[0].children.map((c) => c.id).sort()).toEqual(["A", "B"]);
    });

    it("the reopened system's label follows S3: the entry's wins, with a warning", async () => {
      await fs.writeFile(
        "/project/index.krs",
        `import { Anchor } from "lib.krs"\nsystem Anchor {\n  label "FromIndex"\n  service B\n}\n`,
      );
      await fs.writeFile(
        "/project/lib.krs",
        `system Anchor {\n  label "FromLib"\n  service A\n}\n`,
      );
      const result = await resolver.resolve("/project/index.krs");
      expect(result.krsFile.systems.map((s) => s.label)).toEqual(["FromIndex"]);
      expect(
        result.diagnostics
          .filter((d) => d.code === "system-property-conflict")
          .map((d) => d.params),
      ).toEqual([expect.objectContaining({ chosen: "FromIndex", ignored: "FromLib" })]);
    });
  });

  // A merge writes only into blocks it made (#3847's system part): a system that
  // landed through an import is the imported file's cached resolution, so a
  // reopen puts a copy of this file's own in its place. The other half is that
  // copies made by different files still meet as one block when both arrive.
  describe("reopening an imported system writes into this file's own copy (#3847)", () => {
    const project = async (files: Record<string, string>) => {
      for (const [name, source] of Object.entries(files)) await fs.writeFile(`/p/${name}`, source);
      const result = await resolver.resolve("/p/index.krs");
      const system = result.krsFile.systems.find((s) => s.id === "S");
      return {
        ...result,
        ids: (system?.children ?? []).map((c) => c.id),
        child: (id: string) => system?.children.find((c) => c.id === id),
        codes: result.diagnostics.map((d) => d.code),
      };
    };
    const unrelated = `system Unrelated {\n  service U {}\n}\n`;
    const entry = `import { Unrelated } from "./a.krs"\nimport { S } from "./shared.krs"\n`;

    // Each way a.krs can write into the S it imported whole from shared.krs.
    it.each([
      ["a named reopen", `import { S } from "./extra.krs"\n`],
      ["a whole-file reopen", `import "./extra.krs"\n`],
      ["a named import of a child", `import { Extra } from "./extra.krs"\n`],
      ["a path import of a child", `import { S.Extra } from "./extra.krs"\n`],
    ])("%s does not reach the imported file's other importers", async (_name, reopen) => {
      const { ids, codes, krsFile } = await project({
        "index.krs": entry,
        "a.krs": `import "./shared.krs"\n${reopen}${unrelated}`,
        "shared.krs": `system S {\n  service Base {}\n}\n`,
        "extra.krs": `system S {\n  service Extra {}\n}\n`,
      });
      expect(ids).toEqual(["Base"]);
      expect(codes).toEqual([]);
      expect(krsFile.systems).toHaveLength(2);
    });

    it.each([
      ["whole-file imports", `import "./extra.krs"\n`],
      ["a named reopen", `import { S } from "./extra.krs"\n`],
      ["a path import", `import { S.DB.U } from "./extra.krs"\n`],
    ])("an infra reopen under it by %s does not either", async (_name, reopen) => {
      const { child, krsFile } = await project({
        "index.krs": `${entry}facet pii {}\nfacet pci {}\n`,
        "a.krs": `import "./shared.krs"\n${reopen}${unrelated}`,
        "shared.krs": `system S {\n  database DB {\n    facets pii\n    table T\n  }\n}\n`,
        "extra.krs": `system S {\n  database DB {\n    facets pci\n    table U\n  }\n}\n`,
      });
      expect(krsFile.facetIndex.get("DB")).toEqual(new Set(["pii"]));
      expect(child("DB")?.children.map((c) => c.id)).toEqual(["T"]);
    });

    it("completing a service the system only names does not reach them either", async () => {
      const { child } = await project({
        "index.krs": entry,
        "a.krs": `import "./shared.krs"\nimport { Api } from "./api.krs"\n${unrelated}`,
        "shared.krs": `system S {\n  service Api {}\n}\n`,
        "api.krs": `service Api {\n  domain Order {}\n}\n`,
      });
      expect(child("Api")?.children).toEqual([]);
    });

    // Every ancestor a path import goes through, not only the system.
    it.each([
      ["a service", `import { S.Api.Stock } from "./extra.krs"\n`],
      ["a domain", `import { S.Api.Order.Cancel } from "./extra.krs"\n`],
    ])("a path import through %s does not reach them either", async (_name, reopen) => {
      const { child } = await project({
        "index.krs": entry,
        "a.krs": `import "./shared.krs"\n${reopen}${unrelated}`,
        "shared.krs": `system S {\n  service Api {\n    domain Order {}\n  }\n}\n`,
        "extra.krs": `system S {\n  service Api {\n    domain Order {\n      usecase Cancel {}\n    }\n    domain Stock {}\n  }\n}\n`,
      });
      const api = child("Api");
      expect(api?.children.map((c) => c.id)).toEqual(["Order"]);
      expect(api?.children[0].children).toEqual([]);
    });

    // extra.krs's Api is another declaration, so a.krs holds it beside
    // shared.krs's, whichever arrives first (#4048).
    it("a path import through a top-level service neither leaks nor doubles it", async () => {
      const files = {
        "a.krs": `import "./shared.krs"\nimport { Api.Stock } from "./extra.krs"\n${unrelated}`,
        "shared.krs": `service Api {\n  domain Order {}\n}\n`,
        "extra.krs": `service Api {\n  domain Stock {}\n}\n`,
      };
      const services = async (index: string) =>
        (await project({ ...files, "index.krs": index })).krsFile.services.map((s) =>
          s.children.map((c) => c.id),
        );
      expect(
        await services(`import { Unrelated } from "./a.krs"\nimport "./shared.krs"\n`),
      ).toEqual([["Order"]]);
      expect(await services(`import "./shared.krs"\nimport "./a.krs"\n`)).toEqual([
        ["Order"],
        ["Stock"],
      ]);
      expect(await services(`import "./a.krs"\nimport "./shared.krs"\n`)).toEqual([
        ["Order"],
        ["Stock"],
      ]);
    });

    // Both index.krs and a.krs change the S they share, in either import order.
    // The label of each row says what they both do.
    describe.each([
      ["the entry's change first", (change: string) => `${change}import "./a.krs"\n`, 2],
      ["the other file's change first", (change: string) => `import "./a.krs"\n${change}`, 1],
    ])("two files' copies meet as one system, %s", (_order, index, reopens) => {
      const meet = async (change: string, files: Record<string, string>) =>
        project({
          "index.krs": index(`import "./shared.krs"\n${change}`),
          "a.krs": `import "./shared.krs"\n${change}`,
          ...files,
        });

      it("both reopen it", async () => {
        const { ids, codes } = await meet(`import "./extra.krs"\n`, {
          "shared.krs": `system S {\n  service Base {}\n}\n`,
          "extra.krs": `system S {\n  service Extra {}\n}\n`,
        });
        expect(ids).toEqual(["Base", "Extra"]);
        expect(codes).toEqual([]);
      });

      it("both complete a service it names", async () => {
        const { ids, child, codes } = await meet(`import { Api } from "./api.krs"\n`, {
          "shared.krs": `system S {\n  service Api {}\n}\n`,
          "api.krs": `service Api {\n  domain Order {}\n}\n`,
        });
        expect(ids).toEqual(["Api"]);
        expect(child("Api")?.children.map((c) => c.id)).toEqual(["Order"]);
        expect(codes).not.toContain("duplicate-node-in-system");
      });

      it("both add a path-imported descendant under it", async () => {
        const { ids, child, codes } = await meet(`import { S.Api.Order } from "./extra.krs"\n`, {
          "shared.krs": `system S {\n  service Base {}\n}\n`,
          "extra.krs": `system S {\n  service Api {\n    domain Order {}\n  }\n}\n`,
        });
        expect(ids).toEqual(["Base", "Api"]);
        expect(child("Api")?.children.map((c) => c.id)).toEqual(["Order"]);
        expect(codes).toEqual([]);
      });

      // Each file that puts the two declarations together reports it. With a.krs
      // first, the entry gets them together already.
      it("both reopen its infra block, reported where the declarations meet", async () => {
        const { ids, child, codes, krsFile } = await meet(`import "./extra.krs"\n`, {
          "shared.krs": `system S {\n  database DB {\n    facets pii\n    table T\n  }\n}\n`,
          "extra.krs": `system S {\n  database DB {\n    facets pci\n    table U\n  }\n}\n`,
        });
        expect(ids).toEqual(["DB"]);
        expect(child("DB")?.children.map((c) => c.id)).toEqual(["T", "U"]);
        expect(krsFile.facetIndex.get("DB")).toEqual(new Set(["pii", "pci"]));
        expect(codes.filter((c) => c === "infra-redeclared-across-files")).toHaveLength(reopens);
      });
    });

    // Two copies that each gained something the other lacks: nothing is lost.
    it("merges what each copy gained", async () => {
      const { ids, child, codes } = await project({
        "index.krs": `import "./shared.krs"\nimport { S.Api.Order } from "./extra.krs"\nimport "./a.krs"\n`,
        "a.krs": `import "./shared.krs"\nimport { S.Api.Stock } from "./extra.krs"\nimport { S.Extra } from "./extra.krs"\n`,
        "shared.krs": `system S {\n  service Base {}\n}\n`,
        "extra.krs": `system S {\n  service Api {\n    domain Order {}\n    domain Stock {}\n  }\n  service Extra {}\n}\n`,
      });
      expect(ids).toEqual(["Base", "Api", "Extra"]);
      expect(child("Api")?.children.map((c) => c.id)).toEqual(["Order", "Stock"]);
      expect(codes).toEqual([]);
    });

    // The importer holds shared.krs's own block and names a child of the copy
    // another file made of it: what that file added arrives with the child.
    it.each([
      ["a bare id", "Api"],
      ["a path", "S.Api"],
    ])("a child named by %s brings what the other file's copy added", async (_name, id) => {
      const { child, codes } = await project({
        "index.krs": `import "./shared.krs"\nimport { ${id} } from "./a.krs"\n`,
        "a.krs": `import "./shared.krs"\nimport { Api } from "./api.krs"\n`,
        "shared.krs": `system S {\n  service Api {}\n}\n`,
        "api.krs": `service Api {\n  domain Order {}\n}\n`,
      });
      expect(child("Api")?.children.map((c) => c.id)).toEqual(["Order"]);
      expect(codes).toEqual([]);
    });

    // a.krs path-imported a part of extra.krs's Api: whole first or part first,
    // it is one declaration (#3846).
    it.each([
      ["first", `import "./extra.krs"\nimport "./a.krs"\n`],
      ["second", `import "./a.krs"\nimport "./extra.krs"\n`],
    ])(
      "another file's part of a declaration, the whole %s, is not a duplicate",
      async (_n, both) => {
        const { child, codes } = await project({
          "index.krs": `import "./shared.krs"\n${both}`,
          "a.krs": `import "./shared.krs"\nimport { S.Api.Order } from "./extra.krs"\n`,
          "shared.krs": `system S {\n  service Base {}\n}\n`,
          "extra.krs": `system S {\n  service Api {\n    domain Order {}\n    domain Stock {}\n  }\n}\n`,
        });
        expect(child("Api")?.children.map((c) => c.id)).toEqual(["Order", "Stock"]);
        expect(codes).toEqual([]);
      },
    );

    // A barrel re-exports part of Api; the part still belongs to extra.krs's Api.
    it.each([
      ["the re-exported part first", `import "./x.krs"\nimport "./y.krs"\n`],
      ["the re-exported part second", `import "./y.krs"\nimport "./x.krs"\n`],
    ])("merges the parts of one service through a re-export, %s", async (_name, index) => {
      const { child, codes } = await project({
        "index.krs": index,
        "x.krs": `import { S.Api.Order } from "./barrel.krs"\n`,
        "y.krs": `import { S.Api.Stock } from "./extra.krs"\n`,
        "barrel.krs": `import { S.Api.Order } from "./extra.krs"\n`,
        "extra.krs": `system S {\n  service Api {\n    domain Order {}\n    domain Stock {}\n  }\n}\n`,
      });
      expect(
        child("Api")
          ?.children.map((c) => c.id)
          .sort(),
      ).toEqual(["Order", "Stock"]);
      expect(codes).toEqual([]);
    });

    // b3.krs adds to the Api it got from b1.krs after index.krs copied b1.krs's.
    it("merges a part added to another file's copy after this file copied it", async () => {
      const { child, codes } = await project({
        "index.krs": `import "./b1.krs"\nimport "./b2.krs"\nimport "./b3.krs"\n`,
        "b1.krs": `import { S.Api.Order } from "./extra.krs"\n`,
        "b2.krs": `import { S.Api.Stock } from "./extra.krs"\n`,
        "b3.krs": `import "./b1.krs"\nimport { S.Api.Pay } from "./extra.krs"\n`,
        "extra.krs": `system S {\n  service Api {\n    domain Order {}\n    domain Stock {}\n    domain Pay {}\n  }\n}\n`,
      });
      expect(child("Api")?.children.map((c) => c.id)).toEqual(["Order", "Stock", "Pay"]);
      expect(codes).toEqual([]);
    });

    const tree = (n: KrsNode | undefined): unknown => [
      n?.kind,
      n?.id,
      (n?.children ?? []).map(tree),
    ];
    const order = `domain Order {\n usecase Place {}\n usecase Cancel {}\n }`;
    const extra = `system S {\n service Api {\n ${order}\n domain Stock {}\n }\n}\n`;
    const stock = (id: string) =>
      `system S {\n service Api {\n domain Stock {\n usecase ${id} {}\n }\n }\n}\n`;
    const body = (label: string, id: string) =>
      `service Api {\n label "${label}"\n domain ${id} {}\n}\n`;
    // Two bodies cannot be put together, so the first stays as it was.
    it.each<[string, Record<string, string>]>([
      [
        "a service with a body, and the definition another file put over it",
        {
          "x.krs": `import "./extra.krs"\n`,
          "y.krs": `import "./extra.krs"\nimport { Api } from "./one.krs"\n`,
          "one.krs": body("One", "A1"),
        },
      ],
      [
        "two definitions of one named service",
        {
          "x.krs": `import "./named.krs"\nimport { Api } from "./one.krs"\n`,
          "y.krs": `import "./named.krs"\nimport { Api } from "./two.krs"\n`,
          "named.krs": `system S {\n service Api {}\n}\n`,
          "one.krs": body("One", "A1"),
          "two.krs": body("Two", "A2"),
        },
      ],
    ])("%s collide, and the one already there is left as it was", async (_name, files) => {
      const both = { "extra.krs": extra, ...files };
      const alone = await project({ ...both, "index.krs": `import "./x.krs"\n` });
      const held = tree(alone.child("Api"));
      const { codes, child } = await project({
        ...both,
        "index.krs": `import "./x.krs"\nimport "./y.krs"\n`,
      });
      expect(codes.filter((c) => c === "duplicate-node-in-system")).toHaveLength(1);
      expect(tree(child("Api"))).toEqual(held);
    });

    // What can be put together is, and only the child that collides is reported,
    // where it is: in either order, the rest of the service is there.
    const parts: [string, Record<string, string>, string[], string[]][] = [
      [
        "a part and the whole of a nested domain",
        {
          "x.krs": `import { S.Api.Order.Place } from "./extra.krs"\n`,
          "y.krs": `import { S.Api.Order } from "./extra.krs"\n`,
        },
        ["Order", "Order.Cancel", "Order.Place"],
        [],
      ],
      [
        "two declarations of a nested domain",
        {
          "x.krs": `import { S.Api.Order } from "./extra.krs"\nimport { S.Api.Stock } from "./e2.krs"\n`,
          "y.krs": `import { S.Api.Pay } from "./pay.krs"\nimport { S.Api.Order } from "./extra.krs"\nimport { S.Api.Stock } from "./e3.krs"\n`,
          "pay.krs": `system S {\n service Api {\n domain Pay {}\n }\n}\n`,
          "e2.krs": stock("E2"),
          "e3.krs": stock("E3"),
        },
        ["Order", "Order.Cancel", "Order.Place", "Pay", "Stock", "Stock.*"],
        ["Stock"],
      ],
      [
        "a definition of a named service, and a part another file path-imported into it",
        {
          "x.krs": `import "./named.krs"\nimport { Api } from "./one.krs"\n`,
          "y.krs": `import "./named.krs"\nimport { S.Api.Order } from "./extra.krs"\n`,
          "named.krs": `system S {\n service Api {}\n}\n`,
          "one.krs": body("One", "A1"),
        },
        ["A1", "Order", "Order.Cancel", "Order.Place"],
        [],
      ],
      [
        "two children of one id and different kinds",
        {
          "x.krs": `import "./named.krs"\nimport { S.Api.Stock.Item } from "./usecase.krs"\n`,
          "y.krs": `import "./named.krs"\nimport { S.Api.Pay } from "./pay.krs"\nimport { S.Api.Stock.Item } from "./entity.krs"\n`,
          "named.krs": `system S {\n service Api {\n domain Stock {}\n }\n}\n`,
          "pay.krs": `system S {\n service Api {\n domain Pay {}\n }\n}\n`,
          "usecase.krs": stock("Item"),
          "entity.krs": stock("Item").replace("usecase", "entity"),
        },
        ["Pay", "Stock", "Stock.Item"],
        ["Item"],
      ],
    ];
    it.each(
      parts.flatMap(([name, files, ids, reported]) => [
        { name, order: "x, y", files, ids, reported },
        { name, order: "y, x", files, ids, reported },
      ]),
    )(
      "$name ($order): the rest is put together",
      async ({ order: lines, files, ids, reported }) => {
        const { child, diagnostics } = await project({
          "extra.krs": extra,
          ...files,
          "index.krs": lines
            .split(", ")
            .map((f) => `import "./${f}.krs"\n`)
            .join(""),
        });
        const paths = (node: KrsNode | undefined, above: string): string[] =>
          (node?.children ?? []).flatMap((c) => [
            `${above}${c.id}`,
            ...paths(c, `${above}${c.id}.`),
          ]);
        // Which of two colliding children stays is the order's to decide.
        expect(
          paths(child("Api"), "")
            .map((p) => p.replace(/^Stock\.E\d$/, "Stock.*"))
            .sort(),
        ).toEqual(ids);
        expect(diagnostics.map((d) => [d.code, d.params])).toEqual(
          reported.map((nodeId) => ["duplicate-node-id-parent", { nodeId }]),
        );
      },
    );

    // extra.krs's whole Api meets the one the system has; x.krs's is that one
    // too, and only its Stock collides.
    it.each([
      ["named", `import { S } from "./extra.krs"\n`, "duplicate-node-in-system"],
      ["whole-file", `import "./extra.krs"\n`, "duplicate-node-in-system"],
      ["path", `import { S.Api } from "./x.krs"\n`, "duplicate-node-id-parent"],
      ["bare-id", `import { Api } from "./x.krs"\n`, "duplicate-node-id-parent"],
    ])(
      "one pair that collides is reported once, however often its %s import repeats",
      async (_n, again, code) => {
        const { codes } = await project({
          "index.krs": `import "./e1.krs"\n${again.repeat(3)}`,
          "e1.krs": `import "./named.krs"\nimport { S.Api.Stock } from "./e2.krs"\n`,
          "x.krs": `import "./named.krs"\nimport { S.Api.Stock } from "./extra.krs"\n`,
          "named.krs": `system S {\n service Api {\n domain Own {}\n }\n}\n`,
          "e2.krs": stock("E2"),
          "extra.krs": extra,
        });
        expect(codes).toEqual([code]);
      },
    );

    it("one definition that collides in two systems is reported in each", async () => {
      const { diagnostics } = await project({
        "index.krs": `import "./x.krs"\nimport "./y.krs"\n`,
        "x.krs": `import "./two.krs"\nimport { Api } from "./one.krs"\n`,
        "y.krs": `import "./two.krs"\nimport { Api } from "./two-def.krs"\n`,
        "two.krs": `system S {\n service W {}\n W -> Api "c"\n}\nsystem T {\n service V {}\n V -> Api "c"\n}\n`,
        "one.krs": body("One", "A1"),
        "two-def.krs": body("Two", "A2"),
      });
      expect(
        diagnostics.filter((d) => d.code === "duplicate-node-in-system").map((d) => d.params),
      ).toEqual([
        { nodeId: "Api", systemId: "S" },
        { nodeId: "Api", systemId: "T" },
      ]);
    });

    it("one block that collides in two files is reported for each", async () => {
      const from = (name: string, system: string) =>
        `import "./n.krs"\nimport { S.Api.${name} } from "./e1.krs"\nimport "./inc.krs"\nsystem ${system} {}\n`;
      const both = `system S {\n service Api {\n domain A {}\n domain B {}\n }\n}\n`;
      const { codes } = await project({
        "index.krs": `import { U } from "./x.krs"\nimport { V } from "./y.krs"\n`,
        "x.krs": from("A", "U"),
        "y.krs": from("B", "V"),
        "inc.krs": `import "./n.krs"\nimport { S.Api.A, S.Api.B } from "./e2.krs"\n`,
        "n.krs": `system S {\n service Api {}\n}\n`,
        "e1.krs": both,
        "e2.krs": both,
      });
      expect(codes).toEqual(["duplicate-node-id-parent", "duplicate-node-id-parent"]);
    });

    // The block has its own error for the two children; merging two copies of
    // it must still not lose what either file added.
    it("merges copies of a block that holds two children of one id", async () => {
      const { child, codes } = await project({
        "index.krs": `import "./x.krs"\nimport "./y.krs"\n`,
        "x.krs": `import "./sh.krs"\nimport { S.Api.D.X } from "./ex.krs"\n`,
        "y.krs": `import "./sh.krs"\nimport { S.Api.D.Y } from "./ex.krs"\n`,
        "sh.krs": `system S {\n service Api {\n domain D {\n usecase Item {}\n entity Item {}\n }\n }\n}\n`,
        "ex.krs": `system S {\n service Api {\n domain D {\n usecase X {}\n usecase Y {}\n }\n }\n}\n`,
      });
      expect(child("Api")?.children[0].children.map((c) => `${c.kind} ${c.id}`)).toEqual([
        "usecase Item",
        "entity Item",
        "usecase X",
        "usecase Y",
      ]);
      expect(codes).toEqual(["duplicate-node-id-parent"]);
    });

    it("a second declaration that collides with the same child is reported too", async () => {
      const { codes } = await project({
        "index.krs": `import { S } from "./e1.krs"\nimport { S } from "./e2.krs"\nimport { S } from "./e3.krs"\n`,
        "e1.krs": stock("E1"),
        "e2.krs": stock("E2"),
        "e3.krs": stock("E3"),
      });
      expect(codes).toEqual(["duplicate-node-in-system", "duplicate-node-in-system"]);
    });

    it.each([
      ["a bare id", "Api"],
      ["a path", "S.Api"],
    ])("a body, then the definition put over it named by %s, collide too", async (_name, id) => {
      const { codes } = await project({
        "index.krs": `import "./extra.krs"\nimport { ${id} } from "./x.krs"\n`,
        "x.krs": `import "./extra.krs"\nimport { Api } from "./one.krs"\n`,
        "extra.krs": extra,
        "one.krs": body("One", "A1"),
      });
      expect(codes).toEqual(["duplicate-node-in-system"]);
    });

    it("the definition put over a body, then the body again, collide too", async () => {
      const { codes } = await project({
        "index.krs": `import "./x.krs"\nimport "./extra.krs"\n`,
        "x.krs": `import "./extra.krs"\nimport { Api } from "./one.krs"\n`,
        "extra.krs": extra,
        "one.krs": body("One", "A1"),
      });
      expect(codes.filter((c) => c === "duplicate-node-in-system")).toHaveLength(1);
    });

    // Naming a service by the definition it already has adds nothing, and takes
    // nothing away: what was added under it since stays.
    describe.each([
      ["the system names the service", `system S {\n service Api {}\n}\n`],
      ["only an edge refers to it", `system S {\n service Web {}\n Web -> Api "calls"\n}\n`],
    ])("completing a service again by the same definition, %s", (_how, named) => {
      const files = {
        "named.krs": named,
        "extra.krs": extra,
        "one.krs": body("One", "Bill"),
        "a.krs": `import "./named.krs"\nimport { Api } from "./one.krs"\n`,
      };

      it("keeps the part another file path-imported into it", async () => {
        const { child, codes } = await project({
          ...files,
          "b.krs": `import "./a.krs"\nimport { S.Api.Stock } from "./extra.krs"\n`,
          "index.krs": `import "./b.krs"\nimport { Api } from "./one.krs"\n`,
        });
        expect(child("Api")?.children.map((c) => c.id)).toEqual(["Bill", "Stock"]);
        expect(codes).toEqual([]);
      });

      it("does not collide with itself when the first one arrives again", async () => {
        const { child, codes } = await project({
          ...files,
          "index.krs": `import "./a.krs"\nimport { Api } from "./one.krs"\nimport "./a.krs"\n`,
        });
        expect(child("Api")?.children.map((c) => c.id)).toEqual(["Bill"]);
        expect(codes).toEqual([]);
      });

      it.each([
        ["first", `import "./a.krs"\nimport "./c.krs"\n`],
        ["second", `import "./c.krs"\nimport "./a.krs"\n`],
      ])("merges the definition, %s, with a re-export that adds to it", async (_n, index) => {
        const { child, codes } = await project({
          ...files,
          "top.krs": `service Api {\n domain Pay {}\n}\n`,
          "barrel.krs": `import "./one.krs"\nimport { Api.Pay } from "./top.krs"\n`,
          "c.krs": `import "./named.krs"\nimport { Api } from "./barrel.krs"\n`,
          "index.krs": index,
        });
        expect(child("Api")?.children.map((c) => c.id)).toEqual(["Bill", "Pay"]);
        expect(codes.filter((c) => c.startsWith("duplicate"))).toEqual([]);
      });
    });

    it("merges a re-export that adds to the definition with what was added since", async () => {
      const { child, codes } = await project({
        "index.krs": `import "./b.krs"\nimport { Api } from "./barrel.krs"\n`,
        "b.krs": `import "./named.krs"\nimport { Api } from "./one.krs"\nimport { S.Api.Stock } from "./extra.krs"\n`,
        "named.krs": `system S {\n service Web {}\n Web -> Api "calls"\n}\n`,
        "barrel.krs": `import "./one.krs"\nimport { Api.Pay } from "./top.krs"\n`,
        "one.krs": body("One", "Bill"),
        "top.krs": `service Api {\n domain Pay {}\n}\n`,
        "extra.krs": extra,
      });
      expect(child("Api")?.children.map((c) => c.id)).toEqual(["Stock", "Bill", "Pay"]);
      expect(codes.filter((c) => c.startsWith("duplicate"))).toEqual([]);
    });

    // 1.8 KB of input: each entry completes Api again by every same-id
    // definition. Links from one completion to the last overflowed the stack here
    // and, on larger input, kept every node until the heap ran out.
    it("completes a service any number of times without building up a chain", async () => {
      const { child } = await project({
        "index.krs": `import { ${Array(201).fill("A").join(", ")} } from "./d.krs"\nimport { A } from "./o.krs"\nsystem S {\n  service A {}\n}\n`,
        "d.krs": "service A {}\n".repeat(100),
        "o.krs": `system S {\n  service A {\n    domain X {}\n  }\n}\n`,
      });
      expect(child("A")).toBeDefined();
    });

    it("a nested domain named by path that cannot be merged is reported", async () => {
      const { codes } = await project({
        "index.krs": `import "./sh.krs"\nimport { S.Api.Stock.U } from "./e2.krs"\nimport { S.Api.Stock } from "./a.krs"\n`,
        "a.krs": `import "./sh.krs"\nimport { S.Api.Stock.U } from "./e3.krs"\nimport { S.Api.Stock.V } from "./e3.krs"\n`,
        "sh.krs": `system S {\n service Api {\n domain Stock {}\n }\n}\n`,
        "e2.krs": stock("U"),
        "e3.krs": `system S {\n service Api {\n domain Stock {\n usecase U {}\n usecase V {}\n }\n }\n}\n`,
      });
      expect(codes).toEqual(["duplicate-node-id-parent"]);
    });

    it("what collides in two path-imported versions of a service is reported", async () => {
      const { codes } = await project({
        "index.krs": `import { S.Api.Order } from "./extra.krs"\nimport { S.Api.Stock } from "./e2.krs"\nimport { Api } from "./a.krs"\n`,
        "a.krs": `import { S.Api.Order } from "./extra.krs"\nimport { S.Api.Stock } from "./e3.krs"\n`,
        "extra.krs": extra,
        "e2.krs": stock("E2"),
        "e3.krs": stock("E3"),
      });
      expect(codes).toEqual(["duplicate-node-id-parent"]);
    });

    it("two different declarations of one child are still a duplicate", async () => {
      const { codes } = await project({
        "index.krs": `import "./shared.krs"\nimport "./extra.krs"\n`,
        "shared.krs": `system S {\n  client Api {}\n}\n`,
        "extra.krs": `system S {\n  client Api {}\n}\n`,
      });
      expect(codes).toEqual(["duplicate-node-in-system"]);
    });
  });

  // The rest of #3847: a `deploy` or `organization` that landed through an
  // import is the imported file's cached resolution too, so a reopen writes into
  // a copy of this file's own and leaves the other importers' view alone.
  describe("reopening an imported deploy or organization writes into this file's own copy (#3847)", () => {
    const project = async (files: Record<string, string>) => {
      for (const [name, source] of Object.entries(files)) await fs.writeFile(`/p/${name}`, source);
      const result = await resolver.resolve("/p/index.krs");
      const deploy = result.krsFile.deploys.find((d) => d.id === "D");
      const org = result.krsFile.organizations.find((o) => o.id === "O");
      return {
        deploy: deploy && { label: deploy.label, units: deploy.nodes.map((n) => n.id) },
        org: org && {
          label: org.label,
          description: org.properties.description,
          teams: org.teams.map((t) => t.id),
        },
        deploys: result.krsFile.deploys.length,
        organizations: result.krsFile.organizations.length,
        codes: result.diagnostics.map((d) => d.code),
        krsFile: result.krsFile,
      };
    };
    const unrelated = `system Unrelated {\n  service U {}\n}\n`;
    const shared = `deploy D {\n  oci Base { runtime "k" }\n}\norganization O {\n  team Base {}\n}\n`;
    const extra =
      `deploy D {\n  label "extra"\n  oci Extra { runtime "k" }\n}\n` +
      `organization O {\n  label "extra"\n  description "from extra"\n  team Extra {}\n}\n`;

    it.each([
      ["a whole-file reopen", `import "./extra.krs"\n`],
      ["a named import of a unit", `import { Extra } from "./extra.krs"\n`],
    ])("%s does not reach the imported file's other importers", async (_name, reopen) => {
      const result = await project({
        "index.krs": `import { Unrelated } from "./a.krs"\nimport "./shared.krs"\n`,
        "a.krs": `import "./shared.krs"\n${reopen}${unrelated}`,
        "shared.krs": shared,
        "extra.krs": extra,
      });
      expect({ deploy: result.deploy, org: result.org }).toEqual({
        deploy: { label: undefined, units: ["Base"] },
        org: { label: undefined, description: undefined, teams: ["Base"] },
      });
      expect(result.codes).toEqual([]);
    });

    // a.krs and b.krs each reopen shared.krs's blocks; their copies meet in the
    // entry as one block with both additions, and no duplicate is reported.
    it.each([
      ["a first", `import "./a.krs"\nimport "./b.krs"\n`],
      ["b first", `import "./b.krs"\nimport "./a.krs"\n`],
    ])("two files' copies meet as one block, %s", async (_order, index) => {
      const result = await project({
        "index.krs": index,
        "a.krs": `import "./shared.krs"\ndeploy D {\n  oci A { runtime "k" }\n}\norganization O {\n  team A {}\n}\n`,
        "b.krs": `import "./shared.krs"\ndeploy D {\n  oci B { runtime "k" }\n}\norganization O {\n  team B {}\n}\n`,
        "shared.krs": shared,
      });
      expect(result.deploy?.units.sort()).toEqual(["A", "B", "Base"]);
      expect(result.org?.teams.sort()).toEqual(["A", "B", "Base"]);
      expect([result.deploys, result.organizations]).toEqual([1, 1]);
      expect(result.codes).toEqual([]);
    });

    it("two different declarations of one unit or team are still a duplicate", async () => {
      const { codes } = await project({
        "index.krs": `import "./shared.krs"\nimport "./other.krs"\n`,
        "shared.krs": shared,
        "other.krs": shared,
      });
      expect(codes.sort()).toEqual(["duplicate-node-in-deploy", "duplicate-team-in-organization"]);
    });

    // a.krs reopens shared.krs's D and O through extra.krs, so it holds copies of
    // them. When shared.krs arrives again in the entry, a copy already holds all
    // of it, so the entry keeps a.krs's block as it is instead of making another
    // copy. Another copy would draw the same, so the test compares the objects
    // (#3847, `isCopyOf`).
    it.each([
      ["directly", `import "./a.krs"\nimport "./shared.krs"\n`],
      ["through another file", `import "./a.krs"\nimport "./b.krs"\n`],
    ])("the source of a copy arriving again %s adds nothing", async (_how, index) => {
      const labelled =
        `deploy D {\n  label "shared"\n  oci Base { runtime "k" }\n}\n` +
        `organization O {\n  label "shared"\n  description "from shared"\n  team Base {}\n}\n`;
      const result = await project({
        "index.krs": index,
        "a.krs": `import "./shared.krs"\nimport "./extra.krs"\n`,
        "b.krs": `import "./shared.krs"\n`,
        "shared.krs": labelled,
        "extra.krs": `deploy D {\n  oci A { runtime "k" }\n}\norganization O {\n  team A {}\n}\n`,
      });
      expect(result.deploy).toEqual({ label: "shared", units: ["Base", "A"] });
      expect(result.org).toEqual({
        label: "shared",
        description: "from shared",
        teams: ["Base", "A"],
      });
      expect([result.deploys, result.organizations]).toEqual([1, 1]);
      expect(result.codes).toEqual([]);
      const a = resolver["resolvedCache"].get("/p/a.krs");
      expect(result.krsFile.deploys[0]).toBe(a?.deploys[0]);
      expect(result.krsFile.organizations[0]).toBe(a?.organizations[0]);
    });
  });

  // #4048 slice A, each with what it gave before. Every pair of forms is in
  // import-arrival.test.ts; these say what one model looks like.
  describe("a node that arrives at an id the model already holds (#4048)", () => {
    const project = async (files: Record<string, string>) => {
      for (const [name, source] of Object.entries(files)) await fs.writeFile(`/p/${name}`, source);
      const { krsFile, diagnostics } = await resolver.resolve("/p/index.krs");
      const parts = (nodes: readonly KrsNode[]) =>
        nodes.map((n) => `${n.id}: ${n.children.map((c) => c.id).join(" ")}`);
      return { krsFile, parts, diagnostics, codes: diagnostics.map((d) => d.code) };
    };
    const reversed = (lines: string) => lines.trimEnd().split("\n").reverse().join("\n") + "\n";

    it("reports only the child that collides when the service of a path's place arrives", async () => {
      const { krsFile, parts, diagnostics } = await project({
        "index.krs": `import { S.Api.Order } from "./a.krs"\nimport { S.Api } from "./b.krs"\n`,
        "a.krs": `system S {\n  service Api {\n    domain Order {\n      usecase Place {}\n    }\n  }\n}\n`,
        "b.krs": `system S {\n  service Api {\n    domain Order {}\n    domain Stock {}\n  }\n}\n`,
      });
      expect(parts(krsFile.systems[0].children)).toEqual(["Api: Order Stock"]);
      expect(diagnostics).toEqual([
        expect.objectContaining({
          severity: "error",
          code: "duplicate-node-id-parent",
          params: { nodeId: "Order" },
          loc: expect.objectContaining({ file: "/p/b.krs" }),
        }),
      ]);
    });

    it.each([
      ["part first", (lines: string) => lines],
      ["whole first", reversed],
    ])("puts a part of one declaration and the whole of another together, %s", async (_n, as) => {
      const { krsFile, parts, codes } = await project({
        "index.krs": as(`import { S.Api.Stock } from "./a.krs"\nimport "./b.krs"\n`),
        "a.krs": `system S {\n  service Api {\n    label "A"\n    domain Stock {}\n  }\n}\n`,
        "b.krs": `system S {\n  service Api {\n    label "B"\n    domain Order {}\n    domain Catalog {}\n    Api -> Mail "sends"\n  }\n}\n`,
      });
      const [api] = krsFile.systems[0].children;
      expect(api.children.map((c) => c.id).sort()).toEqual(["Catalog", "Order", "Stock"]);
      // The one that arrived whole says what Api is.
      expect(api.label).toBe("B");
      expect(api.edges.map((e) => [e.from, e.to])).toEqual([["Api", "Mail"]]);
      expect(krsFile.nodeFileIndexByPath.get("S.Api")).toBe("/p/b.krs");
      expect(parts(krsFile.systems)).toEqual(["S: Api"]);
      expect(codes).toEqual([]);
    });

    it.each([
      ["named twice", `import { Api } from "./one.krs"\nimport { Api } from "./one.krs"\n`],
      ["named after a file that names it", `import "./w.krs"\nimport { Api } from "./one.krs"\n`],
      ["named before a file that names it", `import { Api } from "./one.krs"\nimport "./w.krs"\n`],
    ])("draws a top-level service once, %s (#4030)", async (_n, index) => {
      const { krsFile, parts, codes } = await project({
        "index.krs": index,
        "w.krs": `import { Api } from "./one.krs"\n`,
        "one.krs": `service Api {\n  domain Order {}\n}\n`,
      });
      expect(parts(krsFile.services)).toEqual(["Api: Order"]);
      expect(codes).toEqual([]);
    });

    it.each([
      ["the barrel first", (lines: string) => lines],
      ["the service first", reversed],
    ])("keeps what a barrel added of the same service, %s (#4030)", async (_n, as) => {
      const { krsFile, parts, codes } = await project({
        "index.krs": as(`import "./barrel.krs"\nimport { Api } from "./base.krs"\n`),
        "barrel.krs": `import { Api } from "./base.krs"\nimport { Api.Stock } from "./more.krs"\n`,
        "base.krs": `service Api {}\n`,
        "more.krs": `service Api {\n  domain Stock {}\n}\n`,
      });
      expect(parts(krsFile.services)).toEqual(["Api: Stock"]);
      expect(codes).toEqual([]);
    });

    it.each([
      ["the place first", (lines: string) => lines],
      ["the declaration first", reversed],
    ])("a path into one top-level node does not enter another's, %s", async (_n, as) => {
      const { krsFile, parts, codes } = await project({
        "index.krs": as(`import { D.A } from "./a.krs"\nimport "./b.krs"\n`),
        "a.krs": `domain D {\n  usecase A {}\n  usecase A2 {}\n}\n`,
        "b.krs": `domain D {\n  usecase B {}\n}\n`,
      });
      expect(parts(krsFile.domains).sort()).toEqual(["D: A", "D: B"]);
      expect(codes).toEqual([]);
    });

    it("a path import does not add to this file's own top-level service with content", async () => {
      const { krsFile, parts, codes } = await project({
        "index.krs": `import { Api.Order } from "./a.krs"\nservice Api {\n  domain Stock {}\n}\n`,
        "a.krs": `service Api {\n  domain Order {}\n}\n`,
      });
      expect(parts(krsFile.services)).toEqual(["Api: Stock", "Api: Order"]);
      expect(codes).toEqual(["node-id-multiple-locations"]);
    });

    it("a service without content takes one declaration's parts, and another's stands beside it", async () => {
      const own = `service Api {}\n`;
      const a = `import { Api.Order } from "./a.krs"\nimport { Api.Pay } from "./a.krs"\n`;
      const files = {
        "a.krs": `service Api {\n  domain Order {}\n  domain Pay {}\n}\n`,
        "b.krs": `service Api {\n  domain Stock {}\n}\n`,
      };
      const one = await project({ ...files, "index.krs": a + own });
      expect(one.parts(one.krsFile.services)).toEqual(["Api: Order Pay"]);
      expect(one.codes).toEqual([]);

      const two = await project({
        ...files,
        "index.krs": `${a}import { Api.Stock } from "./b.krs"\n${own}`,
      });
      expect(two.parts(two.krsFile.services)).toEqual(["Api: Order Pay", "Api: Stock"]);
      expect(two.codes).toEqual(["node-id-multiple-locations"]);
    });

    it.each([
      ["top-level", `import { DB.A } from "./db.krs"\nimport "./db.krs"\n`, ""],
      ["in a system", `import { S.DB.A } from "./db.krs"\nimport { S } from "./db.krs"\n`, "S"],
    ])("a part and the whole of one infra block is no redeclaration, %s", async (_n, index, s) => {
      const db = `database DB {\n  table A {}\n  table B {}\n}\n`;
      const { krsFile, parts, codes } = await project({
        "index.krs": index,
        "db.krs": s ? `system ${s} {\n${db}}\n` : db,
      });
      expect(parts(s ? krsFile.systems[0].children : krsFile.databases)).toEqual(["DB: A B"]);
      expect(codes).toEqual([]);
    });

    it.each([
      ["named twice by path", `import { DB.users } from "./b.krs"\n`],
      ["named by path, then whole", `import "./b.krs"\n`],
    ])("another declaration of a table is reported once, %s", async (_n, again) => {
      const table = (label: string) => `database DB {\n  table users { label "${label}" }\n}\n`;
      const { krsFile, diagnostics } = await project({
        "index.krs": `import { DB.users } from "./a.krs"\nimport { DB.users } from "./b.krs"\n${again}import { DB.users } from "./c.krs"\n`,
        "a.krs": table("A"),
        "b.krs": table("B"),
        "c.krs": table("C"),
      });
      expect(krsFile.databases[0].children.map((c) => c.label)).toEqual(["A"]);
      const leaves = diagnostics.filter((d) => d.code === "infra-leaf-redeclared-silently");
      expect(leaves.map((d) => d.loc?.file)).toEqual(["/p/b.krs", "/p/c.krs"]);
    });

    // S4.5: at one distance the first declaration's label wins, also when
    // the file that brings the second one had put the two together already.
    it.each([
      ["top-level", "", ""],
      ["in a system", "system S {\n", "}\n"],
    ])(
      "an infra block keeps its label and gains annotations when a reopen of it arrives, %s",
      async (_n, open, close) => {
        const { krsFile, parts, codes } = await project({
          "index.krs": `import "./infra.krs"\nimport "./x.krs"\n`,
          "infra.krs": `${open}database DB {\n  label "Orders DB"\n  table a {}\n}\n${close}`,
          "x.krs": `import "./infra.krs"\n${open}database DB @deprecated {\n  label "X copy"\n  table x {}\n}\n${close}`,
        });
        const [db] = open ? krsFile.systems[0].children : krsFile.databases;
        expect(parts([db])).toEqual(["DB: a x"]);
        expect(db).toMatchObject({ label: "Orders DB", annotations: ["deprecated"] });
        expect(codes).toEqual(["infra-redeclared-across-files"]);
      },
    );

    it("a part added to a completed service stays out of its definition (TPL-3847)", async () => {
      const { krsFile, parts, codes } = await project({
        "index.krs": `import { Api } from "./def.krs"\nimport { S.Api.Extra } from "./o.krs"\nsystem S {\n  service Api {}\n}\nsystem T {\n  service Api {}\n}\n`,
        "def.krs": `service Api {\n  domain Order {}\n}\n`,
        "o.krs": `system S {\n  service Api {\n    domain Extra {}\n  }\n}\n`,
      });
      expect(krsFile.systems.map((s) => parts(s.children))).toEqual([
        ["Api: Extra Order"],
        ["Api: Order"],
      ]);
      // Both systems of the entry name it, whatever was imported.
      expect(codes).toEqual(["node-id-multiple-locations"]);
    });

    it.each([
      [
        "a part, the empty one, the whole",
        `import { Top.A } from "./f.krs"\nimport "./e.krs"\nimport "./f.krs"\n`,
      ],
      ["the empty one last", `import "./f.krs"\nimport { Top } from "./e.krs"\n`],
    ])(
      "a service without content does not empty the one a system names, %s",
      async (_n, barrel) => {
        const { krsFile, parts, codes } = await project({
          "index.krs": `import { Top } from "./b.krs"\nsystem S {\n  service Top {}\n}\n`,
          "b.krs": barrel,
          "e.krs": `service Top {}\n`,
          "f.krs": `service Top {\n  domain A {}\n  domain B {}\n}\n`,
        });
        expect(parts(krsFile.systems[0].children)).toEqual(["Top: A B"]);
        // Said of every top-level service a whole-file import brings.
        expect(codes.filter((c) => c !== "service-outside-system")).toEqual([]);
      },
    );

    it.each([
      ["the place first", (lines: string) => lines],
      ["the declaration first", reversed],
    ])("a filled place says what its declaration says, %s", async (_n, as) => {
      const { krsFile, parts, codes } = await project({
        "index.krs": as(`import { S.Api.Stock } from "./a.krs"\nimport "./b.krs"\n`),
        "a.krs": `system S {\n  service Api [external] @deprecated(until: "2026") {\n    label "A"\n    description "from a"\n    facets fa\n    domain Stock {}\n    boundary ga { contains Stock }\n  }\n}\n`,
        "b.krs": `system S {\n  service Api [internal] @experimental {\n    label "B"\n    description "from b"\n    facets fb\n    domain Order {}\n    boundary gb { contains Order }\n  }\n}\n`,
      });
      const [api] = krsFile.systems[0].children;
      expect(parts([api])[0].split(" ").sort()).toEqual(["Api:", "Order", "Stock"]);
      expect(api).toMatchObject({
        label: "B",
        tags: ["internal"],
        annotations: ["experimental"],
        properties: { description: "from b" },
        facets: ["fb"],
      });
      expect(api.annotationParams).toBeUndefined();
      expect(api.boundaries?.map((b) => b.id)).toEqual(["gb"]);
      expect(codes).toEqual([]);
    });

    // About 0.3 s. Looking through the whole list for every service takes it past
    // the default timeout.
    it("many files re-exporting many services of one id resolve in time", async () => {
      const count = 600;
      const each = (line: (i: number) => string) =>
        Array.from({ length: count }, (_, i) => line(i)).join("");
      const files: Record<string, string> = {
        "lib.krs": each((i) => `service A { domain D${i} {} }\n`),
        "parts.krs": each((i) => `import { A.D${i} } from "./lib.krs"\n`),
        "index.krs": each((i) => `import "./x${i}.krs"\n`),
      };
      for (let i = 0; i < count; i++) files[`x${i}.krs`] = `import "./parts.krs"\n`;
      const { krsFile } = await project(files);
      expect(krsFile.services).toHaveLength(count);
    });

    // About 0.1 s: every `fN` passes on the one `S.d`. Comparing what each stands
    // for with all the others, for every arrival, took a minute.
    it("services without content that each pass one part on resolve in time", async () => {
      const count = 100;
      const each = (line: (i: number) => string) =>
        Array.from({ length: count }, (_, i) => line(i)).join("");
      const passOn = (from: string) => `import { S.d } from "./${from}.krs"\nservice S {}\n`;
      const files: Record<string, string> = {
        "c0.krs": `service S {\n  domain d {}\n}\n`,
        "b0.krs": each((i) => `import "./f${i}.krs"\n`),
        "index.krs": `import "./b${count}.krs"\n`,
      };
      for (let i = 0; i < count; i++) {
        files[`c${i + 1}.krs`] = passOn(`c${i}`);
        files[`f${i}.krs`] = passOn(`c${count}`);
        files[`b${i + 1}.krs`] = `import "./b${i}.krs"\n`;
      }
      const { krsFile, parts } = await project(files);
      expect(parts(krsFile.services)).toEqual(["S: d"]);
    });

    // Filling a place writes into this file's own block, like every other merge.
    it("filling a place leaves the file that made it alone (TPL-3847)", async () => {
      const { krsFile, parts, codes } = await project({
        "index.krs": `import { U } from "./y.krs"\nimport "./x.krs"\n`,
        "y.krs": `import "./x.krs"\nimport "./lib.krs"\nsystem U {}\n`,
        "x.krs": `import { S.Api.Order } from "./lib.krs"\n`,
        "lib.krs": `system S {\n  service Api {\n    domain Order {}\n    domain Catalog {}\n  }\n}\n`,
      });
      const s = krsFile.systems.find((n) => n.id === "S");
      expect(parts(s?.children ?? [])).toEqual(["Api: Order"]);
      expect(codes).toEqual([]);
    });
  });

  // #4048 slice B (#4045): `service Api {}` says "defined elsewhere" (ADR-412).
  describe("a service declared without content is no declaration to collide with (#4045)", () => {
    const project = async (files: Record<string, string>) => {
      for (const [name, source] of Object.entries(files)) await fs.writeFile(`/p/${name}`, source);
      const { krsFile, diagnostics } = await resolver.resolve("/p/index.krs");
      return {
        krsFile,
        /** The children of `Api`, in every place it is drawn; one outside a system says so. */
        apis: [
          ...krsFile.systems.flatMap((s) => s.children.map((n) => [n, []] as const)),
          ...krsFile.services.map((n) => [n, ["(top level)"]] as const),
        ]
          .filter(([n]) => n.id === "Api")
          .map(([n, place]) => [...place, ...n.children.map((c) => c.id).sort()]),
        api: krsFile.systems[0]?.children.find((c) => c.id === "Api") ?? krsFile.services[0],
        diagnostics,
        codes: diagnostics.map((d) => d.code).filter((c) => c !== "service-outside-system"),
      };
    };
    const names = `system S {\n  service Api {}\n}\n`;
    const lib = `system S {\n  service Api {\n    domain Order {}\n    domain Catalog {}\n  }\n}\n`;
    const definition = `service Api {\n  domain Order {}\n}\n`;
    const parts = `system S {\n  service Api {\n    domain Stock {}\n  }\n}\n`;
    const orders = (...lines: string[]) => [
      ["as listed", lines.join("")] as const,
      ["reversed", [...lines].reverse().join("")] as const,
    ];

    it.each(
      orders(`import { S.Api.Stock } from "./parts.krs"\n`, `import { Api } from "./api.krs"\n`),
    )("completing a service keeps the part a path import added to it, %s", async (_name, index) => {
      const { apis, codes } = await project({
        "index.krs": `import "./names.krs"\n${index}`,
        "names.krs": names,
        "parts.krs": parts,
        "api.krs": definition,
      });
      expect(apis).toEqual([["Order", "Stock"]]);
      expect(codes).toEqual([]);
    });

    it.each(orders(`import "./x.krs"\n`, `import { Api } from "./api.krs"\n`))(
      "completing a service keeps the part another file passed on, %s",
      async (_name, index) => {
        const { apis, codes } = await project({
          "index.krs": index + names,
          "x.krs": `import { S.Api.Stock } from "./parts.krs"\n`,
          "parts.krs": parts,
          "api.krs": definition,
        });
        expect(apis).toEqual([["Order", "Stock"]]);
        expect(codes).toEqual([]);
      },
    );

    it("only the part that collides with the definition is reported", async () => {
      const { apis, diagnostics } = await project({
        "index.krs": `import { S.Api.Order } from "./lib.krs"\nimport { S.Api.Stock } from "./parts.krs"\nimport { Api } from "./api.krs"\n${names}`,
        "lib.krs": lib,
        "parts.krs": parts,
        "api.krs": `service Api {\n  domain Order {}\n  domain Pay {}\n}\n`,
      });
      expect(apis).toEqual([["Order", "Pay", "Stock"]]);
      expect(diagnostics.map((d) => [d.code, d.params, d.loc?.file])).toEqual([
        ["duplicate-node-id-parent", { nodeId: "Order" }, "/p/api.krs"],
      ]);
    });

    it.each([
      ["by path", `import { S.Api } from "./lib.krs"\n`],
      ["by its id", `import { Api } from "./lib.krs"\n`],
      ["with its system", `import { S } from "./lib.krs"\n`],
      ["with its file", `import "./lib.krs"\n`],
    ])("the same service in another file's system fills it, named %s", async (_name, index) => {
      const { apis, codes } = await project({ "index.krs": index + names, "lib.krs": lib });
      expect(apis).toEqual([["Catalog", "Order"]]);
      expect(codes).toEqual([]);
    });

    it("two of them in two files are one", async () => {
      const { apis, codes } = await project({
        "index.krs": `import "./one.krs"\nimport "./two.krs"\n`,
        "one.krs": names,
        "two.krs": names,
      });
      expect(apis).toEqual([[]]);
      expect(codes).toEqual([]);
    });

    it("a top-level definition fills a top-level one", async () => {
      const { apis, codes } = await project({
        "index.krs": `import { Api } from "./api.krs"\nservice Api {}\n`,
        "api.krs": definition,
      });
      expect(apis).toEqual([["(top level)", "Order"]]);
      expect(codes).toEqual([]);
    });

    it.each(orders(`import "./a.krs"\n`, `import "./x.krs"\n`))(
      "a file that takes a part from one place and names the service from another, %s",
      async (_name, index) => {
        const { apis, codes } = await project({
          "index.krs": index,
          "a.krs": lib,
          "x.krs": `import { S.Api.Order } from "./a.krs"\nimport { S.Api } from "./names.krs"\n`,
          "names.krs": names,
        });
        expect(apis).toEqual([["Catalog", "Order"]]);
        expect(codes).toEqual([]);
      },
    );

    // The migration model (ADR-927): the definition goes to the system that asks
    // for it, not to one that collected a part of its own.
    it("a system that only has a part of the service is left as it is", async () => {
      const { krsFile, codes } = await project({
        "index.krs": `import { Legacy.Api.Order } from "./legacy.krs"\nimport { Api } from "./api.krs"\nsystem New {\n  service Api {}\n}\n`,
        "legacy.krs": `system Legacy {\n  service Api {\n    domain Order {}\n  }\n}\n`,
        "api.krs": `service Api {\n  domain Order {}\n  domain Pay {}\n}\n`,
      });
      expect(
        krsFile.systems.map((s) => [s.id, s.children[0].children.map((c) => c.id).join(" ")]),
      ).toEqual([
        ["New", "Order Pay"],
        ["Legacy", "Order"],
      ]);
      expect(codes).toEqual(["node-id-multiple-locations"]);
    });

    it("a system with only a part of the service takes the definition when no other asks", async () => {
      const { apis, codes } = await project({
        "index.krs": `import { S.Api.Stock } from "./parts.krs"\nimport { Api } from "./api.krs"\n`,
        "parts.krs": parts,
        "api.krs": definition,
      });
      expect(apis).toEqual([["Order", "Stock"]]);
      expect(codes).toEqual([]);
    });

    it("a part takes the definition also where another system has content of its own", async () => {
      const { krsFile } = await project({
        "index.krs": `import { New.Api.Stock } from "./parts.krs"\nimport { Api } from "./api.krs"\nsystem Legacy {\n  service Api {\n    domain Old {}\n  }\n}\n`,
        "parts.krs": parts.replace("system S", "system New"),
        "api.krs": definition,
      });
      const added = krsFile.systems.find((s) => s.id === "New")?.children[0];
      expect(added?.children.map((c) => c.id)).toEqual(["Stock", "Order"]);
    });

    it.each([
      ...orders(`import "./names.krs"\n`, `import "./lib.krs"\n`),
      ["completed", `import "./names.krs"\nimport { Api } from "./def.krs"\n`] as const,
    ])("its tags and annotations stay, the rest is the definition's, %s", async (_n, index) => {
      const says = `service Api [internal] @experimental {\n    label "Lib"\n    facets pci\n    domain Order {}\n  }\n`;
      const { api, codes } = await project({
        "index.krs": `${index}facet pii {}\nfacet pci {}\n`,
        "names.krs": `system S {\n  service Api [external] @deprecated(until: "2027") {\n    label "Mine"\n    facets pii\n  }\n}\n`,
        "lib.krs": `system S {\n  ${says}}\n`,
        "def.krs": says,
      });
      expect(api).toMatchObject({
        label: "Lib",
        tags: ["external"],
        annotations: ["deprecated"],
        annotationParams: { deprecated: { until: "2027" } },
      });
      expect([...(api.facets ?? [])].sort()).toEqual(["pci", "pii"]);
      expect(codes).toEqual([]);
    });

    it.each(orders(`import "./names.krs"\n`, `import "./lib.krs"\n`))(
      "the definition's tags and annotations show where it has none, %s",
      async (_name, index) => {
        const { api } = await project({
          "index.krs": index,
          "names.krs": names,
          "lib.krs": `system S {\n  service Api [internal] @deprecated(until: "2027") {\n    domain Order {}\n  }\n}\n`,
        });
        expect(api).toMatchObject({
          tags: ["internal"],
          annotations: ["deprecated"],
          annotationParams: { deprecated: { until: "2027" } },
        });
      },
    );

    // An annotation without parameters must not keep those of the other side's.
    it("annotation parameters come from the side the annotations come from", async () => {
      const { api } = await project({
        "index.krs": `import "./lib.krs"\nsystem S {\n  service Api @deprecated\n}\n`,
        "lib.krs": `system S {\n  service Api @deprecated(until: "2027") {\n    domain Order {}\n  }\n}\n`,
      });
      expect(api.annotations).toEqual(["deprecated"]);
      expect(api.annotationParams).toBeUndefined();
    });

    it("the entry's own tags win over those of another file's", async () => {
      const { api } = await project({
        "index.krs": `import "./one.krs"\nimport "./lib.krs"\nsystem S {\n  service Api [mine]\n}\n`,
        "one.krs": `system S {\n  service Api [theirs]\n}\n`,
        "lib.krs": lib,
      });
      expect(api.tags).toEqual(["mine"]);
      expect(api.children).toHaveLength(2);
    });

    it("two that one definition completes in two files are one, with the first one's tags", async () => {
      const { apis, api, codes } = await project({
        "index.krs": `import "./b1.krs"\nimport "./b2.krs"\n`,
        "b1.krs": `import "./n1.krs"\nimport { Api } from "./api.krs"\n`,
        "b2.krs": `import "./n2.krs"\nimport { Api } from "./api.krs"\n`,
        "n1.krs": `system S {\n  service Api [external] { facets pii }\n}\nfacet pii {}\n`,
        "n2.krs": `system S {\n  service Api [internal] { facets pci }\n}\nfacet pci {}\n`,
        "api.krs": definition,
      });
      expect(apis).toEqual([["Order"]]);
      expect(api.tags).toEqual(["external"]);
      expect(api.facets).toEqual(["pii", "pci"]);
      expect(codes).toEqual([]);
    });

    it("two definitions of it, each put in by another file, collide", async () => {
      const { apis, codes } = await project({
        "index.krs": `import "./x.krs"\nimport { S.Api } from "./y.krs"\n`,
        "x.krs": `import "./names.krs"\nimport { Api } from "./api.krs"\n`,
        "y.krs": `import "./names.krs"\nimport { Api } from "./other.krs"\n`,
        "names.krs": names,
        "api.krs": definition,
        "other.krs": `service Api {\n  domain Pay {}\n}\n`,
      });
      expect(apis).toEqual([["Order"]]);
      expect(codes).toEqual(["duplicate-node-in-system"]);
    });

    it.each(orders(`import { S.Api.Stock } from "./parts.krs"\n`, `import "./names.krs"\n`))(
      "its tags are shown, not those of the file of a part, whose label is the definition's (#3720), %s",
      async (_name, index) => {
        const { apis, api } = await project({
          "index.krs": index,
          "names.krs": `system S {\n  service Api [mine] { label "Mine" }\n}\n`,
          "parts.krs": `system S {\n  service Api [theirs] {\n    label "Theirs"\n    domain Stock {}\n  }\n}\n`,
        });
        expect(apis).toEqual([["Stock"]]);
        expect(api).toMatchObject({ label: "Theirs", tags: ["mine"] });
      },
    );

    it("the first of three that has tags keeps them", async () => {
      const tagged = (tags: string) => `system S {\n  service Api ${tags} {}\n}\n`;
      const { api, codes } = await project({
        "index.krs": `import "./a.krs"\nimport "./b.krs"\n${names}`,
        "a.krs": tagged("[external]"),
        "b.krs": tagged("[internal]"),
      });
      expect(api.tags).toEqual(["external"]);
      expect(codes).toEqual([]);
    });

    // A part of a service is drawn with the service's facets, also where those
    // came from two declarations in the file the path names (or in one it imports).
    it.each([
      ["directly", `import { S.Api.Order } from "./x.krs"\n`],
      ["through another file", `import { S.Api.Order } from "./y.krs"\n`],
      ["twice", `import "./y.krs"\nimport { S.Api.Order } from "./x.krs"\nsystem S {}\n`],
    ])("a part brings the facets of a service without content too, %s", async (_name, index) => {
      const { api, codes } = await project({
        "index.krs": `${index}facet pii {}\nfacet pci {}\n`,
        "y.krs": `import { S.Api.Order } from "./x.krs"\n`,
        "x.krs": `import "./names.krs"\nimport "./lib.krs"\n`,
        "names.krs": `system S {\n  service Api { facets pii }\n}\n`,
        "lib.krs": `system S {\n  service Api {\n    facets pci\n    domain Order {}\n    domain Pay {}\n  }\n}\n`,
      });
      expect(api.children.map((c) => c.id)).toEqual(["Order"]);
      expect(api.facets).toEqual(["pii", "pci"]);
      expect(codes).toEqual([]);
    });

    // One long list times every system of every file is gigabytes for a few KB.
    it("facets are put together for the file that is shown only", async () => {
      const { api } = await project({
        "index.krs": `import "./x.krs"\nfacet pii {}\nfacet pci {}\n`,
        "x.krs": `import "./names.krs"\nimport { Api } from "./api.krs"\n`,
        "names.krs": `system S {\n  service Api { facets pii }\n}\n`,
        "api.krs": `service Api {\n  facets pci\n  domain Order {}\n}\n`,
      });
      expect(api.facets).toEqual(["pii", "pci"]);
      const imported = resolver["resolvedCache"].get("/p/x.krs");
      expect(imported?.systems[0].children[0].facets).toEqual(["pci"]);
    });

    // Each repeat used to wrap the record of the one before: 1 GB for 11 KB.
    it("naming a service again does not add to what is kept of it", async () => {
      const kept = async (times: number) => {
        const { api } = await project({
          "index.krs": `import { ${Array(times).fill("Api").join(", ")} } from "./two.krs"\n${names}`,
          "two.krs": `service Api { domain A {} }\nservice Api {}\nservice Api { domain B {} }\nservice Api {}\n`,
        });
        const records = new Set([resolver["arrival"]["blocks"].namingOf(api)]);
        for (const record of records) for (const part of record?.from ?? []) records.add(part);
        return records.size;
      };
      expect(await kept(20)).toBe(await kept(2));
    });

    // Each of them used to be looked for in every copy of the service: 12 s for 94 KB.
    it("how many of them there are does not matter to a search through the copies", async () => {
      const searches = async (count: number) => {
        const includes = vi.spyOn(BlockOwnership.prototype, "includes");
        const own = (n: number) => `system S {\n  service Api { facets f${n} }\n}\n`;
        const { api } = await project({
          "index.krs": `import "./x.krs"\nimport "./one.krs"\nimport "./many.krs"\n`,
          "x.krs": `import "./two.krs"\nimport "./many.krs"\n`,
          "one.krs": own(1),
          "two.krs": own(2),
          "many.krs": `system S {\n${"  service Api { facets f3 }\n".repeat(count)}}\n`,
        });
        expect(api.facets).toEqual(["f2", "f3", "f1"]);
        const calls = includes.mock.calls.length;
        includes.mockRestore();
        return calls;
      };
      expect(await searches(30)).toBe(await searches(1));
    });

    it("several of them in one file say together what each of them says", async () => {
      const { krsFile, api } = await project({
        "index.krs": `import { Api } from "./three.krs"\n${names}facet pii {}\nfacet pci {}\n`,
        "three.krs": `service Api { facets pii }\nservice Api [external] @deprecated {}\nservice Api [internal] { facets pci }\n`,
      });
      expect(krsFile.services).toEqual([]);
      expect(api).toMatchObject({ tags: ["external"], annotations: ["deprecated"] });
      expect(api.facets).toEqual(["pii", "pci"]);
      const imported = resolver["resolvedCache"].get("/p/three.krs");
      expect(imported?.services.map((s) => [s.tags, s.facets])).toEqual([
        [[], ["pii"]],
        [["external"], undefined],
        [["internal"], ["pci"]],
      ]);
    });

    // The service two systems point at is one object. A copy in each would read
    // as two services with one id.
    it("a declaration that arrives again leaves the service where it is", async () => {
      const { krsFile, diagnostics } = await project({
        "index.krs": `import { Api } from "./def.krs"\nimport { Api } from "./names.krs"\nsystem S {\n  client W {}\n  W -> Api\n}\nsystem T {\n  client V {}\n  V -> Api\n}\n`,
        "def.krs": `import { Api } from "./names.krs"\nservice Api {\n  domain Order {}\n}\n`,
        "names.krs": `service Api [external] {}\n`,
      });
      const [s, t] = krsFile.systems.map((system) => system.children.find((c) => c.id === "Api"));
      expect(s?.tags).toEqual(["external"]);
      expect(t).toBe(s);
      expect(diagnostics.map((d) => d.code)).not.toContain("node-id-multiple-locations");
    });

    // And where it does say something new, each system gets a copy of one declaration.
    describe("a service two systems point at is one declaration, in either order", () => {
      const consumers = `system S {\n  client W {}\n  W -> Api\n}\nsystem T {\n  client V {}\n  V -> Api\n}\n`;
      const one = `import { Api } from "./api.krs"\n`;
      const other = `import { Api } from "./other.krs"\n`;

      it.each([
        ["definition first", "service Api {}", one + other],
        ["definition last", "service Api {}", other + one],
        ["definition first, with a tag", "service Api [external] {}", one + other],
        ["definition last, with a tag", "service Api [external] {}", other + one],
      ])("%s", async (_name, declaration, imports) => {
        const { apis, codes } = await project({
          "index.krs": imports + consumers,
          "api.krs": definition,
          "other.krs": `${declaration}\n`,
        });
        expect(apis).toEqual([["Order"], ["Order"]]);
        expect(codes).toEqual([]);
      });
    });

    it("a service two systems each declare stays two, also when one file completes both", async () => {
      const { apis, codes } = await project({
        "index.krs": `import { Api } from "./api.krs"\n${names}system T {\n  service Api {}\n}\n`,
        "api.krs": definition,
      });
      expect(apis).toEqual([["Order"], ["Order"]]);
      expect(codes).toEqual(["node-id-multiple-locations"]);
    });

    it("two without content that one file writes at the top level are two", async () => {
      const { apis, codes } = await project({ "index.krs": `service Api {}\nservice Api {}\n` });
      expect(apis).toEqual([["(top level)"], ["(top level)"]]);
      expect(codes).toContain("node-id-multiple-locations");
    });

    it("two at the top level with parts of two declarations are two, also where they share one without content", async () => {
      const { apis, codes } = await project({
        "index.krs": `import "./x.krs"\nimport "./y.krs"\n`,
        "x.krs": `import { Api } from "./e.krs"\nimport { Api.Bill } from "./a.krs"\n`,
        "y.krs": `import { Api } from "./e.krs"\nimport { Api.Tax } from "./b.krs"\n`,
        "e.krs": `service Api {}\n`,
        "a.krs": `service Api {\n  domain Bill {}\n}\n`,
        "b.krs": `service Api {\n  domain Tax {}\n}\n`,
      });
      expect(apis).toEqual([
        ["(top level)", "Bill"],
        ["(top level)", "Tax"],
      ]);
      expect(codes).toEqual(["node-id-multiple-locations"]);
    });

    it.each(
      orders(`import { S.Api.Bill } from "./a.krs"\n`, `import { T.Api.Tax } from "./b.krs"\n`),
    )("two in two systems with parts of two declarations are two, %s", async (_name, index) => {
      const { apis, codes } = await project({
        "index.krs": `import { Api } from "./e.krs"\n${index}system S {\n  client W {}\n  W -> Api\n}\nsystem T {\n  client V {}\n  V -> Api\n}\n`,
        "e.krs": `service Api {}\n`,
        "a.krs": `system S {\n  service Api {\n    domain Bill {}\n  }\n}\n`,
        "b.krs": `system T {\n  service Api {\n    domain Tax {}\n  }\n}\n`,
      });
      expect(apis).toEqual([["Bill"], ["Tax"]]);
      expect(codes).toEqual(["node-id-multiple-locations"]);
    });

    // Which of them arrived first used to decide it.
    describe("the order of two imports does not decide whether there is a warning", () => {
      const uses = (...ids: string[]) =>
        ids.map((id) => `system ${id} {\n  client W${id} {}\n  W${id} -> Api\n}\n`).join("");
      const files = {
        "a.krs": `service Api {}\n`,
        "b.krs": `service Api {}\n`,
        "d.krs": definition,
        "p.krs": `service Api {\n  domain P {}\n  domain Q {}\n}\n`,
        "s.krs": `system S {\n  service Api {\n    domain Z {}\n  }\n}\n`,
        "part.krs": `import { Api.P } from "./p.krs"\nimport "./a.krs"\n`,
        "used.krs": `import { Api } from "./d.krs"\n${uses("S")}`,
        "both.krs": `import { Api } from "./part.krs"\n${uses("S", "T")}`,
      };
      const named = (file: string) => `import { Api } from "./${file}.krs"\n`;

      it.each([
        ["two declarations without content", [named("a"), named("b")], "S", []],
        ["a definition another file uses too", [named("a"), `import "./used.krs"\n`], "T", []],
        ["a part both systems have", [named("part"), named("a")], "ST", []],
        [
          "a part only one system has",
          [`import "./both.krs"\n`, `import { S.Api.Z } from "./s.krs"\n`],
          "",
          ["node-id-multiple-locations"],
        ],
      ])("%s", async (_name, imports, systems, expected) => {
        const first = systems === "S" ? `import "./a.krs"\n` : systems === "T" ? named("d") : "";
        for (const [, index] of orders(...imports)) {
          const entry = `${first}${index}${uses(...systems)}`;
          expect((await project({ ...files, "index.krs": entry })).codes).toEqual(expected);
        }
      });
    });

    it.each(orders(`import "./extra.krs"\n`, `import "./common.krs"\n`))(
      "a collision is reported whichever declaration without content came first, %s",
      async (_n, both) => {
        const { apis, codes } = await project({
          "index.krs": `import "./x.krs"\nimport { S.Api } from "./y.krs"\n`,
          "x.krs": `${both}import { Api } from "./api.krs"\n`,
          "y.krs": `import "./common.krs"\nimport { Api } from "./other.krs"\n`,
          "extra.krs": names,
          "common.krs": names,
          "api.krs": definition,
          "other.krs": `service Api {\n  domain Pay {}\n}\n`,
        });
        expect(apis).toEqual([["Order"]]);
        expect(codes).toEqual(["duplicate-node-in-system"]);
      },
    );

    it.each(orders(`import "./mid.krs"\n`, `import { Api } from "./api.krs"\n`))(
      "a system with parts does not ask for the definition because a top-level service joined them, %s",
      async (_n, index) => {
        const { krsFile } = await project({
          "index.krs": `${index}${names}`,
          "mid.krs": `import { Legacy.Api.Stock } from "./legacy.krs"\nimport { Api } from "./names.krs"\n`,
          "legacy.krs": `system Legacy {\n  service Api {\n    domain Stock {}\n  }\n}\n`,
          "names.krs": `service Api {}\n`,
          "api.krs": definition,
        });
        const children = krsFile.systems.map((s) => [
          s.id,
          ...s.children.flatMap((n) => n.children.map((c) => c.id)),
        ]);
        expect(children.sort()).toEqual([
          ["Legacy", "Stock"],
          ["S", "Order"],
        ]);
      },
    );

    it.each(orders(`import "./other.krs"\n`, `import "./api.krs"\n`))(
      "a copy of a top-level service counts with it, wherever that one is listed, %s",
      async (_n, both) => {
        const { codes } = await project({
          "index.krs": `${both}import "./uses.krs"\n`,
          "other.krs": `service Api {\n  domain Pay {}\n}\n`,
          "api.krs": definition,
          "tagged.krs": `service Api [x] {}\n`,
          "uses.krs": `import { Api } from "./api.krs"\nimport { Api } from "./tagged.krs"\nsystem S {\n  client W {}\n  W -> Api\n}\n`,
        });
        expect(codes).toEqual(["node-id-multiple-locations"]);
      },
    );

    // The system that writes the service itself has a declaration of its own.
    it.each([
      ["T", "migration_target", "T"],
      ["S", "migration_target", "S"],
      ["S", "deprecated", "T"],
      ["T", "deprecated", "S"],
    ])("a copy in %s that became @%s leaves the id to %s", async (system, annotation, winner) => {
      const { krsFile, codes } = await project({
        "index.krs": `import { Api } from "./api.krs"\nimport { Api } from "./n.krs"\nimport { ${system}.Api } from "./t.krs"\nsystem S {\n  client W {}\n  W -> Api\n}\nsystem T {\n  client V {}\n  V -> Api\n}\n`,
        "api.krs": definition,
        "n.krs": `service Api {}\n`,
        "t.krs": `system ${system} {\n  service Api @${annotation} {}\n}\n`,
      });
      expect(krsFile.nodePathIndex.get("Api")).toEqual([winner, "Api"]);
      expect(krsFile.nodePathRanking.get("Api")).toHaveLength(2);
      expect(codes).toEqual(["node-id-multiple-locations"]);
    });

    it("a domain of a definition two systems share is found under the better one", async () => {
      const { krsFile } = await project({
        "index.krs": `import { Api } from "./api.krs"\nsystem Legacy {\n  service Api @deprecated {}\n}\nsystem Next {\n  service Api @migration_target {}\n}\n`,
        "api.krs": definition,
      });
      expect(krsFile.nodePathIndex.get("Order")).toEqual(["Next", "Api", "Order"]);
    });

    // In pairs, a service with 2000 domains of one id in 1000 systems took over 60 s.
    it("the number of nodes with one id does not multiply the work for the path index", async () => {
      const keys = vi.spyOn(BlockOwnership.prototype, "declarationKey");
      await project({
        "index.krs": Array.from({ length: 40 }, (_, i) => `system S${i} { service Api {} }\n`).join(
          "",
        ),
      });
      expect(keys).toHaveBeenCalledTimes(40);
      keys.mockRestore();
    });

    it("facets are listed as they arrived", async () => {
      const { api } = await project({
        "index.krs": `import { Api } from "./two.krs"\nimport { Api } from "./one.krs"\n${names}facet a {}\nfacet b {}\nfacet c {}\n`,
        "two.krs": `service Api { facets a }\nservice Api { facets b }\n`,
        "one.krs": `service Api { facets c }\n`,
      });
      expect(api.facets).toEqual(["a", "b", "c"]);
    });

    // One list behind every copy: copying it into each system of each file, or
    // going through it when two copies meet, took 4 s for 35 KB of input.
    it("systems that only name a service share the children of its definition", async () => {
      const complete = `import "./two.krs"\nimport { Api } from "./api.krs"\n`;
      const { krsFile } = await project({
        "index.krs": `import "./x.krs"\nimport "./y.krs"\nimport "./two.krs"\n`,
        "x.krs": complete,
        "y.krs": complete,
        "two.krs": `${names}system T {\n  service Api {}\n}\n`,
        "api.krs": definition,
      });
      const [s, t] = krsFile.systems.map((system) => system.children[0].children);
      expect(s.map((c) => c.id)).toEqual(["Order"]);
      expect(t).toBe(s);
    });

    it("completing it leaves the definition, and the file that names it, alone (TPL-3847)", async () => {
      const { krsFile } = await project({
        "index.krs": `import { D } from "./x.krs"\nimport "./names.krs"\nimport "./api.krs"\n`,
        "x.krs": `import "./names.krs"\nimport { Api } from "./api.krs"\nimport { S.Api.Stock } from "./parts.krs"\ndomain D {}\nsystem D {}\n`,
        "names.krs": `system S {\n  service Api [external] { facets pii }\n}\nfacet pii {}\n`,
        "parts.krs": parts,
        "api.krs": definition,
      });
      const s = krsFile.systems.find((n) => n.id === "S");
      expect(s?.children).toMatchObject([{ id: "Api", children: [], facets: ["pii"] }]);
      expect(krsFile.services).toMatchObject([
        { id: "Api", tags: [], children: [{ id: "Order" }] },
      ]);
      expect(krsFile.services[0].facets).toBeUndefined();
    });
  });
});
