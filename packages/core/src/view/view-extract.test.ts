import { describe, it, expect } from "vitest";
import { extractEntityView } from "./entity-relations.js";
import { extractView } from "./view-extract.js";
import { layout } from "../renderer/layout.js";
import { withUnassignedSystem } from "./unassigned-system.js";
import { Parser } from "../parser/parser.js";
import { resolveStyles } from "../resolver/style-resolver.js";
import { getBuiltinStyleSheet } from "../builtins/default-style.js";
import type { KrsEdge, KrsNode } from "../types/ast.js";

function parseSystem(krs: string): KrsNode[] {
  return Parser.parse(krs).value.systems;
}

const FULL_KRS = `
system ECPlatform {
  label "ECプラットフォーム"

  user Customer {
    description "商品を購入する一般ユーザー"
  }
  user Admin {
    description "システムを運用する担当者"
  }

  service ECommerce {
    description "商品管理と注文処理"

    domain Order {
      usecase PlaceOrder {
        resource OrderTable
        resource InventoryAPI [external]
      }
      usecase CancelOrder
    }
    domain Shipping {
      usecase ShipOrder
    }
  }
  service Payment [external] {
    description "クレジットカード決済処理"
  }

  Customer -> ECommerce "商品を購入する"
  Admin -> ECommerce "商品を管理する"
  ECommerce -> Payment "決済を処理する"
}
`;

const INFRA_KRS = `
system ECPlatform {
  database OrderDB {
    table OrderTable { label "注文テーブル" }
    table InventoryTable { label "在庫テーブル" }
  }
  queue EventBus {
    queue OrderCreated { label "注文作成イベント" }
  }
  storage MediaStorage {
    bucket ImageBucket { label "商品画像バケット" }
  }

  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable
        resource EventBus.OrderCreated
      }
    }
  }
  service MediaService {
    domain Media {
      usecase UploadImage {
        resource MediaStorage.ImageBucket
        resource OrderDB.InventoryTable
      }
    }
  }
}
`;

describe("extractView", () => {
  describe("delivers edge synthesis", () => {
    it("synthesizes a tagged edge from service.delivers to a sibling client", () => {
      const systems = parseSystem(`
system ECPlatform {
  service NextServer {
    delivers WebApp
  }
  client WebApp [web]
}
`);
      const view = extractView(systems, []);
      const delivers = view.childEdges.filter((e) => e.tags.includes("delivers"));
      expect(delivers).toHaveLength(1);
      expect(delivers[0].from).toBe("NextServer");
      expect(delivers[0].to).toBe("WebApp");
    });

    it("skips delivers entries whose target is not a peer client", () => {
      const systems = parseSystem(`
system S {
  service BFF {
    delivers WebApp, Missing
  }
  client WebApp [web]
}
`);
      const view = extractView(systems, []);
      const delivers = view.childEdges.filter((e) => e.tags.includes("delivers"));
      expect(delivers).toHaveLength(1);
      expect(delivers[0].to).toBe("WebApp");
    });
  });

  describe("system view (empty path)", () => {
    it("returns system's direct children", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, []);

      expect(view.containerNode?.kind).toBe("system");
      expect(view.childNodes.map((n) => n.id)).toEqual([
        "Customer",
        "Admin",
        "ECommerce",
        "Payment",
      ]);
      expect(view.ancestorChain).toHaveLength(0);
      expect(view.ghostUsers).toHaveLength(0);
    });

    it("includes edges between direct children", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, []);

      expect(view.childEdges).toHaveLength(3);
      expect(view.childEdges.map((e) => `${e.from}->${e.to}`)).toEqual([
        "Customer->ECommerce",
        "Admin->ECommerce",
        "ECommerce->Payment",
      ]);
    });
  });

  describe("service view (path length 2: [systemId, serviceId])", () => {
    it("returns service's domain children", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce"]);

      expect(view.containerNode?.kind).toBe("service");
      expect(view.containerNode?.id).toBe("ECommerce");
      expect(view.childNodes.map((n) => n.id)).toEqual(["Order", "Shipping"]);
    });

    it("builds ancestor chain with system", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce"]);

      expect(view.ancestorChain).toHaveLength(1);
      expect(view.ancestorChain[0].kind).toBe("system");
    });

    it("includes ghost users connected to the service", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce"]);

      expect(view.ghostUsers.map((n) => n.key)).toEqual(["Customer", "Admin"]);
      expect(view.ghostUserEdges).toHaveLength(2);
    });

    it("excludes unconnected users", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "Payment"]);

      // Payment has no user connections
      expect(view.ghostUsers).toHaveLength(0);
      expect(view.childNodes).toHaveLength(0); // Payment has no children
    });

    it("selects the correct system when multiple systems exist", () => {
      const krs = `
system SysA {
  service ServiceA {}
}
system SysB {
  service ServiceB {}
}
`;
      const systems = parseSystem(krs);
      const viewA = extractView(systems, ["SysA", "ServiceA"]);
      expect(viewA.containerNode?.id).toBe("ServiceA");

      const viewB = extractView(systems, ["SysB", "ServiceB"]);
      expect(viewB.containerNode?.id).toBe("ServiceB");
    });
  });

  describe("domain view (path length 3: [systemId, serviceId, domainId])", () => {
    it("returns domain's usecase children", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce", "Order"]);

      expect(view.containerNode?.kind).toBe("domain");
      expect(view.childNodes.map((n) => n.id)).toEqual(["PlaceOrder", "CancelOrder"]);
    });

    it("builds ancestor chain with system and service", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce", "Order"]);

      expect(view.ancestorChain).toHaveLength(2);
      expect(view.ancestorChain[0].kind).toBe("system");
      expect(view.ancestorChain[1].kind).toBe("service");
    });

    it("does not include ghost users at domain level", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce", "Order"]);

      expect(view.ghostUsers).toHaveLength(0);
    });
  });

  describe("usecase view (path length 4: [systemId, serviceId, domainId, usecaseId])", () => {
    it("returns usecase's resource children", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce", "Order", "PlaceOrder"]);

      expect(view.containerNode?.kind).toBe("usecase");
      expect(view.childNodes.map((n) => n.id)).toEqual(["OrderTable", "InventoryAPI"]);
    });

    it("builds full ancestor chain", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce", "Order", "PlaceOrder"]);

      expect(view.ancestorChain).toHaveLength(3);
      expect(view.ancestorChain.map((n) => n.kind)).toEqual(["system", "service", "domain"]);
    });
  });

  describe("edge cases", () => {
    it("returns empty for invalid service in valid system", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "NonExistent"]);

      expect(view.containerNode).toBeNull();
      expect(view.childNodes).toHaveLength(0);
    });

    it("returns empty for empty systems", () => {
      const view = extractView([], []);

      expect(view.containerNode).toBeNull();
      expect(view.childNodes).toHaveLength(0);
    });

    it("handles empty container (no children)", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce", "Order", "CancelOrder"]);

      expect(view.containerNode?.kind).toBe("usecase");
      expect(view.childNodes).toHaveLength(0);
      expect(view.childEdges).toHaveLength(0);
    });
  });

  describe("unassigned domains in system view", () => {
    it("includes unassigned domains in system view childNodes", () => {
      const krs = `
domain Payment { label "決済" }
domain Inventory { label "在庫" }

system ECPlatform {
  service ECommerce {}
}
      `;
      const result = Parser.parse(krs);
      const view = extractView(result.value.systems, [], result.value.domains);

      // system has 1 child (ECommerce) + 2 unassigned domains
      expect(view.childNodes).toHaveLength(3);
      expect(view.childNodes.map((n) => n.id)).toContain("Payment");
      expect(view.childNodes.map((n) => n.id)).toContain("Inventory");
      expect(view.childNodes.map((n) => n.id)).toContain("ECommerce");
    });

    it("drills into unassigned domain with children", () => {
      const krs = `
domain Payment {
  label "決済"
  usecase ProcessPayment { label "支払い処理" }
}

system ECPlatform {
  service ECommerce {}
}
      `;
      const result = Parser.parse(krs);
      const view = extractView(result.value.systems, ["Payment"], result.value.domains);

      expect(view.containerNode).not.toBeNull();
      expect(view.containerNode?.id).toBe("Payment");
      expect(view.childNodes).toHaveLength(1);
      expect(view.childNodes[0].id).toBe("ProcessPayment");
    });

    it("does not include unassigned domains in service view", () => {
      const krs = `
domain Payment { label "決済" }

system ECPlatform {
  service ECommerce {
    domain Order {}
  }
}
      `;
      const result = Parser.parse(krs);
      const view = extractView(
        result.value.systems,
        ["ECPlatform", "ECommerce"],
        result.value.domains,
      );

      // service view shows only ECommerce's children (Order), not unassigned Payment
      expect(view.childNodes).toHaveLength(1);
      expect(view.childNodes[0].id).toBe("Order");
    });
  });

  describe("unassigned services", () => {
    it("includes unassigned services in system view childNodes alongside unassigned domains", () => {
      const krs = `
service AuthStandalone { label "認証" }
domain Payment { label "決済" }

system ECPlatform {
  service ECommerce {}
}
      `;
      const result = Parser.parse(krs);
      const view = extractView(
        result.value.systems,
        [],
        result.value.domains,
        result.value.services,
      );
      expect(view.childNodes.map((n) => n.id).sort()).toEqual([
        "AuthStandalone",
        "ECommerce",
        "Payment",
      ]);
    });

    it("drills into unassigned service with a domain child", () => {
      const krs = `
service ECommerce {
  domain Orders {
    usecase ManageOrders { label "注文管理" }
  }
}

system ECPlatform {
  service Other {}
}
      `;
      const result = Parser.parse(krs);
      const view = extractView(
        result.value.systems,
        ["ECommerce"],
        result.value.domains,
        result.value.services,
      );
      expect(view.containerNode?.id).toBe("ECommerce");
      expect(view.childNodes).toHaveLength(1);
      expect(view.childNodes[0].id).toBe("Orders");
    });

    it("renders orphan services with no system as a container-less peer view", () => {
      const krs = `
service ECommerce {
  domain Orders {
    usecase ManageOrders { label "注文管理" }
  }
}
domain Audit { label "監査" }
      `;
      const result = Parser.parse(krs);
      const view = extractView(
        result.value.systems,
        [],
        result.value.domains,
        result.value.services,
      );
      expect(view.containerNode).toBeNull();
      expect(view.childNodes.map((n) => n.id).sort()).toEqual(["Audit", "ECommerce"]);
    });

    it("drills into orphan service when there is no system", () => {
      const krs = `
service ECommerce {
  domain Orders {
    usecase ManageOrders { label "注文管理" }
  }
}
      `;
      const result = Parser.parse(krs);
      const view = extractView(
        result.value.systems,
        ["ECommerce"],
        result.value.domains,
        result.value.services,
      );
      expect(view.containerNode?.id).toBe("ECommerce");
      expect(view.childNodes).toHaveLength(1);
      expect(view.childNodes[0].id).toBe("Orders");
    });

    it("returns empty when no systems and no unassigned nodes exist", () => {
      const view = extractView([], [], [], []);
      expect(view.containerNode).toBeNull();
      expect(view.childNodes).toHaveLength(0);
    });
  });

  describe("cross-system references", () => {
    const CROSS_SYSTEM_KRS = `
system ECPlatform {
  service OrderService {}
  OrderService -> PaymentGateway.PaymentService "決済を依頼する"
}
system PaymentGateway {
  service PaymentService {}
}
`;

    it("cross-system edge target is stored in AST but not rendered in childEdges", () => {
      const result = Parser.parse(CROSS_SYSTEM_KRS);
      const edge = result.value.systems[0].edges[0];
      expect(edge.to).toBe("PaymentGateway.PaymentService");

      const view = extractView(result.value.systems, []);
      expect(view.childEdges.find((e) => e.to === "PaymentGateway.PaymentService")).toBeUndefined();
    });

    describe("root view (path = [])", () => {
      it("populates systems with all systems", () => {
        const result = Parser.parse(CROSS_SYSTEM_KRS);
        const view = extractView(result.value.systems, []);

        expect(view.systems).toHaveLength(2);
        expect(view.systems.map((s) => s.id)).toEqual(["ECPlatform", "PaymentGateway"]);
      });

      it("populates crossSystemEdges with qualified-target edges", () => {
        const result = Parser.parse(CROSS_SYSTEM_KRS);
        const view = extractView(result.value.systems, []);

        expect(view.crossSystemEdges).toHaveLength(1);
        expect(view.crossSystemEdges[0].from).toBe("OrderService");
        expect(view.crossSystemEdges[0].to).toBe("PaymentGateway.PaymentService");
      });

      it("excludes crossSystemEdges where target system is not found", () => {
        const krs = `
system ECPlatform {
  service OrderService {}
  OrderService -> UnknownSystem.SomeService "依頼する"
}
`;
        const result = Parser.parse(krs);
        const view = extractView(result.value.systems, []);

        expect(view.crossSystemEdges).toHaveLength(0);
      });

      it("has empty ghostSystems and ghostSystemEdges", () => {
        const result = Parser.parse(CROSS_SYSTEM_KRS);
        const view = extractView(result.value.systems, []);

        expect(view.ghostSystems).toHaveLength(0);
        expect(view.ghostSystemEdges).toHaveLength(0);
      });
    });

    describe("service view (path length 2: [systemId, serviceId])", () => {
      it("populates ghostSystems for cross-system edges from the service", () => {
        const result = Parser.parse(CROSS_SYSTEM_KRS);
        const view = extractView(result.value.systems, ["ECPlatform", "OrderService"]);

        expect(view.ghostSystems).toHaveLength(1);
        expect(view.ghostSystems[0].systemNode.id).toBe("PaymentGateway");
        expect(view.ghostSystems[0].visibleServices).toHaveLength(1);
        expect(view.ghostSystems[0].visibleServices[0].node.id).toBe("PaymentService");
      });

      it("populates ghostSystemEdges", () => {
        const result = Parser.parse(CROSS_SYSTEM_KRS);
        const view = extractView(result.value.systems, ["ECPlatform", "OrderService"]);

        expect(view.ghostSystemEdges).toHaveLength(1);
        expect(view.ghostSystemEdges[0].from).toBe("OrderService");
        expect(view.ghostSystemEdges[0].to).toBe("PaymentGateway.PaymentService");
      });

      it("deduplicates visibleServices when multiple edges target the same service", () => {
        const krs = `
system ECPlatform {
  service OrderService {}
  OrderService -> PaymentGateway.PaymentService "決済する"
  OrderService -> PaymentGateway.PaymentService "再試行する"
}
system PaymentGateway {
  service PaymentService {}
}
`;
        const result = Parser.parse(krs);
        const view = extractView(result.value.systems, ["ECPlatform", "OrderService"]);

        expect(view.ghostSystems).toHaveLength(1);
        expect(view.ghostSystems[0].visibleServices).toHaveLength(1);
      });

      it("collects multiple visibleServices from the same ghost system", () => {
        const krs = `
system ECPlatform {
  service OrderService {}
  OrderService -> PaymentGateway.PaymentService "決済する"
  OrderService -> PaymentGateway.FraudService "不正検知する"
}
system PaymentGateway {
  service PaymentService {}
  service FraudService {}
}
`;
        const result = Parser.parse(krs);
        const view = extractView(result.value.systems, ["ECPlatform", "OrderService"]);

        expect(view.ghostSystems).toHaveLength(1);
        expect(view.ghostSystems[0].visibleServices.map((s) => s.node.id)).toEqual([
          "PaymentService",
          "FraudService",
        ]);
      });

      it("ignores cross-system edges where target system is not in the systems list", () => {
        const krs = `
system ECPlatform {
  service OrderService {}
  OrderService -> UnknownSystem.SomeService "依頼する"
}
`;
        const result = Parser.parse(krs);
        const view = extractView(result.value.systems, ["ECPlatform", "OrderService"]);

        expect(view.ghostSystems).toHaveLength(0);
        expect(view.ghostSystemEdges).toHaveLength(0);
      });

      it("has empty systems and crossSystemEdges", () => {
        const result = Parser.parse(CROSS_SYSTEM_KRS);
        const view = extractView(result.value.systems, ["ECPlatform", "OrderService"]);

        expect(view.systems).toHaveLength(0);
        expect(view.crossSystemEdges).toHaveLength(0);
      });

      it("has no ghostSystems when service has no cross-system edges", () => {
        const result = Parser.parse(CROSS_SYSTEM_KRS);
        const view = extractView(result.value.systems, ["PaymentGateway", "PaymentService"]);

        expect(view.ghostSystems).toHaveLength(0);
        expect(view.ghostSystemEdges).toHaveLength(0);
      });

      it("populates callerGhostSystems when another service calls into this service", () => {
        const result = Parser.parse(CROSS_SYSTEM_KRS);
        // PaymentService is called by OrderService in ECPlatform
        const view = extractView(result.value.systems, ["PaymentGateway", "PaymentService"]);

        expect(view.callerGhostSystems).toHaveLength(1);
        expect(view.callerGhostSystems[0].systemNode.id).toBe("ECPlatform");
        expect(view.callerGhostSystems[0].visibleServices).toHaveLength(1);
        expect(view.callerGhostSystems[0].visibleServices[0].node.id).toBe("OrderService");
      });

      it("populates callerGhostSystemEdges with qualified from-ID", () => {
        const result = Parser.parse(CROSS_SYSTEM_KRS);
        const view = extractView(result.value.systems, ["PaymentGateway", "PaymentService"]);

        expect(view.callerGhostSystemEdges).toHaveLength(1);
        expect(view.callerGhostSystemEdges[0].from).toBe("ECPlatform.OrderService");
        expect(view.callerGhostSystemEdges[0].to).toBe("PaymentService");
      });

      it("has empty callerGhostSystems when no other service calls into this service", () => {
        const result = Parser.parse(CROSS_SYSTEM_KRS);
        // OrderService calls others but is not called by any cross-system edge
        const view = extractView(result.value.systems, ["ECPlatform", "OrderService"]);

        expect(view.callerGhostSystems).toHaveLength(0);
        expect(view.callerGhostSystemEdges).toHaveLength(0);
      });

      it("deduplicates callerGhostSystems visibleServices for multiple edges from same caller", () => {
        const krs = `
system ECPlatform {
  service OrderService {}
  OrderService -> PaymentGateway.PaymentService "決済する"
  OrderService -> PaymentGateway.PaymentService "再試行する"
}
system PaymentGateway {
  service PaymentService {}
}
`;
        const result = Parser.parse(krs);
        const view = extractView(result.value.systems, ["PaymentGateway", "PaymentService"]);

        expect(view.callerGhostSystems).toHaveLength(1);
        expect(view.callerGhostSystems[0].visibleServices).toHaveLength(1);
      });
    });
  });

  describe("infra nodes in system view", () => {
    it("includes database/queue/storage as childNodes in system view", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, []);

      const kinds = view.childNodes.map((n) => n.kind);
      expect(kinds).toContain("database");
      expect(kinds).toContain("queue");
      expect(kinds).toContain("storage");
    });

    it("derives service→database edge from resource dot-notation reference", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, []);

      const edge = view.childEdges.find((e) => e.from === "OrderService" && e.to === "OrderDB");
      expect(edge).toBeDefined();
    });

    it("derives service→queue edge", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, []);

      const edge = view.childEdges.find((e) => e.from === "OrderService" && e.to === "EventBus");
      expect(edge).toBeDefined();
    });

    it("derives service→storage edge", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, []);

      const edge = view.childEdges.find(
        (e) => e.from === "MediaService" && e.to === "MediaStorage",
      );
      expect(edge).toBeDefined();
    });

    it("deduplicates edges when multiple usecases reference the same infra node", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, []);

      const dbEdges = view.childEdges.filter(
        (e) => e.from === "MediaService" && e.to === "OrderDB",
      );
      expect(dbEdges).toHaveLength(1);
    });

    it("does not derive edges for resources without dot-notation ref", () => {
      const krs = `
system ECPlatform {
  database OrderDB {
    table OrderTable {}
  }
  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource UnassignedResource
      }
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);

      const edge = view.childEdges.find(
        (e) => e.from === "OrderService" && e.to === "UnassignedResource",
      );
      expect(edge).toBeUndefined();
    });

    it("does not override explicitly declared edges with derived ones", () => {
      const krs = `
system ECPlatform {
  database OrderDB {
    table OrderTable {}
  }
  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable
      }
    }
  }
  OrderService -> OrderDB "明示的エッジ"
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);

      const edges = view.childEdges.filter((e) => e.from === "OrderService" && e.to === "OrderDB");
      expect(edges).toHaveLength(1);
    });

    it("produces no derived edges when no infra nodes exist", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, []);

      // FULL_KRS has no database/queue/storage nodes
      const infraEdges = view.childEdges.filter((e) =>
        view.childNodes.some(
          (n) => n.id === e.to && ["database", "queue", "storage"].includes(n.kind),
        ),
      );
      expect(infraEdges).toHaveLength(0);
    });
  });

  describe("resourceLabelMap", () => {
    it("maps dot-notation resource IDs to infra sub-resource labels", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, []);

      expect(view.resourceLabelMap.get("OrderDB.OrderTable")).toBe("注文テーブル");
      expect(view.resourceLabelMap.get("OrderDB.InventoryTable")).toBe("在庫テーブル");
      expect(view.resourceLabelMap.get("EventBus.OrderCreated")).toBe("注文作成イベント");
      expect(view.resourceLabelMap.get("MediaStorage.ImageBucket")).toBe("商品画像バケット");
    });

    it("falls back to sub-resource ID when no label is set", () => {
      const krs = `
system ECPlatform {
  database OrderDB {
    table OrderTable
  }
  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable
      }
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);

      expect(view.resourceLabelMap.get("OrderDB.OrderTable")).toBe("OrderTable");
    });

    it("is empty when no infra nodes exist", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, []);

      expect(view.resourceLabelMap.size).toBe(0);
    });
  });

  describe("resourceInferredTagsMap", () => {
    it("maps dot-notation IDs to inferred tags for table/queue-item/bucket sub-resources", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, []);

      expect(view.resourceInferredTagsMap.get("OrderDB.OrderTable")).toBe("table");
      expect(view.resourceInferredTagsMap.get("OrderDB.InventoryTable")).toBe("table");
      expect(view.resourceInferredTagsMap.get("EventBus.OrderCreated")).toBe("queue");
      expect(view.resourceInferredTagsMap.get("MediaStorage.ImageBucket")).toBe("storage");
    });

    it("is empty when no infra nodes exist", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, []);

      expect(view.resourceInferredTagsMap.size).toBe(0);
    });
  });

  describe("entities are excluded from the domain drill-down view (#1870)", () => {
    const ENTITY_KRS = `
system EC {
  service OrderService {
    domain Ordering {
      usecase PlaceOrder {}
      entity Order {
        Order -> Customer "placed by"
      }
      entity Customer {}
    }
  }
}
`;
    it("does not render entity nodes as childNodes in the domain view", () => {
      const systems = parseSystem(ENTITY_KRS);
      const view = extractView(systems, ["EC", "OrderService", "Ordering"]);
      const ids = view.childNodes.map((n) => n.id);
      expect(ids).toContain("PlaceOrder");
      expect(ids).not.toContain("Order");
      expect(ids).not.toContain("Customer");
    });

    it("does not surface entity relation edges in the domain view", () => {
      const systems = parseSystem(ENTITY_KRS);
      const view = extractView(systems, ["EC", "OrderService", "Ordering"]);
      const edgeKeys = view.childEdges.map((e) => `${e.from}->${e.to}`);
      expect(edgeKeys).not.toContain("Order->Customer");
    });
  });

  describe("extractEntityView (#1870)", () => {
    const KRS = `
system EC {
  service OrderService {
    domain Ordering {
      usecase PlaceOrder {}
      entity Order {
        Order -> LineItem "has"
        Order -> Customer "placed by"
      }
      entity LineItem {}
    }
  }
  service CustomerService {
    domain Customers {
      entity Customer {}
    }
  }
}
`;
    it("returns the domain's entities and intra-domain relations", () => {
      const systems = parseSystem(KRS);
      const slice = extractEntityView(systems, ["EC", "OrderService", "Ordering"]);
      expect(slice.containerNode?.id).toBe("Ordering");
      const ids = slice.childNodes.map((n) => n.id);
      expect(ids).toContain("Order");
      expect(ids).toContain("LineItem");
      // usecases are not entities — excluded
      expect(ids).not.toContain("PlaceOrder");
      const edgeKeys = slice.childEdges.map((e) => `${e.from}->${e.to}`);
      expect(edgeKeys).toContain("Order->LineItem");
    });

    it("drops a bare cross-domain relation (only qualified DomainId.EntityId is a ghost)", () => {
      const systems = parseSystem(KRS);
      const slice = extractEntityView(systems, ["EC", "OrderService", "Ordering"]);
      // `Order -> Customer` is a bare id pointing at another domain's entity — it
      // is neither an intra-domain edge nor a qualified cross-domain reference,
      // so it is dropped (not surfaced as a ghost). #1911.
      expect(slice.childNodes.map((n) => n.id)).not.toContain("Customer");
      expect(slice.childEdges.map((e) => `${e.from}->${e.to}`)).not.toContain("Order->Customer");
      expect(slice.ghostEntities).toHaveLength(0);
    });

    it("resolves a domain nested below a service→domain path", () => {
      // The former fixture nested a domain in a domain, which `.krs language
      // v2.0` (#2677) rejects; the service→domain path the test names is the
      // deepest legal placement of a domain.
      const systems = parseSystem(`
system EC {
  service Sales {
    domain Ordering {
      entity Order {}
    }
  }
}
`);
      const slice = extractEntityView(systems, ["EC", "Sales", "Ordering"]);
      expect(slice.containerNode?.id).toBe("Ordering");
      expect(slice.childNodes.map((n) => n.id)).toContain("Order");
    });

    it("returns an empty slice for a non-domain path", () => {
      const systems = parseSystem(KRS);
      const slice = extractEntityView(systems, ["EC", "OrderService"]);
      expect(slice.containerNode).toBeNull();
      expect(slice.childNodes).toHaveLength(0);
    });

    it("returns an empty slice for a domain with no entities", () => {
      const systems = parseSystem(`
system EC {
  service S {
    domain D {
      usecase U {}
    }
  }
}
`);
      const slice = extractEntityView(systems, ["EC", "S", "D"]);
      expect(slice.childNodes).toHaveLength(0);
    });

    it("does not draw a relation whose source is not the declaring entity (#2501)", () => {
      // On an `entity` the origin-scope rule is the direction rule — origin is
      // the reference holder — so `entity A { B -> A }` does not merely sit in
      // the wrong block, it points the reference the wrong way.
      const systems = parseSystem(`
system EC {
  service S {
    domain D {
      entity A { B -> A }
      entity B {}
    }
  }
}
`);
      const slice = extractEntityView(systems, ["EC", "S", "D"]);
      expect(slice.childEdges.map((e) => `${e.from}->${e.to}`)).toEqual([]);
    });

    it("does not fabricate a source for a mismatched cross-domain relation (#2501)", () => {
      // The ghost branch restates an outgoing relation as `entity.id -> key`,
      // so an unguarded mismatch would draw a relation from `A` that the model
      // never contained.
      const systems = parseSystem(`
system EC {
  service S {
    domain D { entity A { Z -> D2.C } }
    domain D2 { entity C {} }
  }
}
`);
      const slice = extractEntityView(systems, ["EC", "S", "D"]);
      expect(slice.ghostEntityEdges.map((e) => `${e.from}->${e.to}`)).toEqual([]);
      expect(slice.ghostEntities).toHaveLength(0);
    });
  });

  describe("cross-domain ghost entities (#1911)", () => {
    const KRS = `
system EC {
  service OrderService {
    domain Ordering {
      entity Order {
        Order -> LineItem "has"
        Order -> Customers.Customer "placed by"
      }
      entity LineItem {}
    }
  }
  service CustomerService {
    domain Customers {
      entity Customer {
        Customer -> Ordering.Order "has many"
      }
    }
  }
}
`;

    it("surfaces an outgoing qualified reference as a ghost, keyed DomainId.EntityId", () => {
      const systems = parseSystem(KRS);
      const slice = extractEntityView(systems, ["EC", "OrderService", "Ordering"]);
      // Foreign entity is NOT a local child node.
      expect(slice.childNodes.map((n) => n.id)).not.toContain("Customer");
      // It is a ghost, keyed by the qualified id, sub-labelled with its domain.
      const ghost = slice.ghostEntities.find((g) => g.key === "Customers.Customer");
      expect(ghost).toBeDefined();
      expect(ghost?.node.id).toBe("Customer");
      expect(ghost?.parentDomainLabel).toBe("Customers");
      // The outgoing edge is normalized: local endpoint bare, foreign endpoint qualified.
      expect(slice.ghostEntityEdges.map((e) => `${e.from}->${e.to}`)).toContain(
        "Order->Customers.Customer",
      );
    });

    it("surfaces an incoming qualified reference (foreign entity → this domain) as a ghost", () => {
      const systems = parseSystem(KRS);
      // Drill into Customers: Ordering.Order points INTO Customers via Customer.
      const slice = extractEntityView(systems, ["EC", "CustomerService", "Customers"]);
      const ghost = slice.ghostEntities.find((g) => g.key === "Ordering.Order");
      expect(ghost).toBeDefined();
      expect(ghost?.node.id).toBe("Order");
      // Incoming edge normalized: foreign endpoint qualified, local endpoint bare.
      expect(slice.ghostEntityEdges.map((e) => `${e.from}->${e.to}`)).toContain(
        "Ordering.Order->Customer",
      );
    });

    it("dedups a foreign entity referenced in both directions into one ghost", () => {
      const systems = parseSystem(KRS);
      // Ordering: Order → Customers.Customer (outgoing) AND Customer → Ordering.Order
      // (incoming) both involve the Customer entity. It appears once as a ghost,
      // but both relation edges are kept.
      const slice = extractEntityView(systems, ["EC", "OrderService", "Ordering"]);
      expect(slice.ghostEntities.filter((g) => g.key === "Customers.Customer")).toHaveLength(1);
      const edges = slice.ghostEntityEdges.map((e) => `${e.from}->${e.to}`).sort();
      expect(edges).toEqual(["Customers.Customer->Order", "Order->Customers.Customer"]);
    });

    it("does not ghost a qualified reference to a resource / unknown target", () => {
      const systems = parseSystem(`
system EC {
  service S {
    domain D {
      entity Order {
        Order -> OrderDB.orders "persisted in"
        Order -> Nope.Ghost "dangling"
      }
    }
  }
}
`);
      const slice = extractEntityView(systems, ["EC", "S", "D"]);
      expect(slice.ghostEntities).toHaveLength(0);
      expect(slice.ghostEntityEdges).toHaveLength(0);
    });

    it("does not resolve a qualified reference across a system boundary (v1 scope)", () => {
      // Domain resolution is scoped to the owning system, because DomainId is
      // only error-level unique within a system. A qualified target naming a
      // domain in another system is not a ghost (cross-system is out of scope). #1911
      const systems = parseSystem(`
system A {
  service SA {
    domain Ordering {
      entity Order {
        Order -> Customers.Customer "cross-system"
      }
    }
  }
}
system B {
  service SB {
    domain Customers {
      entity Customer {}
    }
  }
}
`);
      const slice = extractEntityView(systems, ["A", "SA", "Ordering"]);
      expect(slice.ghostEntities).toHaveLength(0);
      expect(slice.ghostEntityEdges).toHaveLength(0);
    });

    it("resolves same-named domains independently per system (no cross-system bleed)", () => {
      // Both systems have `domain Payments` with different entities. Drilling into
      // system A's Ordering resolves `Payments.Invoice` to A's Payments only.
      const systems = parseSystem(`
system A {
  service SA {
    domain Ordering {
      entity Order {
        Order -> Payments.Invoice "billed by"
      }
    }
    domain Payments {
      entity Invoice {}
    }
  }
}
system B {
  service SB {
    domain Payments {
      entity Receipt {}
    }
  }
}
`);
      const slice = extractEntityView(systems, ["A", "SA", "Ordering"]);
      expect(slice.ghostEntities.map((g) => g.key)).toEqual(["Payments.Invoice"]);
      expect(slice.ghostEntities[0]?.node.id).toBe("Invoice");
    });

    it("treats a qualified reference to a local entity as an intra-domain edge", () => {
      const systems = parseSystem(`
system EC {
  service S {
    domain Ordering {
      entity Order {
        Order -> Ordering.LineItem "has"
      }
      entity LineItem {}
    }
  }
}
`);
      const slice = extractEntityView(systems, ["EC", "S", "Ordering"]);
      expect(slice.ghostEntities).toHaveLength(0);
      // Normalized to the bare local id so it lays out against the local child.
      expect(slice.childEdges.map((e) => `${e.from}->${e.to}`)).toContain("Order->LineItem");
    });

    describe("two foreign entities whose short names are equal (#3490)", () => {
      const twoServices = `
system S {
  service X {
    domain Main { entity E { E -> S.X.D.c  E -> S.Y.D.c } }
    domain D { entity c { label "In X"  c -> S.X.Main.E } }
  }
  service Y { domain D { entity c { label "In Y"  c -> S.X.Main.E } } }
}
`;

      // The id of a domain is unique within its service only, and `D.c` named
      // the entity of X and that of Y.
      it("draws both, each in the frame of its own domain", () => {
        const slice = extractEntityView(parseSystem(twoServices), ["S", "X", "Main"]);
        expect(
          slice.ghostEntities.map((g) => [g.key, g.parentDomainId, g.node.label, g.path]),
        ).toEqual([
          ["D.c", "D", "In X", ["S", "X", "D", "c"]],
          ["Y.D.c", "Y.D", "In Y", ["S", "Y", "D", "c"]],
        ]);
      });

      it("joins each relation, in both directions, to the entity it names", () => {
        const slice = extractEntityView(parseSystem(twoServices), ["S", "X", "Main"]);
        expect(slice.ghostEntityEdges.map((e) => `${e.from}->${e.to}`)).toEqual([
          "E->D.c",
          "E->Y.D.c",
          "D.c->E",
          "Y.D.c->E",
        ]);
      });

      // A top-level domain has no service whose id could tell it apart.
      it("draws both when one of the domains is top-level", () => {
        const { value } = Parser.parse(`
service X { domain D { entity c { label "In X"  c -> Main.E } } }
domain Main { entity E {} }
domain D { entity c { label "Top level"  c -> Main.E } }
`);
        const slice = extractEntityView(withUnassignedSystem(value), ["Main"]);
        expect(slice.ghostEntities.map((g) => [g.key, g.parentDomainId, g.node.label])).toEqual([
          ["D.c", "D", "In X"],
          ["__unassigned__.D.c", "__unassigned__.D", "Top level"],
        ]);
        expect(slice.ghostEntityEdges.map((e) => `${e.from}->${e.to}`)).toEqual([
          "D.c->E",
          "__unassigned__.D.c->E",
        ]);
      });

      const labelsOf = (krs: string, path: string[]) =>
        extractEntityView(parseSystem(krs), path).ghostEntities.map((g) => g.parentDomainLabel);

      it("puts the service in front of the domain, by label or else by id", () => {
        expect(labelsOf(twoServices, ["S", "X", "Main"])).toEqual(["X › D", "Y › D"]);
        const labelled = twoServices
          .replace("service Y {", 'service Y { label "Back office"')
          .replaceAll("domain D {", 'domain D { label "Account"');
        expect(labelsOf(labelled, ["S", "X", "Main"])).toEqual([
          "X › Account",
          "Back office › Account",
        ]);
      });

      it("goes by the label of the domain, whatever its id", () => {
        const krs = (labelOfB: string) => `
system S {
  service X { domain Main { entity E { E -> A.c  E -> B.d } } domain A { label "Account" entity c {} } }
  service Y { domain B { label "${labelOfB}" entity d {} } }
}
`;
        expect(labelsOf(krs("Account"), ["S", "X", "Main"])).toEqual([
          "X › Account",
          "Y › Account",
        ]);
        expect(labelsOf(krs("Billing"), ["S", "X", "Main"])).toEqual(["Account", "Billing"]);
      });

      it("names the service where the viewed domain has the label of the ghost's", () => {
        const krs = `
system S {
  service Web { domain Account { entity User { User -> S.Back.Account.User } } }
  service Back { domain Account { entity User {} } }
}
`;
        expect(labelsOf(krs, ["S", "Web", "Account"])).toEqual(["Back › Account"]);
      });

      it("leaves the domain alone where the service would not tell the two apart", () => {
        const krs = `
system S {
  service X {
    domain Main { entity E { E -> A.c  E -> B.c } }
    domain A { label "Account" entity c {} }
    domain B { label "Account" entity c {} }
  }
}
`;
        expect(labelsOf(krs, ["S", "X", "Main"])).toEqual(["Account", "Account"]);
      });

      it("does the same for two services of one label, until a third one differs", () => {
        const krs = (third: string) => `
system S {
  service X { domain Main { entity E { E -> S.Y.D.c  E -> S.Z.D.c ${third && "E -> S.W.D.c"} } } }
  service Y { label "Shared" domain D { entity c {} } }
  service Z { label "Shared" domain D { entity c {} } }
  ${third}
}
`;
        expect(labelsOf(krs(""), ["S", "X", "Main"])).toEqual(["D", "D"]);
        expect(labelsOf(krs("service W { domain D { entity c {} } }"), ["S", "X", "Main"])).toEqual(
          ["Shared › D", "Shared › D", "W › D"],
        );
      });

      it("keeps the bare label for a top-level domain, and never names the internal system", () => {
        const { value } = Parser.parse(`
service X { domain D { entity c { c -> Main.E } } }
domain Main { entity E {} }
domain D { entity c { c -> Main.E } }
`);
        const slice = extractEntityView(withUnassignedSystem(value), ["Main"]);
        expect(slice.ghostEntities.map((g) => g.parentDomainLabel)).toEqual(["X › D", "D"]);
      });

      it("keeps apart two paths that a plain join spells alike", () => {
        const slice = extractEntityView(
          parseSystem(`
system S {
  service X {
    domain Main { entity E { E -> "a.b".c  E -> a."b.c" } }
    domain "a.b" { entity c {} }
    domain a { entity "b.c" {} }
  }
}
`),
          ["S", "X", "Main"],
        );
        expect(slice.ghostEntities.map((g) => g.key)).toEqual(['"a.b".c', 'a."b.c"']);
      });
    });
  });

  describe("domain view with infra resources (UseCase diagram)", () => {
    it("promotes dot-notation resource nodes to domain-level childNodes", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, ["ECPlatform", "OrderService", "Order"]);

      const ids = view.childNodes.map((n) => n.id);
      expect(ids).toContain("PlaceOrder");
      expect(ids).toContain("OrderDB.OrderTable");
      expect(ids).toContain("EventBus.OrderCreated");
    });

    it("applies inferred tags to promoted resource nodes", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, ["ECPlatform", "OrderService", "Order"]);

      const tableNode = view.childNodes.find((n) => n.id === "OrderDB.OrderTable");
      expect(tableNode).toBeDefined();
      expect(tableNode!.tags).toContain("table");

      const queueNode = view.childNodes.find((n) => n.id === "EventBus.OrderCreated");
      expect(queueNode).toBeDefined();
      expect(queueNode!.tags).toContain("queue");
    });

    it("adds synthetic usecase→resource edges", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, ["ECPlatform", "OrderService", "Order"]);

      const edgeKeys = view.childEdges.map((e) => `${e.from}->${e.to}`);
      expect(edgeKeys).toContain("PlaceOrder->OrderDB.OrderTable");
      expect(edgeKeys).toContain("PlaceOrder->EventBus.OrderCreated");
    });

    it("tags synthetic usecase→resource edges as read by default and labels them R", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, ["ECPlatform", "OrderService", "Order"]);

      const edge = view.childEdges.find(
        (e) => e.from === "PlaceOrder" && e.to === "OrderDB.OrderTable",
      );
      expect(edge).toBeDefined();
      expect(edge!.tags).toContain("read");
      expect(edge!.label).toBe("R");
    });

    it("tags synthetic usecase→resource edges as write and labels them W when operations include create/update/delete", () => {
      const krs = `
system ECPlatform {
  database OrderDB {
    table OrderTable { label "注文テーブル" }
  }
  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable {
          operations create, read
        }
      }
      usecase QueryOrder {
        resource OrderDB.OrderTable {
          operations read
        }
      }
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, ["ECPlatform", "OrderService", "Order"]);

      const writeEdge = view.childEdges.find(
        (e) => e.from === "PlaceOrder" && e.to === "OrderDB.OrderTable",
      );
      expect(writeEdge).toBeDefined();
      expect(writeEdge!.tags).toContain("write");
      expect(writeEdge!.label).toBe("W");
      // W/R markers are machine-generated, not authored .krs labels.
      expect(writeEdge!.syntheticLabel).toBe(true);

      const readEdge = view.childEdges.find(
        (e) => e.from === "QueryOrder" && e.to === "OrderDB.OrderTable",
      );
      expect(readEdge).toBeDefined();
      expect(readEdge!.tags).toContain("read");
      expect(readEdge!.label).toBe("R");
      expect(readEdge!.syntheticLabel).toBe(true);
    });

    it("propagates the resource row #<id> to the synthesized edge as authorId", () => {
      const krs = `
system ECPlatform {
  database OrderDB {
    table OrderTable {}
  }
  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable #placeOrderWrite {
          operations create
        }
      }
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, ["ECPlatform", "OrderService", "Order"]);

      const edge = view.childEdges.find(
        (e) => e.from === "PlaceOrder" && e.to === "OrderDB.OrderTable",
      );
      expect(edge).toBeDefined();
      expect(edge!.authorId).toBe("placeOrderWrite");
    });

    it("uses last-wins classification when the same (usecase, resource) pair is declared twice", () => {
      // Authors can override an earlier classification by re-stating the
      // resource with different operations later in the same usecase block,
      // mirroring how cascading stylesheets resolve conflicts.
      const krs = `
system ECPlatform {
  database OrderDB {
    table OrderTable { label "注文テーブル" }
  }
  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable {
          operations read
        }
        resource OrderDB.OrderTable {
          operations create
        }
      }
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, ["ECPlatform", "OrderService", "Order"]);

      const edges = view.childEdges.filter(
        (e) => e.from === "PlaceOrder" && e.to === "OrderDB.OrderTable",
      );
      expect(edges).toHaveLength(1);
      // Last declaration (operations create) wins → write classification.
      expect(edges[0].tags).toContain("write");
      expect(edges[0].label).toBe("W");
    });

    it("deduplicates resource nodes referenced by multiple usecases", () => {
      const krs = `
system ECPlatform {
  database OrderDB {
    table OrderTable { label "注文テーブル" }
  }
  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable
      }
      usecase UpdateOrder {
        resource OrderDB.OrderTable
      }
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, ["ECPlatform", "OrderService", "Order"]);

      const tableNodes = view.childNodes.filter((n) => n.id === "OrderDB.OrderTable");
      expect(tableNodes).toHaveLength(1);

      const edgeKeys = view.childEdges.map((e) => `${e.from}->${e.to}`);
      expect(edgeKeys).toContain("PlaceOrder->OrderDB.OrderTable");
      expect(edgeKeys).toContain("UpdateOrder->OrderDB.OrderTable");
    });

    it("deduplicates edges when same resource is declared twice in one usecase", () => {
      const krs = `
system ECPlatform {
  database OrderDB {
    table OrderTable { label "注文テーブル" }
  }
  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable
        resource OrderDB.OrderTable
      }
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, ["ECPlatform", "OrderService", "Order"]);

      const edges = view.childEdges.filter(
        (e) => e.from === "PlaceOrder" && e.to === "OrderDB.OrderTable",
      );
      expect(edges).toHaveLength(1);
    });

    it("does not promote inline resources without dot-notation ref", () => {
      const systems = parseSystem(FULL_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce", "Order"]);

      // FULL_KRS uses inline resources (no dot-notation), so childNodes should be usecases only
      const ids = view.childNodes.map((n) => n.id);
      expect(ids).toEqual(["PlaceOrder", "CancelOrder"]);
    });

    it("does not affect non-domain views", () => {
      const systems = parseSystem(INFRA_KRS);
      // Service view — no resource promotion
      const serviceView = extractView(systems, ["ECPlatform", "OrderService"]);
      const ids = serviceView.childNodes.map((n) => n.id);
      expect(ids).not.toContain("OrderDB.OrderTable");
    });
  });

  describe("applyInferredTags via childNodes", () => {
    it("injects inferred tag into resource nodes with dot-notation ref and no explicit tags", () => {
      const systems = parseSystem(INFRA_KRS);
      const view = extractView(systems, ["ECPlatform", "OrderService"]);

      const domainNode = view.childNodes.find((n) => n.id === "Order");
      expect(domainNode).toBeDefined();
      const usecaseNode = domainNode!.children.find((n) => n.id === "PlaceOrder");
      expect(usecaseNode).toBeDefined();
      const tableResource = usecaseNode!.children.find((n) => n.id === "OrderDB.OrderTable");
      expect(tableResource).toBeDefined();
      expect(tableResource!.tags).toContain("table");

      const queueResource = usecaseNode!.children.find((n) => n.id === "EventBus.OrderCreated");
      expect(queueResource).toBeDefined();
      expect(queueResource!.tags).toContain("queue");
    });

    it("does not override explicit tags on resource nodes", () => {
      const krs = `
system ECPlatform {
  database OrderDB {
    table OrderTable { label "注文テーブル" }
  }
  service OrderService {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable [custom]
      }
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, ["ECPlatform", "OrderService"]);

      const domainNode = view.childNodes.find((n) => n.id === "Order");
      const usecaseNode = domainNode!.children.find((n) => n.id === "PlaceOrder");
      const tableResource = usecaseNode!.children.find((n) => n.id === "OrderDB.OrderTable");
      expect(tableResource).toBeDefined();
      // explicit tag "custom" must be preserved, not replaced
      expect(tableResource!.tags).toEqual(["custom"]);
    });
  });

  describe("domain-to-domain edges", () => {
    // The edge sits in `Order`, the domain it starts from: the origin-scope
    // rule binds a domain-block edge to its own block id, and the spelling that
    // breaks it is an `edge-source-mismatch` error that draws nowhere (#2501).
    const INTRA_SERVICE_KRS = `
system ECPlatform {
  service ECommerce {
    domain Order {
      Order -> Billing "generate invoice"
      usecase PlaceOrder
    }
    domain Billing {
    }
  }
}
`;

    const CROSS_SERVICE_KRS = `
system ECPlatform {
  service ECommerce {
    domain Contract { label "契約" }
  }
  service BillingService {
    domain Billing {
      Billing -> Contract "creates from contract"
    }
  }
}
`;

    const CROSS_SERVICE_WITH_EXPLICIT_KRS = `
system ECPlatform {
  service ECommerce {
    domain Contract { label "契約" }
  }
  service BillingService {
    domain Billing {
      Billing -> Contract "creates from contract"
    }
  }
  BillingService -> ECommerce "explicit"
}
`;

    it("excludes domain edges where edge.from is not a domain child of the service", () => {
      const krs = `
system ECPlatform {
  service ECommerce {
    domain Order {
      usecase PlaceOrder
    }
    domain Billing {
      ExternalDomain -> Billing "should be excluded"
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, ["ECPlatform", "ECommerce"]);
      const spurious = view.childEdges.find(
        (e) => e.from === "ExternalDomain" && e.to === "Billing",
      );
      expect(spurious).toBeUndefined();
    });

    it("surfaces intra-service domain edges in service view", () => {
      const systems = parseSystem(INTRA_SERVICE_KRS);
      const view = extractView(systems, ["ECPlatform", "ECommerce"]);
      const edge = view.childEdges.find((e) => e.from === "Order" && e.to === "Billing");
      expect(edge).toBeDefined();
      expect(edge!.label).toBe("generate invoice");
    });

    it("derives implicit service edge from cross-service domain edge in system view", () => {
      const systems = parseSystem(CROSS_SERVICE_KRS);
      const view = extractView(systems, []);
      const implicit = view.childEdges.find(
        (e) => e.from === "BillingService" && e.to === "ECommerce",
      );
      expect(implicit).toBeDefined();
      expect(implicit!.tags).toContain("implicit");
      expect(implicit!.label).toBe("creates from contract");
    });

    it("does not derive implicit service edge when explicit edge in same direction already exists", () => {
      const systems = parseSystem(CROSS_SERVICE_WITH_EXPLICIT_KRS);
      const view = extractView(systems, []);
      const implicitEdges = view.childEdges.filter(
        (e) => e.from === "BillingService" && e.to === "ECommerce" && e.tags.includes("implicit"),
      );
      expect(implicitEdges).toHaveLength(0);
    });

    it("aggregates multiple cross-service domain edges into one implicit edge with count label", () => {
      const krs = `
system ECPlatform {
  service ECommerce {
    domain Contract {}
    domain Order {}
  }
  service BillingService {
    domain Billing {
      Billing -> Contract "from contract"
      Billing -> Order "from order"
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);
      const implicit = view.childEdges.filter(
        (e) => e.from === "BillingService" && e.to === "ECommerce" && e.tags.includes("implicit"),
      );
      expect(implicit).toHaveLength(1);
      expect(implicit[0].label).toBe("2 domain edges");
      // The count label is machine-generated.
      expect(implicit[0].syntheticLabel).toBe(true);
    });

    it("does not attribute a constituent's prose to the aggregate (#2543)", () => {
      // An aggregate is not any one of the edges it folds. Its label is already
      // machine-generated; carrying the first constituent's `description` would
      // put that prose on a bundle it does not describe. The constituents stay
      // readable through the detail map.
      const krs = `
system ECPlatform {
  service ECommerce {
    domain Contract {}
    domain Order {}
  }
  service BillingService {
    domain Billing {
      Billing -> Contract {
        description "only true of Billing -> Contract"
        link "https://runbook.example.com/contract" "Runbook"
      }
      Billing -> Order "from order"
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);
      const implicit = view.childEdges.filter(
        (e) => e.from === "BillingService" && e.to === "ECommerce" && e.tags.includes("implicit"),
      );
      expect(implicit).toHaveLength(1);
      expect(implicit[0].label).toBe("2 domain edges");
      expect(implicit[0].description).toBeUndefined();
      expect(implicit[0].links).toBeUndefined();
    });

    // Slice B (#2544). Prose and membership fold in opposite directions, and
    // this pair is what states the difference: prose describes one edge, so an
    // aggregate cannot claim it; membership is a set, so the union *is* true of
    // the bundle. Dropping it would leave a folded edge dim while a folded node
    // in the same facet lights up.
    it("unions the facets of the edges it aggregates (#2544)", () => {
      const krs = `
facet pii {}
facet pci {}
system ECPlatform {
  service ECommerce {
    domain Contract {}
    domain Order {}
  }
  service BillingService {
    domain Billing {
      Billing -> Contract { facets pii }
      Billing -> Order { facets pci }
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);
      const implicit = view.childEdges.filter(
        (e) => e.from === "BillingService" && e.to === "ECommerce" && e.tags.includes("implicit"),
      );
      expect(implicit).toHaveLength(1);
      expect(implicit[0].label).toBe("2 domain edges");
      expect(implicit[0].facets).toEqual(["pii", "pci"]);
    });

    it("leaves an aggregate's facets undefined when no constituent declares any (#2544)", () => {
      const krs = `
system ECPlatform {
  service ECommerce {
    domain Contract {}
    domain Order {}
  }
  service BillingService {
    domain Billing {
      Billing -> Contract "from contract"
      Billing -> Order "from order"
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);
      const implicit = view.childEdges.filter(
        (e) => e.from === "BillingService" && e.to === "ECommerce" && e.tags.includes("implicit"),
      );
      expect(implicit[0].facets).toBeUndefined();
    });

    it("keeps the prose when a single cross-service domain edge passes through (#2543)", () => {
      // A 1:1 passthrough keeps the authored label, so it keeps the authored
      // prose with it — the implicit edge *is* that one edge, re-anchored.
      const krs = `
system ECPlatform {
  service ECommerce {
    domain Contract {}
  }
  service BillingService {
    domain Billing {
      Billing -> Contract {
        label       "from contract"
        description "at-least-once"
      }
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);
      const implicit = view.childEdges.filter(
        (e) => e.from === "BillingService" && e.to === "ECommerce" && e.tags.includes("implicit"),
      );
      expect(implicit).toHaveLength(1);
      expect(implicit[0].label).toBe("from contract");
      expect(implicit[0].description).toBe("at-least-once");
    });

    it("keeps the authored label (no syntheticLabel) when a single domain edge passes through", () => {
      const krs = `
system ECPlatform {
  service ECommerce {
    domain Contract {}
  }
  service BillingService {
    domain Billing {
      Billing -> Contract "from contract"
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);
      const implicit = view.childEdges.filter(
        (e) => e.from === "BillingService" && e.to === "ECommerce" && e.tags.includes("implicit"),
      );
      expect(implicit).toHaveLength(1);
      expect(implicit[0].label).toBe("from contract");
      expect(implicit[0].syntheticLabel).toBeUndefined();
    });

    it("populates implicitEdgeDetails with DomainEdgeDetail for aggregated edges", () => {
      const krs = `
system ECPlatform {
  service ECommerce {
    domain Contract { label "The Contract" }
    domain Order { label "Order Domain" }
  }
  service BillingService {
    domain Billing {
      label "Billing Domain"
      Billing -> Contract "from contract"
      Billing -> Order "from order"
    }
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);
      // Two sync edges → grouped under BillingService->ECommerce#sync
      const key = "BillingService->ECommerce#sync";
      expect(view.implicitEdgeDetails.has(key)).toBe(true);
      const details = view.implicitEdgeDetails.get(key)!;
      expect(details).toHaveLength(2);
      const detail0 = details[0];
      expect(detail0.fromDomainId).toBe("Billing");
      expect(detail0.fromDomainLabel).toBe("Billing Domain");
      expect(detail0.toDomainId).toBe("Contract");
      expect(detail0.toDomainLabel).toBe("The Contract");
      expect(detail0.label).toBe("from contract");
    });

    it("derives separate implicit edges for sync and async cross-service domain edges", () => {
      const krs = `
system OrderSystem {
  service LegacyService {
    domain LegacyContract {
      LegacyContract -> Billing "sync call"
    }
  }
  service NewService {
    domain NewContract {
      NewContract --> Notification "async event"
    }
  }
  service BillingService {
    domain Billing {}
  }
  service NotificationService {
    domain Notification {}
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);
      const syncEdge = view.childEdges.find(
        (e) =>
          e.from === "LegacyService" && e.to === "BillingService" && e.tags.includes("implicit"),
      );
      const asyncEdge = view.childEdges.find(
        (e) =>
          e.from === "NewService" && e.to === "NotificationService" && e.tags.includes("implicit"),
      );
      expect(syncEdge).toBeDefined();
      expect(syncEdge!.kind).toBe("sync");
      expect(asyncEdge).toBeDefined();
      expect(asyncEdge!.kind).toBe("async");
    });

    it("splits implicit edges by kind when both sync and async exist between the same service pair", () => {
      const krs = `
system MixedSystem {
  service ServiceA {
    domain DomainA {
      DomainA -> DomainB "sync"
      DomainA --> DomainB "async"
    }
  }
  service ServiceB {
    domain DomainB {}
  }
}
`;
      const systems = parseSystem(krs);
      const view = extractView(systems, []);
      const implicit = view.childEdges.filter(
        (e) => e.from === "ServiceA" && e.to === "ServiceB" && e.tags.includes("implicit"),
      );
      expect(implicit).toHaveLength(2);
      const kinds = implicit.map((e) => e.kind).sort();
      expect(kinds).toEqual(["async", "sync"]);
    });

    describe("ghost domains in service drill-down view", () => {
      it("includes outgoing ghost domain when drilling into source service", () => {
        const systems = parseSystem(CROSS_SERVICE_KRS);
        const view = extractView(systems, ["ECPlatform", "BillingService"]);
        expect(view.ghostDomains).toHaveLength(1);
        expect(view.ghostDomains[0].node.id).toBe("Contract");
        expect(view.ghostDomains[0].parentServiceLabel).toBe("ECommerce");
      });

      it("includes incoming ghost domain when drilling into target service", () => {
        const systems = parseSystem(CROSS_SERVICE_KRS);
        const view = extractView(systems, ["ECPlatform", "ECommerce"]);
        expect(view.ghostDomains).toHaveLength(1);
        expect(view.ghostDomains[0].node.id).toBe("Billing");
        expect(view.ghostDomains[0].parentServiceLabel).toBe("BillingService");
      });

      it("includes the cross-service edge in ghostDomainEdges", () => {
        const systems = parseSystem(CROSS_SERVICE_KRS);
        const view = extractView(systems, ["ECPlatform", "BillingService"]);
        expect(view.ghostDomainEdges).toHaveLength(1);
        expect(view.ghostDomainEdges[0].from).toBe("Billing");
        expect(view.ghostDomainEdges[0].to).toBe("Contract");
      });

      it("does not include ghost domains at system view level", () => {
        const systems = parseSystem(CROSS_SERVICE_KRS);
        const view = extractView(systems, []);
        expect(view.ghostDomains).toHaveLength(0);
        expect(view.ghostDomainEdges).toHaveLength(0);
      });

      it("does not include ghost domains at domain view level", () => {
        const systems = parseSystem(CROSS_SERVICE_KRS);
        const view = extractView(systems, ["ECPlatform", "BillingService", "Billing"]);
        expect(view.ghostDomains).toHaveLength(0);
        expect(view.ghostDomainEdges).toHaveLength(0);
      });

      it("deduplicates ghost domains when multiple edges point to same foreign domain", () => {
        const krs = `
system ECPlatform {
  service ECommerce {
    domain Contract { label "契約" }
  }
  service BillingService {
    domain Billing {
      Billing -> Contract "creates from"
    }
    domain Invoice {
      Invoice -> Contract "references"
    }
  }
}
`;
        const systems = parseSystem(krs);
        const view = extractView(systems, ["ECPlatform", "BillingService"]);
        // Contract appears only once even though two domains reference it
        const contractGhosts = view.ghostDomains.filter((gd) => gd.node.id === "Contract");
        expect(contractGhosts).toHaveLength(1);
        // But both edges should be present
        expect(view.ghostDomainEdges).toHaveLength(2);
      });

      it("uses parent service label when available", () => {
        const krs = `
system ECPlatform {
  service ECommerce {
    label "EC Commerce"
    domain Contract {}
  }
  service BillingService {
    domain Billing {
      Billing -> Contract "creates from"
    }
  }
}
`;
        const systems = parseSystem(krs);
        const view = extractView(systems, ["ECPlatform", "BillingService"]);
        expect(view.ghostDomains[0].parentServiceLabel).toBe("EC Commerce");
      });
    });
  });

  // An edge declared inside a `service` block originates from that service
  // (spec § Edge origin scope), so it draws on the canvas where the service is
  // a node — the root system view and the system drill-down — exactly like the
  // system-scope spelling of the same dependency.
  describe("service-anchored edges (#2223)", () => {
    const spellings = (view: { childEdges: KrsEdge[] }) =>
      view.childEdges.map((e) => `${e.from}->${e.to}`);

    it("renders on the root system view and on the system drill-down", () => {
      const systems = parseSystem(`
system T {
  service S1 {
    S1 -> S2 "calls"
    domain A { usecase u {} }
  }
  service S2 { domain B { usecase v {} } }
}
`);
      expect(spellings(extractView(systems, []))).toContain("S1->S2");
      expect(spellings(extractView(systems, ["T"]))).toContain("S1->S2");
      const rendered = extractView(systems, []).childEdges.find((e) => e.to === "S2");
      expect(rendered?.label).toBe("calls");
    });

    it("renders the implicit-source spelling (`-> S2`) the same way", () => {
      const systems = parseSystem(`
system T {
  service S1 {
    -> S2
    domain A { usecase u {} }
  }
  service S2 { domain B { usecase v {} } }
}
`);
      expect(spellings(extractView(systems, []))).toContain("S1->S2");
    });

    it("renders an async edge to an external sibling service", () => {
      const systems = parseSystem(`
system T {
  service S1 {
    S1 --> Pay
    domain A { usecase u {} }
  }
  service Pay [external] {}
}
`);
      const edge = extractView(systems, []).childEdges.find((e) => e.to === "Pay");
      expect(edge?.kind).toBe("async");
    });

    it("keeps a sync and an async edge between the same pair as two edges", () => {
      const systems = parseSystem(`
system T {
  service S1 {
    S1 -> S2 "command"
    S1 --> S2 "event"
    domain A { usecase u {} }
  }
  service S2 { domain B { usecase v {} } }
}
`);
      const pair = extractView(systems, []).childEdges.filter(
        (e) => e.from === "S1" && e.to === "S2",
      );
      expect(pair.map((e) => e.kind).sort()).toEqual(["async", "sync"]);
    });

    it("suppresses the implicit service edge derived for the same pair", () => {
      const systems = parseSystem(`
system T {
  service S1 {
    S1 -> S2
    domain A { A -> B }
  }
  service S2 { domain B { usecase v {} } }
}
`);
      const edges = extractView(systems, []).childEdges.filter(
        (e) => e.from === "S1" && e.to === "S2",
      );
      expect(edges).toHaveLength(1);
      expect(edges[0].tags).not.toContain("implicit");
    });

    it("does not render an endpoint that is not a peer at the declaring scope", () => {
      // `B` is a domain of another service — reported by
      // `edge-endpoint-not-at-scope`, not drawn here.
      const systems = parseSystem(`
system T {
  service S1 {
    S1 -> B
    domain A { usecase u {} }
  }
  service S2 { domain B { usecase v {} } }
}
`);
      expect(spellings(extractView(systems, []))).not.toContain("S1->B");
      expect(spellings(extractView(systems, ["T"]))).not.toContain("S1->B");
    });

    it("does not render an edge whose source is not the declaring service (#2501)", () => {
      // `S1`'s block names `S2` as the source, which the origin-scope rule
      // forbids: the parser keeps the edge for recovery but rejects it with an
      // `edge-source-mismatch` error, so no canvas may draw it.
      const systems = parseSystem(`
system T {
  service S1 {
    S2 -> S3 "leaked"
    domain A { usecase u {} }
  }
  service S2 { domain B { usecase v {} } }
  service S3 { domain C { usecase w {} } }
}
`);
      expect(spellings(extractView(systems, []))).not.toContain("S2->S3");
      expect(spellings(extractView(systems, ["T"]))).not.toContain("S2->S3");
    });

    it("does not render an edge whose source is not the declaring domain (#2501)", () => {
      // The same rule on the intra-service domain pass, which predates #2223.
      const systems = parseSystem(`
system T {
  service S1 {
    domain A { usecase u {} }
    domain B { usecase v {} }
    domain C { A -> B
      usecase w {}
    }
  }
}
`);
      expect(spellings(extractView(systems, ["T", "S1"]))).not.toContain("A->B");
    });

    it("still renders a foreign-sourced edge from a block with no origin-scope rule (#2501)", () => {
      // `client` is not one of the kinds the parser binds to its block id, so
      // this edge carries no diagnostic — dropping it would be a silent drop.
      const systems = parseSystem(`
system T {
  client W [web] {
    S1 -> S2
  }
  service S1 { domain A { usecase u {} } }
  service S2 { domain B { usecase v {} } }
}
`);
      expect(spellings(extractView(systems, []))).toContain("S1->S2");
    });

    it("does not lift a foreign-sourced block edge into the system-scope machinery (#2501)", () => {
      // `withChildAnchoredEdges` feeds cross-system edges, ghosts and the
      // multi-system layout, and carries no dedup of its own. Lifting an edge
      // that is not anchored at its block draws a second parallel arrow beside
      // the system-scope edge it duplicates, and attributes a cross-system call
      // to a service that never declared one.
      const systems = parseSystem(`
system T {
  S1 -> S2
  client W [web] {
    S1 -> S2
    S1 -> U.S3
  }
  service S1 { domain A { usecase u {} } }
  service S2 { domain B { usecase v {} } }
}
system U {
  service S3 { domain C { usecase w {} } }
}
`);
      const root = extractView(systems, []);
      expect(layout(root).edges.filter((e) => e.from === "S1" && e.to === "S2")).toHaveLength(1);
      expect(root.crossSystemEdges.map((e) => `${e.from}->${e.to}`)).not.toContain("S1->U.S3");
      expect(
        extractView(systems, ["U", "S3"]).callerGhostSystems.map((g) => g.systemNode.id),
      ).toEqual([]);
    });

    it("feeds the ghost-system machinery for a qualified cross-system target", () => {
      const systems = parseSystem(`
system T {
  service S1 {
    S1 -> U.S3
    domain A { usecase u {} }
  }
}
system U {
  service S3 { domain C { usecase w {} } }
}
`);
      // Root view: the cross-system edge is collected like a system-scope one.
      expect(extractView(systems, []).crossSystemEdges.map((e) => `${e.from}->${e.to}`)).toContain(
        "S1->U.S3",
      );
      // Source service view: the target system appears as a ghost.
      const source = extractView(systems, ["T", "S1"]);
      expect(source.ghostSystems.map((gs) => gs.systemNode.id)).toEqual(["U"]);
      expect(source.ghostSystemEdges).toHaveLength(1);
      // Target service view: the caller appears as a caller ghost.
      const target = extractView(systems, ["U", "S3"]);
      expect(target.callerGhostSystems.map((gs) => gs.systemNode.id)).toEqual(["T"]);
      expect(target.callerGhostSystemEdges.map((e) => `${e.from}->${e.to}`)).toEqual(["T.S1->S3"]);
    });

    it("surfaces a ghost user for a service-anchored edge to a user", () => {
      const systems = parseSystem(`
system T {
  user Ops {}
  service S1 {
    S1 -> Ops
    domain A { usecase u {} }
  }
}
`);
      const view = extractView(systems, ["T", "S1"]);
      expect(view.ghostUsers.map((u) => u.key)).toEqual(["Ops"]);
    });

    it("renders between orphan services on the unassigned canvas", () => {
      const parsed = Parser.parse(`
service S1 {
  S1 -> S2
  domain A { usecase u {} }
}
service S2 { domain B { usecase v {} } }
`).value;
      // The SVG path wraps orphans into the `__unassigned__` pseudo-system…
      const wrapped = withUnassignedSystem(parsed);
      expect(spellings(extractView(wrapped, []))).toContain("S1->S2");
      // …and the drawio path passes them alongside an empty systems list.
      expect(spellings(extractView([], [], parsed.services))).toContain("S1->S2");
    });

    it("keeps entity relations out of the domain drill-down", () => {
      // Entity relations belong to the entity view; the anchored-edge pass
      // must not lift them onto a canvas that draws no entity nodes.
      const systems = parseSystem(`
system T {
  service S1 {
    domain D {
      entity Order { -> Customer }
      entity Customer {}
      usecase u {}
    }
  }
}
`);
      expect(extractView(systems, ["T", "S1", "D"]).childEdges).toHaveLength(0);
    });
  });
});

describe("resource → entity transitive derivation (#1908)", () => {
  function systemEdges(krs: string): string[] {
    const view = extractView(parseSystem(krs), []);
    return view.childEdges.map((e) => `${e.from}->${e.to}`);
  }

  it("derives a service→database edge through usecase → entity → table → database", () => {
    const edges = systemEdges(`
system EC {
  service OrderService {
    domain Ordering {
      entity Order { table OrderDB.orders }
      usecase PlaceOrder {
        resource Order
      }
    }
  }
  database OrderDB { table orders }
}
    `);
    expect(edges).toContain("OrderService->OrderDB");
  });

  it("resolves an entity across service boundaries for the service→database edge", () => {
    const edges = systemEdges(`
system EC {
  service OrderService {
    domain Ordering {
      usecase PlaceOrder {
        resource Customer
      }
    }
  }
  service CustomerService {
    domain Customers {
      entity Customer { table CustomerDB.customers }
    }
  }
  database CustomerDB { table customers }
}
    `);
    expect(edges).toContain("OrderService->CustomerDB");
  });

  it("does not double-count a physical and an entity-mediated reference to the same store", () => {
    const edges = systemEdges(`
system EC {
  service OrderService {
    domain Ordering {
      entity Order { table OrderDB.orders }
      usecase PlaceOrder {
        resource Order
        resource OrderDB.orders
      }
    }
  }
  database OrderDB { table orders }
}
    `);
    expect(edges.filter((e) => e === "OrderService->OrderDB")).toHaveLength(1);
  });

  it("derives no store edge when the resolved entity has no physical mapping", () => {
    const edges = systemEdges(`
system EC {
  service OrderService {
    domain Ordering {
      entity Order {}
      usecase PlaceOrder {
        resource Order
      }
    }
  }
  database OrderDB { table orders }
}
    `);
    expect(edges).not.toContain("OrderService->OrderDB");
  });

  it("does not duplicate a node id in a system-less domain drill-down (entity + bare resource share an id)", () => {
    // No `system` block → the orphan drill-down branch. The domain owns both an
    // `entity Order` and a `usecase` with `resource Order`; the entity must be
    // filtered so it does not collide with the promoted resource of the same id.
    const parsed = Parser.parse(`
domain Ordering {
  entity Order { table OrderDB.orders }
  usecase PlaceOrder {
    resource Order
  }
}
    `).value;
    const view = extractView(parsed.systems, ["Ordering"], parsed.domains, parsed.services);
    const ids = view.childNodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length); // no duplicate node ids
    // The entity is excluded from the usecase view; the resource is promoted.
    expect(view.childNodes.filter((n) => n.id === "Order")).toHaveLength(1);
    expect(view.childNodes.find((n) => n.id === "Order")?.kind).toBe("resource");
  });

  it("synthesizes a read/write usecase→resource edge for a bare entity-resolved resource", () => {
    const systems = parseSystem(`
system EC {
  service OrderService {
    domain Ordering {
      entity Order { table OrderDB.orders }
      usecase PlaceOrder {
        resource Order {
          operations create, read
        }
      }
    }
  }
  database OrderDB { table orders }
}
    `);
    // Domain drill-down promotes the resource and tags the edge write-dominant.
    const view = extractView(systems, ["EC", "OrderService", "Ordering"]);
    const edge = view.childEdges.find((e) => e.from === "PlaceOrder" && e.to === "Order");
    expect(edge).toBeDefined();
    expect(edge?.tags).toContain("write");
    expect(edge?.label).toBe("W");
  });
});

describe("store-scoped ER projection onto a database canvas (#2721)", () => {
  // Two domains, both mapping into OrderDB; Billing maps into a second store;
  // Audit is tableless by design.
  const KRS = `
system EC {
  service OrderService {
    domain Ordering {
      entity Order {
        table OrderDB.orders
        Order -> LineItem "has"
        Order -> Customers.Customer "placed by"
        Order --> Shipping.Shipment "ships as"
        Order -> Customer "bare cross-domain"
        Order -> Billing.Invoice "billed by"
        Order -> AuditEntry "audited by"
      }
      entity LineItem { table OrderDB.line_items }
      entity AuditEntry {}
    }
  }
  service CustomerService {
    domain Customers {
      entity Customer { table OrderDB.customers }
    }
    domain Shipping {
      entity Shipment { table OrderDB.shipments }
    }
    domain Billing {
      entity Invoice { table BillingDB.invoices }
    }
  }
  database OrderDB {
    table orders {}
    table line_items {}
    table customers {}
    table shipments {}
  }
  database BillingDB {
    table invoices {}
  }
}
`;
  const storeEdges = (krs: string, path: string[]) =>
    extractView(parseSystem(krs), path).childEdges.map(
      (e) => `${e.from}-${e.kind}->${e.to}${e.tags.includes("projected") ? " [projected]" : ""}`,
    );

  it("projects a relation whose endpoints both map into the store, tagged [projected] (TC-A1)", () => {
    const edges = storeEdges(KRS, ["EC", "OrderDB"]);
    expect(edges).toContain("orders-sync->line_items [projected]");
  });

  it("keeps the relation's label and kind: an async relation stays async (TC-A2, TPL-510)", () => {
    const slice = extractView(parseSystem(KRS), ["EC", "OrderDB"]);
    const ships = slice.childEdges.find((e) => e.from === "orders" && e.to === "shipments");
    expect(ships?.kind).toBe("async");
    expect(ships?.label).toBe("ships as");
    const has = slice.childEdges.find((e) => e.from === "orders" && e.to === "line_items");
    expect(has?.kind).toBe("sync");
    expect(has?.label).toBe("has");
  });

  it("resolves a qualified cross-domain target and drops a bare one (TC-A3, TPL-1936)", () => {
    const edges = storeEdges(KRS, ["EC", "OrderDB"]);
    // `Order -> Customers.Customer` resolves; `Order -> Customer` (bare, foreign) does not,
    // so exactly one orders → customers edge exists.
    expect(edges.filter((e) => e.startsWith("orders-sync->customers"))).toEqual([
      "orders-sync->customers [projected]",
    ]);
  });

  it("does not project a relation to a tableless entity (TC-A4, TPL-2585)", () => {
    const slice = extractView(parseSystem(KRS), ["EC", "OrderDB"]);
    expect(slice.childEdges.some((e) => e.to === "AuditEntry" || e.from === "AuditEntry")).toBe(
      false,
    );
  });

  it("puts a relation mapping into two different stores on neither canvas (TC-A5)", () => {
    expect(storeEdges(KRS, ["EC", "OrderDB"]).some((e) => e.includes("invoices"))).toBe(false);
    expect(storeEdges(KRS, ["EC", "BillingDB"])).toEqual([]);
  });

  it("does not duplicate an authored table edge for the same ordered pair (TC-A6)", () => {
    const krs = KRS.replace("table orders {}", 'table orders { orders -> line_items "fk" }');
    const edges = storeEdges(krs, ["EC", "OrderDB"]);
    expect(edges.filter((e) => e.includes("line_items"))).toEqual(["orders-sync->line_items"]);
  });

  it("does not project a relation whose source is not the declaring entity (#2501)", () => {
    const krs = `
system EC {
  service S {
    domain D {
      entity A { table DB.a }
      entity B {
        table DB.b
        A -> B "backwards"
      }
    }
  }
  database DB { table a {} table b {} }
}
`;
    expect(storeEdges(krs, ["EC", "DB"])).toEqual([]);
  });

  it("projects onto a top-level database from an orphan domain, as `translate --from db` emits (TC-A7)", () => {
    const krs = `
database OrderDB {
  table OrdersTable { label "orders" }
  table CustomersTable { label "customers" }
}
domain OrderDB {
  entity Orders {
    table OrderDB.OrdersTable
    Orders -> Customers [inferred]
  }
  entity Customers { table OrderDB.CustomersTable }
}
`;
    // A no-system file reaches the store canvas through the `__unassigned__`
    // pseudo-system, which is what the renderer hands to extractView.
    const slice = extractView(withUnassignedSystem(Parser.parse(krs).value), ["OrderDB"]);
    expect(slice.childEdges.map((e) => `${e.from}->${e.to}`)).toEqual([
      "OrdersTable->CustomersTable",
    ]);
    expect(slice.childEdges[0].tags).toEqual(["inferred", "projected"]);
  });

  it("leaves a non-database container untouched", () => {
    const slice = extractView(parseSystem(KRS), ["EC", "OrderService"]);
    expect(slice.childEdges.some((e) => e.tags.includes("projected"))).toBe(false);
  });

  describe("union with the edges the .krs records (#2722)", () => {
    // Recorded on the leaves, as `translate --from db` emits them; the same
    // pairs are asserted by the entity layer with labels.
    const RECORDED = (ordersBlock: string) => `
system EC {
  service S {
    domain Ordering {
      entity Order {
        table OrderDB.orders
        Order --> LineItem "has"
        Order -> Customer "placed by"
        Order -> Product "contains"
      }
      entity LineItem { table OrderDB.line_items }
      entity Customer { table OrderDB.customers }
      entity Product {
        table OrderDB.products
        Product -> Order "sold in"
      }
    }
  }
  database OrderDB {
    table orders { ${ordersBlock} }
    table line_items {}
    table customers {}
    table products {}
  }
}
`;
    const edgesOf = (krs: string) =>
      extractView(parseSystem(krs), ["EC", "OrderDB"]).childEdges.map((e) => ({
        pair: `${e.from}->${e.to}`,
        kind: e.kind,
        label: e.label,
        projected: e.tags.includes("projected"),
      }));

    it("draws one edge per pair, as recorded, labelled from the relation (TC-B4)", () => {
      const edges = edgesOf(RECORDED("orders -> customers"));
      const cust = edges.filter((e) => e.pair === "orders->customers");
      expect(cust).toEqual([
        { pair: "orders->customers", kind: "sync", label: "placed by", projected: false },
      ]);
    });

    it("keeps a written label over the relation's (TC-B4)", () => {
      const edges = edgesOf(RECORDED('orders -> customers "fk"'));
      expect(edges.find((e) => e.pair === "orders->customers")?.label).toBe("fk");
    });

    it("keeps the recorded kind when the relation's differs (TC-B5)", () => {
      // `Order --> LineItem` over a recorded `orders -> line_items`: the record's
      // `->` is a stated fact, so the surviving edge stays solid.
      const edges = edgesOf(RECORDED("orders -> line_items"));
      const li = edges.filter((e) => e.pair === "orders->line_items");
      expect(li).toEqual([
        { pair: "orders->line_items", kind: "sync", label: "has", projected: false },
      ]);
    });

    it("draws only the recorded side of an opposite-direction pair and does not move the label (TC-B6)", () => {
      // Recorded `products -> orders`, projected `orders -> products "contains"`
      // and `products -> orders "sold in"` (same direction as the record).
      const edges = edgesOf(
        RECORDED("").replace("table products {", "table products { products -> orders"),
      );
      expect(edges.filter((e) => e.pair === "orders->products")).toEqual([]);
      expect(edges.filter((e) => e.pair === "products->orders")).toEqual([
        { pair: "products->orders", kind: "sync", label: "sold in", projected: false },
      ]);
    });

    it("draws a hand-written untagged table edge exactly as a translated one — untagged, not [projected] (TC-B8)", () => {
      const edges = edgesOf(RECORDED("orders -> customers [inferred]"));
      const cust = edges.find((e) => e.pair === "orders->customers");
      expect(cust?.projected).toBe(false);
      const raw = extractView(parseSystem(RECORDED("orders -> customers [inferred]")), [
        "EC",
        "OrderDB",
      ]);
      expect(raw.childEdges.find((e) => e.to === "customers")?.tags).toEqual(["inferred"]);
    });

    it("does not draw a recorded table edge whose target is a leaf of another store (edge-endpoint-not-at-scope owns it)", () => {
      const krs = `
system EC {
  database OrderDB { table orders { orders -> ledger } }
  database LedgerDB { table ledger {} }
}
`;
      expect(extractView(parseSystem(krs), ["EC", "OrderDB"]).childEdges).toEqual([]);
    });
  });
});

describe("per-system-frame edge sets on the root view (#2756)", () => {
  const TWO_SYSTEMS = `
system Alpha {
  service Api { domain DA { usecase U { resource Store.T } } }
  database Store { table T }
}
system Beta {
  service Svc { domain DB { usecase V { resource BStore.T } } }
  database BStore { table T }
}
`;

  const pairs = (edges: readonly KrsEdge[]) => edges.map((e) => `${e.from}->${e.to}`);

  it("derives a frame for every system, not only the primary one", () => {
    const slice = extractView(parseSystem(TWO_SYSTEMS), []);
    expect([...slice.systemEdges!.keys()]).toEqual(["Alpha", "Beta"]);
    expect(pairs(slice.systemEdges!.get("Alpha")!.edges)).toEqual(["Api->Store"]);
    // This one used to be empty: the derivation helpers only ever ran on
    // `systems[0]`, so a second system's `resource` ref produced nothing at all.
    expect(pairs(slice.systemEdges!.get("Beta")!.edges)).toEqual(["Svc->BStore"]);
  });

  it("makes childEdges the union over the frames", () => {
    // `childEdges` is what `assignEdgeCanonicalIds` and `resolveStyles`'
    // `extraEdges` read, so the union is how a newly drawn derived edge gets a
    // canonical id and a resolved style. It is never a layout input on this path.
    const slice = extractView(parseSystem(TWO_SYSTEMS), []);
    expect(pairs(slice.childEdges)).toEqual(["Api->Store", "Svc->BStore"]);
    expect(pairs(slice.childEdges)).toEqual([
      ...pairs(slice.systemEdges!.get("Alpha")!.edges),
      ...pairs(slice.systemEdges!.get("Beta")!.edges),
    ]);
  });

  it("keeps each frame's implicit-edge constituents separate", () => {
    const slice = extractView(
      parseSystem(`
system Alpha {
  service Api {
    domain A1 { A1 -> A2 }
    domain A3 { A3 -> A2 }
  }
  service Other { domain A2 }
}
system Beta {
  service Api {
    domain B1 { B1 -> B2 }
    domain B3 { B3 -> B2 }
  }
  service Other { domain B2 }
}
`),
      [],
    );
    // Both frames aggregate an `Api`→`Other` pair, so the key is identical in
    // each. Held per frame, the two sets stay distinct; merged into one map they
    // would overwrite and the last system extracted would supply both.
    const key = "Api->Other#sync";
    const of = (sys: string) =>
      (slice.systemEdges!.get(sys)!.implicitEdgeDetails.get(key) ?? []).map(
        (d) => `${d.fromDomainId}->${d.toDomainId}`,
      );
    expect(of("Alpha")).toEqual(["A1->A2", "A3->A2"]);
    expect(of("Beta")).toEqual(["B1->B2", "B3->B2"]);
  });

  it("leaves frames off a drill-down view", () => {
    const slice = extractView(parseSystem(TWO_SYSTEMS), ["Alpha", "Api"]);
    expect(slice.systemEdges).toBeUndefined();
  });
});

describe("derived edges on every frame reach style resolution (#2756)", () => {
  // `compile.ts` hands `viewSlice.childEdges` to `resolveStyles` as `extraEdges`,
  // and that is the only way a derived edge gets a style at all: it has no
  // declaration in the model for the cascade to walk to. So making `childEdges`
  // the union over the frames is what keeps a newly drawn derived edge from
  // rendering with the default stroke instead of the `[implicit]` amber or the
  // `[async]` dash. The design doc calls this constraint the factor that decided
  // between the options, so it gets its own fence (TPL-1666's neighbour).
  const TWO_SYSTEMS_WITH_IMPLICIT = `
system Alpha {
  service Api { domain A1 { A1 -> A2 } }
  service Other { domain A2 }
}
system Beta {
  service Svc { domain B1 { B1 --> B2 } }
  service Peer { domain B2 }
}
`;

  it("resolves the implicit style for a non-primary system's derived edge", () => {
    const slice = extractView(parseSystem(TWO_SYSTEMS_WITH_IMPLICIT), []);
    const styles = resolveStyles(
      parseSystem(TWO_SYSTEMS_WITH_IMPLICIT),
      [getBuiltinStyleSheet()],
      undefined,
      undefined,
      undefined,
      slice.childEdges,
    );

    // Alpha's derived edge is sync, Beta's is async: both are `[implicit]`, so
    // both take the derivation colour, and only the async one is dashed. Before
    // the union, Beta's edge was not in `childEdges` at all and missed entirely.
    const alpha = styles.edges.get("Api->Other#sync");
    const beta = styles.edges.get("Svc->Peer#async");
    expect(alpha).toBeDefined();
    expect(beta).toBeDefined();
    expect(beta!.color).toBe(alpha!.color);
    expect(beta!.strokeStyle).toBe("dashed");
    expect(alpha!.strokeStyle).not.toBe("dashed");
  });
});
