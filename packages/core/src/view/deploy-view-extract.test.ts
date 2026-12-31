import { describe, it, expect } from "vitest";
import { extractDeployView } from "./deploy-view-extract.js";
import { withUnassignedSystem } from "./unassigned-system.js";
import { Parser } from "../parser/parser.js";
import type { DeployBlock, SystemNode } from "../types/ast.js";

const LOC = { start: { line: 1, column: 0, offset: 0 }, end: { line: 1, column: 0, offset: 0 } };

function makeSystem(edges: { from: string; to: string; label?: string }[] = []): SystemNode {
  return {
    kind: "system",
    id: "EC",
    label: "EC",
    tags: [],
    annotations: [],
    properties: { links: [] },
    children: [
      {
        kind: "service",
        id: "ECommerce",
        label: "ECサイト",
        tags: [],
        annotations: [],
        properties: { links: [] },
        children: [],
        edges: [],
        loc: LOC,
      },
      {
        kind: "service",
        id: "Payment",
        label: "決済サービス",
        tags: [],
        annotations: [],
        properties: { links: [] },
        children: [],
        edges: [],
        loc: LOC,
      },
    ],
    edges: edges.map((e) => ({
      from: e.from,
      to: e.to,
      label: e.label,
      kind: "sync" as const,
      tags: [],
      loc: LOC,
    })),
    loc: LOC,
  };
}

function makeDeployBlock(
  nodes: Array<{
    kind: "oci" | "jar" | "war" | "lambda" | "function" | "assets" | "job" | "artifact";
    id: string;
    label?: string;
    realizes?: string | string[];
    runtime?: string;
  }>,
  opts: { id?: string; label?: string } = {},
): DeployBlock {
  return {
    id: opts.id ?? "Production",
    label: "label" in opts ? opts.label : "本番環境",
    nodes: nodes.map((n) => ({
      kind: n.kind,
      id: n.id,
      label: n.label,
      properties: {
        realizes:
          n.realizes === undefined
            ? undefined
            : (Array.isArray(n.realizes) ? n.realizes : [n.realizes]).map((ref) => ({
                // Fixture takes joined refs; split into path segments (#2088).
                path: ref.split("."),
                loc: LOC,
              })),
        runtime: n.runtime,
      },
      loc: LOC,
    })),
    loc: LOC,
  };
}

describe("extractDeployView", () => {
  it("returns empty slice when deploys is empty", () => {
    const result = extractDeployView([], []);
    expect(result.containers).toHaveLength(0);
    expect(result.unclassifiedUnits).toHaveLength(0);
    expect(result.ghostEdges).toHaveLength(0);
    expect(result.deployLabel).toBe("");
  });

  it("groups units by realizes service", () => {
    const deploy = makeDeployBlock([
      { kind: "oci", id: "order-api", realizes: "ECommerce" },
      { kind: "oci", id: "order-worker", realizes: "ECommerce" },
      { kind: "oci", id: "payment-svc", realizes: "Payment" },
    ]);
    const result = extractDeployView([deploy], [makeSystem()]);

    expect(result.containers).toHaveLength(2);
    const ecommerce = result.containers.find((c) => c.serviceId === "ECommerce")!;
    expect(ecommerce).toBeDefined();
    expect(ecommerce.serviceLabel).toBe("ECサイト");
    expect(ecommerce.units).toHaveLength(2);

    const payment = result.containers.find((c) => c.serviceId === "Payment")!;
    expect(payment.units).toHaveLength(1);
  });

  it("collects units without realizes into unclassifiedUnits", () => {
    const deploy = makeDeployBlock([
      { kind: "oci", id: "order-api", realizes: "ECommerce" },
      { kind: "job", id: "migration" },
    ]);
    const result = extractDeployView([deploy], [makeSystem()]);

    expect(result.containers).toHaveLength(1);
    expect(result.unclassifiedUnits).toHaveLength(1);
    expect(result.unclassifiedUnits[0].id).toBe("migration");
  });

  it("derives ghost edges from system edges between realized services", () => {
    const deploy = makeDeployBlock([
      { kind: "oci", id: "order-api", realizes: "ECommerce" },
      { kind: "oci", id: "payment-svc", realizes: "Payment" },
    ]);
    const system = makeSystem([{ from: "ECommerce", to: "Payment", label: "決済する" }]);
    const result = extractDeployView([deploy], [system]);

    expect(result.ghostEdges).toHaveLength(1);
    expect(result.ghostEdges[0].from).toBe("ECommerce");
    expect(result.ghostEdges[0].to).toBe("Payment");
    expect(result.ghostEdges[0].label).toBe("決済する");
  });

  it("omits system edges where one side is not realized", () => {
    const deploy = makeDeployBlock([
      { kind: "oci", id: "order-api", realizes: "ECommerce" },
      // Payment is NOT in deploy
    ]);
    const system = makeSystem([{ from: "ECommerce", to: "Payment" }]);
    const result = extractDeployView([deploy], [system]);

    expect(result.ghostEdges).toHaveLength(0);
  });

  it("places a unit in multiple containers when it realizes multiple services", () => {
    const deploy = makeDeployBlock([
      { kind: "oci", id: "monolith", realizes: ["ECommerce", "Payment"] },
      { kind: "oci", id: "payment-svc", realizes: "Payment" },
    ]);
    const result = extractDeployView([deploy], [makeSystem()]);

    expect(result.containers).toHaveLength(2);
    const ecommerce = result.containers.find((c) => c.serviceId === "ECommerce")!;
    expect(ecommerce.units).toHaveLength(1);
    expect(ecommerce.units[0].id).toBe("monolith");

    const payment = result.containers.find((c) => c.serviceId === "Payment")!;
    expect(payment.units).toHaveLength(2);
    expect(payment.units.map((u) => u.id)).toContain("monolith");
    expect(payment.units.map((u) => u.id)).toContain("payment-svc");
  });

  it("falls back to serviceId as label when service is not in system", () => {
    const deploy = makeDeployBlock([
      { kind: "oci", id: "unknown-svc", realizes: "UnknownService" },
    ]);
    const result = extractDeployView([deploy], [makeSystem()]);

    expect(result.containers[0].serviceLabel).toBe("UnknownService");
  });

  it("resolves the container label from a synthesized Unassigned system's children (#1260)", () => {
    // `withUnassignedSystem(krsFile)` wraps top-level (orphan) services in a
    // synthetic "__unassigned__" pseudo-system. extractDeployView must read
    // those children so a `realizes` pointing at an orphan service gets the
    // declared label, not the bare id. Distinct from the "not in system" case
    // above: there the target is undeclared everywhere; here it is declared,
    // just at the top level.
    const unassigned: SystemNode = {
      kind: "system",
      id: "__unassigned__",
      label: "Unassigned",
      tags: [],
      annotations: [],
      properties: { links: [] },
      children: [
        {
          kind: "service",
          id: "OrderService",
          label: "注文サービス",
          tags: [],
          annotations: [],
          properties: { links: [] },
          children: [],
          edges: [],
          loc: LOC,
        },
      ],
      edges: [],
      loc: LOC,
    };
    const deploy = makeDeployBlock([{ kind: "oci", id: "order-app", realizes: "OrderService" }]);
    const result = extractDeployView([deploy], [makeSystem(), unassigned]);
    const container = result.containers.find((c) => c.serviceId === "OrderService");
    expect(container).toBeDefined();
    expect(container!.serviceLabel).toBe("注文サービス");
  });

  it("uses the deploy block label", () => {
    const deploy = makeDeployBlock([{ kind: "oci", id: "api", realizes: "ECommerce" }]);
    const result = extractDeployView([deploy], [makeSystem()]);
    expect(result.deployLabel).toBe("本番環境");
  });

  it("falls back to deploy block id when label is absent", () => {
    const deploy = makeDeployBlock([{ kind: "oci", id: "api", realizes: "ECommerce" }], {
      id: "Production",
      label: undefined,
    });
    const result = extractDeployView([deploy], [makeSystem()]);
    expect(result.deployLabel).toBe("Production");
  });

  describe("selectedId", () => {
    it("selects first block by default when no selectedId given (multiple blocks)", () => {
      const prod = makeDeployBlock([{ kind: "oci", id: "prod-api", realizes: "ECommerce" }], {
        id: "prod",
        label: "本番環境",
      });
      const staging = makeDeployBlock([{ kind: "oci", id: "staging-api", realizes: "ECommerce" }], {
        id: "staging",
        label: "ステージング",
      });
      const result = extractDeployView([prod, staging], [makeSystem()]);
      expect(result.deployLabel).toBe("本番環境");
      expect(result.containers[0].units[0].id).toBe("prod-api");
    });

    it("selects block by id when selectedId matches", () => {
      const prod = makeDeployBlock([{ kind: "oci", id: "prod-api", realizes: "ECommerce" }], {
        id: "prod",
        label: "本番環境",
      });
      const staging = makeDeployBlock([{ kind: "oci", id: "staging-api", realizes: "ECommerce" }], {
        id: "staging",
        label: "ステージング",
      });
      const result = extractDeployView([prod, staging], [makeSystem()], "staging");
      expect(result.deployLabel).toBe("ステージング");
      expect(result.containers[0].units[0].id).toBe("staging-api");
    });

    it("falls back to first block when selectedId not found", () => {
      const prod = makeDeployBlock([{ kind: "oci", id: "prod-api", realizes: "ECommerce" }], {
        id: "prod",
        label: "本番環境",
      });
      const result = extractDeployView([prod], [makeSystem()], "nonexistent");
      expect(result.deployLabel).toBe("本番環境");
      expect(result.containers[0].units[0].id).toBe("prod-api");
    });
  });

  describe("infra realize targets (store kind)", () => {
    it("forms a container for a `store` realizing a system-nested database, with the label resolved", () => {
      const krs = `
system EC {
  database OrderDB { label "注文DB" }
}
deploy Prod {
  store orderStore {
    type "Aurora PostgreSQL 15"
    realizes OrderDB
  }
}
`;
      const file = Parser.parse(krs).value;
      const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
      const container = slice.containers.find((c) => c.serviceId === "OrderDB");
      expect(container).toBeDefined();
      expect(container!.serviceLabel).toBe("注文DB");
      expect(container!.units.map((u) => u.id)).toEqual(["orderStore"]);
    });

    it("resolves the label of a top-level (unassigned) infra realize target", () => {
      const krs = `
database OrderDB { label "注文DB" }
deploy Prod {
  store orderStore {
    type "Aurora PostgreSQL 15"
    realizes OrderDB
  }
}
`;
      const file = Parser.parse(krs).value;
      const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
      const container = slice.containers.find((c) => c.serviceId === "OrderDB");
      expect(container).toBeDefined();
      expect(container!.serviceLabel).toBe("注文DB");
    });

    it("forms a container for a deploy unit realizing a client, with the label resolved (#1720)", () => {
      const krs = `
system EC {
  client Web [web] { label "Web PWA" }
}
deploy Prod {
  assets webBundle {
    realizes Web
  }
}
`;
      const file = Parser.parse(krs).value;
      const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
      const container = slice.containers.find((c) => c.serviceId === "Web");
      expect(container).toBeDefined();
      expect(container!.serviceLabel).toBe("Web PWA");
      expect(container!.units.map((u) => u.id)).toEqual(["webBundle"]);
    });

    it("emits a service→infra ghost edge when both the service and the store are realized (#1658)", () => {
      const krs = `
system EC {
  service ECommerce {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable
      }
    }
  }
  database OrderDB {
    table OrderTable {}
  }
}
deploy Prod {
  oci ecommerceApp {
    runtime "Node.js 20"
    realizes ECommerce
  }
  store orderStore {
    type "Aurora PostgreSQL 15"
    realizes OrderDB
  }
}
`;
      const file = Parser.parse(krs).value;
      const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
      const edge = slice.ghostEdges.find((e) => e.from === "ECommerce" && e.to === "OrderDB");
      expect(edge).toBeDefined();
    });

    it("emits the edge across scopes: service inside a system, infra at top level (#1658)", () => {
      // The canonical shared-infra pattern: OrderDB declared at the top level (a
      // dedicated infra file) and referenced by a service inside a `system`.
      const krs = `
database OrderDB { table OrderTable {} }
system EC {
  service ECommerce {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable
      }
    }
  }
}
deploy Prod {
  oci ecommerceApp {
    runtime "Node.js 20"
    realizes ECommerce
  }
  store orderStore {
    type "Aurora PostgreSQL 15"
    realizes OrderDB
  }
}
`;
      const file = Parser.parse(krs).value;
      const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
      const edge = slice.ghostEdges.find((e) => e.from === "ECommerce" && e.to === "OrderDB");
      expect(edge).toBeDefined();
    });

    describe("same-named service and infra in two systems (#2817)", () => {
      const TWO_SYSTEMS = `
system A {
  service Api { domain D { usecase U { resource Db.T } } }
  database Db { table T {} }
}
system B {
  service Api { domain D2 { usecase U2 { resource Db.T } } }
  database Db { table T {} }
}
`;
      const pairs = (krs: string): string[][] => {
        const file = Parser.parse(krs).value;
        return extractDeployView(file.deploys, withUnassignedSystem(file)).ghostEdges.map((e) => [
          e.from,
          e.to,
        ]);
      };

      it("draws each system's service→infra edge between its own containers", () => {
        const krs = `${TWO_SYSTEMS}
deploy prod {
  oci a1 { realizes A.Api }
  oci a2 { realizes B.Api }
  store d1 { realizes A.Db }
  store d2 { realizes B.Db }
}
`;
        expect(pairs(krs)).toEqual([
          ["A.Api", "A.Db"],
          ["B.Api", "B.Db"],
        ]);
      });

      it("does not attach a service to another system's store when its own is not deployed", () => {
        // B declares its own Db, so `B.Api` depends on `B.Db`, not on whichever
        // same-named store happens to be deployed.
        const krs = `${TWO_SYSTEMS}
deploy prod {
  oci a1 { realizes A.Api }
  oci a2 { realizes B.Api }
  store d1 { realizes A.Db }
}
`;
        expect(pairs(krs)).toEqual([["A.Api", "Db"]]);
      });

      it("connects a broadcast container to every system's store it depends on", () => {
        const krs = `${TWO_SYSTEMS}
deploy prod {
  oci api { realizes Api }
  store d1 { realizes A.Db }
  store d2 { realizes B.Db }
}
`;
        expect(pairs(krs)).toEqual([
          ["Api", "A.Db"],
          ["Api", "B.Db"],
        ]);
      });

      it("still reaches top-level shared infra from both systems", () => {
        const krs = `
database Db { table T {} }
system A {
  service Api { domain D { usecase U { resource Db.T } } }
}
system B {
  service Api { domain D2 { usecase U2 { resource Db.T } } }
}
deploy prod {
  oci a1 { realizes A.Api }
  oci a2 { realizes B.Api }
  store d { realizes Db }
}
`;
        expect(pairs(krs)).toEqual([
          ["A.Api", "Db"],
          ["B.Api", "Db"],
        ]);
      });

      it("reaches a store only another system declares when it is the only one by that id", () => {
        const krs = `
system A {
  service Api { domain D { usecase U { resource Db.T } } }
}
system B {
  database Db { table T {} }
}
deploy prod {
  oci a { realizes Api }
  store d { realizes Db }
}
`;
        expect(pairs(krs)).toEqual([["Api", "Db"]]);
      });

      it("does not guess between several systems' stores a service does not declare", () => {
        const krs = `
system A {
  service Api { domain D { usecase U { resource Db.T } } }
}
system B {
  database Db { table T {} }
}
system C {
  database Db { table T {} }
}
deploy prod {
  oci a { realizes Api }
  store d1 { realizes B.Db }
  store d2 { realizes C.Db }
}
`;
        expect(pairs(krs)).toEqual([]);
      });

      it("does not route a system edge to another system's same-named container", () => {
        const krs = `
system A {
  service Api { domain D { usecase U {} } }
  service Web { domain W { usecase V {} } }
  Api -> Web
}
system B {
  service Api { domain D2 { usecase U2 {} } }
  service Web { domain W2 { usecase V2 {} } }
}
deploy prod {
  oci a1 { realizes A.Api }
  oci a2 { realizes B.Api }
  oci w2 { realizes B.Web }
}
`;
        expect(pairs(krs)).toEqual([]);
      });
    });

    it("does not emit the service→infra edge when the depending service is not realized", () => {
      const krs = `
system EC {
  service ECommerce {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable
      }
    }
  }
  database OrderDB {
    table OrderTable {}
  }
}
deploy Prod {
  store orderStore {
    type "Aurora PostgreSQL 15"
    realizes OrderDB
  }
}
`;
      const file = Parser.parse(krs).value;
      const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
      // OrderDB is realized but ECommerce is not, so no ghost edge into the store.
      expect(slice.ghostEdges.filter((e) => e.to === "OrderDB")).toHaveLength(0);
    });
  });

  describe("job band classification (#1738)", () => {
    it("marks a container as kindBand job when every unit is a job", () => {
      const krs = `
system EC {
  service Feedback { domain F { usecase Loop {} } }
}
deploy Prod {
  job weeklyFeedback {
    schedule "0 0 * * 1"
    realizes Feedback
  }
  job dailyRetitle {
    schedule "0 3 * * *"
    realizes Feedback
  }
}
`;
      const file = Parser.parse(krs).value;
      const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
      const feedback = slice.containers.find((c) => c.serviceId === "Feedback")!;
      expect(feedback.kindBand).toBe("job");
    });

    it("does not mark a container that mixes a job with another kind", () => {
      const krs = `
system EC {
  service Api { domain A { usecase Serve {} } }
}
deploy Prod {
  oci apiServer {
    runtime "Node.js 20"
    realizes Api
  }
  job apiCron {
    schedule "0 0 * * *"
    realizes Api
  }
}
`;
      const file = Parser.parse(krs).value;
      const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
      const api = slice.containers.find((c) => c.serviceId === "Api")!;
      expect(api.kindBand).toBeUndefined();
    });

    it("does not mark a pure compute container", () => {
      const krs = `
system EC {
  service Api { domain A { usecase Serve {} } }
}
deploy Prod {
  oci apiServer {
    runtime "Node.js 20"
    realizes Api
  }
}
`;
      const file = Parser.parse(krs).value;
      const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
      const api = slice.containers.find((c) => c.serviceId === "Api")!;
      expect(api.kindBand).toBeUndefined();
    });
  });
});

describe("an edge written inside a service block (#4140)", () => {
  it.each([
    ["with its source", 'service A { A -> B "calls" }'],
    ["in the short form", 'service A { -> B "calls" }'],
  ])("joins the two containers, %s, as the system view draws it", (_name, serviceA) => {
    const file = Parser.parse(`
system S {
  ${serviceA}
  service B { domain D {} }
}
deploy prod {
  oci x { realizes A }
  oci y { realizes B }
}
`).value;
    const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
    expect(slice.ghostEdges).toMatchObject([{ from: "A", to: "B", label: "calls", kind: "sync" }]);
  });

  const ghostEdgesOf = (src: string) => {
    const file = Parser.parse(src).value;
    return extractDeployView(file.deploys, withUnassignedSystem(file)).ghostEdges;
  };

  it.each([
    ["inside the block", 'system S { service A { -> Sub "x" domain Sub {} } }'],
    ["at system scope", 'system S { service A { domain Sub {} } A -> Sub "x" }'],
  ])("leaves out an edge from a service to its own child written %s", (_name, s) => {
    const src = `${s}
system T { service Sub {} }
deploy prod {
  oci x { realizes A }
  oci y { realizes T.Sub }
}`;
    expect(ghostEdgesOf(src)).toEqual([]);
  });

  it.each([
    ["inside the block", "system S { service A { -> Db } }"],
    ["at system scope", "system S { service A {} A -> Db }"],
  ])("joins top-level infra the same way, written %s", (_name, s) => {
    const src = `database Db {}
${s}
deploy prod {
  oci x { realizes A }
  store y { type "Postgres" realizes Db }
}`;
    expect(ghostEdgesOf(src)).toMatchObject([{ from: "A", to: "Db", kind: "sync" }]);
  });

  it.each([
    [
      "a service of the same system",
      "system S { service A { domain Sub {} } service Sub {} A -> Sub }",
      "oci y { realizes Sub }",
      "Sub",
    ],
    [
      "top-level infra",
      "database Sub {}\nservice A { -> Sub domain Sub {} }",
      'store y { type "Postgres" realizes Sub }',
      "Sub",
    ],
  ])(
    "joins the node an edge settled on, %s, though the service has a domain of that id",
    (_name, model, unit, to) => {
      const src = `${model}
deploy prod {
  oci x { realizes A }
  ${unit}
}`;
      expect(ghostEdgesOf(src).map((e) => [e.from, e.to])).toEqual([["A", to]]);
    },
  );

  it("joins two top-level services when the edge is in a block (__unassigned__)", () => {
    const src = `service A { -> B "calls" }
service B {}
deploy prod {
  oci x { realizes A }
  oci y { realizes B }
}`;
    expect(ghostEdgesOf(src)).toMatchObject([{ from: "A", to: "B", label: "calls", kind: "sync" }]);
  });

  it("leaves out an edge in a block that does not start at the block", () => {
    const src = `system S {
  service A { B -> C }
  service B {}
  service C {}
}
deploy prod {
  oci y { realizes B }
  oci z { realizes C }
}`;
    expect(ghostEdgesOf(src)).toEqual([]);
  });
});

describe("qualified realizes narrows the container (#2549, PR #2579 review)", () => {
  const TWO_TENANTS = `
system TenantA {
  service Api { label "A's API" }
}
system TenantB {
  service Api { label "B's API" }
}
deploy prod {
  oci "a-unit" {
    realizes TenantA.Api
  }
  oci "b-unit" {
    realizes TenantB.Api
  }
}
`;

  it("keeps two same-named services in two containers, each with its own label", () => {
    const file = Parser.parse(TWO_TENANTS).value;
    const slice = extractDeployView(file.deploys, withUnassignedSystem(file));

    expect(slice.containers).toHaveLength(2);
    // Only a collision qualifies the id; the label follows the node the ref
    // resolved to, instead of whichever same-named node was walked last.
    expect(slice.containers.map((c) => [c.serviceId, c.serviceLabel])).toEqual([
      ["TenantA.Api", "A's API"],
      ["TenantB.Api", "B's API"],
    ]);
    expect(slice.containers.map((c) => c.units.map((u) => u.id))).toEqual([["a-unit"], ["b-unit"]]);
  });

  it("leaves an unqualified model's container ids exactly as they were", () => {
    const file = Parser.parse(`
system EC {
  service Api { label "API" }
  service Worker {}
  Api -> Worker "queues"
}
deploy prod {
  oci "api-unit" {
    realizes Api
  }
  job "worker-unit" {
    realizes EC.Worker
  }
}
`).value;
    const slice = extractDeployView(file.deploys, withUnassignedSystem(file));

    expect(slice.containers.map((c) => c.serviceId)).toEqual(["Api", "Worker"]);
    expect(slice.containers[0].serviceLabel).toBe("API");
    // The ghost edge still connects the two containers: an endpoint is a bare
    // id in its system's scope and is mapped to the container it realizes.
    expect(slice.ghostEdges).toMatchObject([
      { from: "Api", to: "Worker", label: "queues", kind: "sync" },
    ]);
  });

  it("routes ghost edges to the qualified container when ids collide", () => {
    const file = Parser.parse(`
system TenantA {
  service Api {}
  service Worker {}
  Api -> Worker "queues"
}
system TenantB {
  service Api {}
}
deploy prod {
  oci "a-unit" {
    realizes TenantA.Api
  }
  oci "b-unit" {
    realizes TenantB.Api
  }
  job "worker-unit" {
    realizes Worker
  }
}
`).value;
    const slice = extractDeployView(file.deploys, withUnassignedSystem(file));

    expect(slice.ghostEdges).toMatchObject([
      { from: "TenantA.Api", to: "Worker", label: "queues", kind: "sync" },
    ]);
  });
});

describe("a dotted id cannot claim a qualified container's id (#2714)", () => {
  const DOTTED_AND_QUALIFIED = `
system Shop {
  service Api {}
  service Worker {}
  Api -> Worker "queues"
}
system Admin {
  service Api {}
}
system Weird {
  service "Shop.Api" {}
}
deploy prod {
  oci a { realizes Shop.Api }
  oci b { realizes Admin.Api }
  oci c { realizes "Shop.Api" }
  oci w { realizes Worker }
}
`;

  it("gives the qualified path and the dotted id two different container ids", () => {
    const file = Parser.parse(DOTTED_AND_QUALIFIED).value;
    const slice = extractDeployView(file.deploys, withUnassignedSystem(file));

    // Before #2714 the first and third answered to one id, `Shop.Api`: the
    // grouping key was injective but the id emitted for them was a plain join.
    expect(slice.containers.map((c) => [c.serviceId, c.units.map((u) => u.id)])).toEqual([
      ["Shop.Api", ["a"]],
      ["Admin.Api", ["b"]],
      ['"Shop.Api"', ["c"]],
      ["Worker", ["w"]],
    ]);
    expect(new Set(slice.containers.map((c) => c.serviceId)).size).toBe(slice.containers.length);
  });

  it("routes the ghost edge to the container the qualified path built", () => {
    const file = Parser.parse(DOTTED_AND_QUALIFIED).value;
    const slice = extractDeployView(file.deploys, withUnassignedSystem(file));

    expect(slice.ghostEdges).toMatchObject([
      { from: "Shop.Api", to: "Worker", label: "queues", kind: "sync" },
    ]);
    // The endpoint names Shop's service, so it has to reach the unit that
    // realizes it — and exactly one container may answer to that id, or which
    // rect the edge lands on is decided by placement order downstream.
    const addressed = slice.containers.filter((c) => c.serviceId === "Shop.Api");
    expect(addressed.map((c) => c.units.map((u) => u.id))).toEqual([["a"]]);
  });

  it("quotes a dotted id even when no other container claims it", () => {
    // The rule is unconditional: a dot inside a segment is always quoted, so
    // the id does not depend on which other containers happen to exist. The
    // cost is this model — the container id is no longer the bare node id.
    const file = Parser.parse(`
system Weird {
  service "Shop.Api" { label "Odd one" }
}
deploy prod {
  oci c { realizes "Shop.Api" }
}
`).value;
    const slice = extractDeployView(file.deploys, withUnassignedSystem(file));

    expect(slice.containers.map((c) => [c.serviceId, c.serviceLabel])).toEqual([
      ['"Shop.Api"', "Odd one"],
    ]);
  });
});

describe("a unit joins one container once (#2552)", () => {
  const model = (realizes: string) =>
    Parser.parse(`
system EC {
  service OrderService {}
}
deploy prod {
  oci app {
    runtime "Kubernetes"
${realizes}
  }
}
`).value;

  const unitsOf = (realizes: string) => {
    const file = model(realizes);
    const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
    return slice.containers.map((c) => [c.serviceId, c.units.map((u) => u.id)]);
  };

  it("places the unit once when the target is repeated on separate lines", () => {
    expect(unitsOf("    realizes OrderService\n    realizes OrderService")).toEqual([
      ["OrderService", ["app"]],
    ]);
  });

  it("places the unit once when the target is repeated within one comma list", () => {
    expect(unitsOf("    realizes OrderService, OrderService")).toEqual([["OrderService", ["app"]]]);
  });

  it("places the unit once when a bare and a qualified ref resolve to it", () => {
    // The parser keeps these two apart — they are different paths, and each
    // carries its own range for the reference diagnostics — so the container
    // is where the two have to become one membership.
    expect(unitsOf("    realizes OrderService\n    realizes EC.OrderService")).toEqual([
      ["OrderService", ["app"]],
    ]);
  });

  it("still places one unit in each of the containers it realizes", () => {
    const file = Parser.parse(`
system EC {
  service OrderService {}
  service InventoryService {}
}
deploy prod {
  oci monolith {
    realizes OrderService
    realizes InventoryService
  }
}
`).value;
    const slice = extractDeployView(file.deploys, withUnassignedSystem(file));
    expect(slice.containers.map((c) => [c.serviceId, c.units.map((u) => u.id)])).toEqual([
      ["OrderService", ["monolith"]],
      ["InventoryService", ["monolith"]],
    ]);
  });
});
