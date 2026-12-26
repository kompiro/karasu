import { describe, it, expect } from "vitest";
import { compile, compileProject, buildAllViewsSvgDiffProject } from "./index.js";
import { InMemoryFileSystemProvider } from "./fs/in-memory-provider.js";
import { resolveStyles } from "./resolver/style-resolver.js";
import { StyleParser } from "./parser/style-parser.js";
import { getBuiltinStyleSheet } from "./builtins/default-style.js";
import { getIconThemeStyleSheet } from "./builtins/icon-theme.js";
import type { KrsNode, LinkEntry } from "./types/ast.js";

const DEPLOY_KRS = `
system "EC" {
  service "ECommerce" {}
}

deploy "prod" {
  oci "ec-app" { realizes = "ECommerce"; runtime = "node:20"; }
  lambda "mailer" {}
}
`;

const ORG_KRS_DISPLAY_MODE = `
organization "OrgA" {
  team "TeamA" {}
}
`;

describe("compileProject — diagramType org with displayMode", () => {
  it("accepts diagramType: org and displayMode: icon and returns SVG", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/index.krs", ORG_KRS_DISPLAY_MODE);
    const result = await compileProject("/index.krs", fs, {
      diagramType: "org",
      viewPath: [],
      displayMode: "icon",
    });
    expect(result.svg).toBeTruthy();
    expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    if (result.diagramType !== "org") throw new Error("expected org result");
    expect(result.nodePathIndex).toBeDefined();
  });
});

describe("compile — deploy view resolves labels for top-level orphan services (#1260)", () => {
  const ORPHAN_REALIZES_KRS = `
service "OrderService" { label "注文サービス" }

deploy "prod" {
  oci "order-app" { realizes = "OrderService"; runtime = "node:20"; }
}
`;

  it("renders the orphan service's declared label, not the bare id, in the deploy view", () => {
    const result = compile(ORPHAN_REALIZES_KRS, { diagramType: "deploy" });
    if (result.diagramType !== "deploy") throw new Error("expected deploy result");
    expect(result.svg).toContain("注文サービス");
    expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
  });
});

describe("compile — deploy diagram nodeMetadata", () => {
  it("populates nodeMetadata for deploy units", () => {
    const result = compile(DEPLOY_KRS, { diagramType: "deploy" });
    if (result.diagramType !== "deploy") throw new Error("expected deploy result");
    expect(result.nodeMetadata.size).toBeGreaterThan(0);
  });

  it("sets kind and label from unit id", () => {
    const result = compile(DEPLOY_KRS, { diagramType: "deploy" });
    if (result.diagramType !== "deploy") throw new Error("expected deploy result");
    const meta = result.nodeMetadata.get("ECommerce::ec-app");
    expect(meta).toBeDefined();
    expect(meta!.kind).toBe("oci");
    expect(meta!.label).toBe("ec-app");
  });

  it("sets runtime and realizes from unit properties", () => {
    const result = compile(DEPLOY_KRS, { diagramType: "deploy" });
    if (result.diagramType !== "deploy") throw new Error("expected deploy result");
    const meta = result.nodeMetadata.get("ECommerce::ec-app");
    expect(meta!.runtime).toBe("node:20");
    expect(meta!.realizes).toEqual(["ECommerce"]);
  });

  it("sets undefined for missing runtime and realizes", () => {
    const result = compile(DEPLOY_KRS, { diagramType: "deploy" });
    if (result.diagramType !== "deploy") throw new Error("expected deploy result");
    const meta = result.nodeMetadata.get("mailer");
    expect(meta).toBeDefined();
    expect(meta!.kind).toBe("lambda");
    expect(meta!.runtime).toBeUndefined();
    expect(meta!.realizes).toBeUndefined();
  });

  it("does not affect system view nodeMetadata", () => {
    const result = compile(DEPLOY_KRS, { diagramType: "system" });
    if (result.diagramType !== "system") throw new Error("expected system result");
    // deploy unit keys must not appear in system view
    expect(result.nodeMetadata.has("ec-app")).toBe(false);
    expect(result.nodeMetadata.has("mailer")).toBe(false);
  });
});

const MULTI_REALIZES_KRS = `
system ECPlatform {
  service OrderService {}
  service InventoryService {}
}

deploy Production {
  oci monolith {
    realizes OrderService
    realizes InventoryService
  }
}
`;

describe("compile — multi-realizes deploy unit", () => {
  it("renders monolith in both OrderService and InventoryService containers", () => {
    const result = compile(MULTI_REALIZES_KRS, { diagramType: "deploy" });
    if (result.diagramType !== "deploy") throw new Error("expected deploy result");
    expect(result.svg).toContain('data-container-id="OrderService"');
    expect(result.svg).toContain('data-container-id="InventoryService"');
    expect(result.svg).toContain('data-node-id="OrderService::monolith"');
    expect(result.svg).toContain('data-node-id="InventoryService::monolith"');
  });

  it("creates nodeMetadata entries for both compound keys", () => {
    const result = compile(MULTI_REALIZES_KRS, { diagramType: "deploy" });
    if (result.diagramType !== "deploy") throw new Error("expected deploy result");
    expect(result.nodeMetadata.has("OrderService::monolith")).toBe(true);
    expect(result.nodeMetadata.has("InventoryService::monolith")).toBe(true);
  });
});

const ORG_KRS = `
org "Eng" {
  system "API" {}
}
`;

const USER_STYLE = `service { color: #FF0000; }`;

const DOMAIN_NODE = {
  id: "MyDomain",
  kind: "domain",
  label: "MyDomain",
  tags: [] as string[],
  annotations: [] as string[],
  edges: [],
  children: [],
  properties: { links: [] as LinkEntry[] },
} as unknown as KrsNode;

const SERVICE_NODE = {
  id: "MyService",
  kind: "service",
  label: "MyService",
  tags: [] as string[],
  annotations: [] as string[],
  edges: [],
  children: [],
  properties: { links: [] as LinkEntry[] },
} as unknown as KrsNode;

const CLIENT_NODE = {
  id: "MyClient",
  kind: "client",
  label: "MyClient",
  tags: ["mobile"] as string[],
  annotations: [] as string[],
  edges: [],
  children: [],
  properties: { links: [] as LinkEntry[] },
} as unknown as KrsNode;

describe("Icon Mode — shape cascade priority (issue #279)", () => {
  it("icon theme last in cascade: url() shape wins over user box declaration", () => {
    // This is the correct cascade for icon mode: [builtin, user, iconTheme]
    // icon theme is last → highest sourceIndex → wins for `shape`
    const userSheet = StyleParser.parse(`domain { shape: box; }`).value;
    const resolveSheets = [getBuiltinStyleSheet(), userSheet, getIconThemeStyleSheet()];
    const styles = resolveStyles([DOMAIN_NODE], resolveSheets);
    expect(styles.nodes.get("MyDomain")!.shape).toMatchObject({ url: "domain" });
  });

  it("icon theme last in cascade: url() shape wins over user cylinder declaration on service", () => {
    const userSheet = StyleParser.parse(`service { shape: cylinder; }`).value;
    const resolveSheets = [getBuiltinStyleSheet(), userSheet, getIconThemeStyleSheet()];
    const styles = resolveStyles([SERVICE_NODE], resolveSheets);
    expect(styles.nodes.get("MyService")!.shape).toMatchObject({ url: "service" });
  });

  it("icon theme first in cascade: user box declaration incorrectly overrides url() shape (documents the original bug)", () => {
    // This documents the original bug behavior: [builtin, iconTheme, user]
    // user is last → highest sourceIndex → user's `box` wins (wrong behavior, now fixed)
    const userSheet = StyleParser.parse(`domain { shape: box; }`).value;
    const resolveSheets = [getBuiltinStyleSheet(), getIconThemeStyleSheet(), userSheet];
    const styles = resolveStyles([DOMAIN_NODE], resolveSheets);
    expect(styles.nodes.get("MyDomain")!.shape).toBe("box");
  });

  it("compile: icon mode does not emit style-conflict for user shape override", () => {
    // Regression test for issue #279.
    const krs = `system "S" { domain "D" {} }`;
    const result = compile(krs, { displayMode: "icon", styleSource: `domain { shape: box; }` });
    expect(result.warnings.filter((w) => w.kind === "style-conflict")).toHaveLength(0);
    expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
  });

  it("compile: no diagnostics in icon mode with user shape declarations", () => {
    const krs = `system "S" { service "Svc" {} domain "D" {} }`;
    const result = compile(krs, {
      displayMode: "icon",
      styleSource: `service { shape: box; }\ndomain { shape: cylinder; }`,
    });
    expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    expect(result.warnings.filter((w) => w.kind === "style-conflict")).toHaveLength(0);
  });

  it("compileProject: icon mode shape wins over user stylesheet shape (verified via resolveStyles)", async () => {
    // Verify that compileProject uses the correct cascade order: [builtin, user, iconTheme]
    // by checking resolveStyles directly with the same cascade.
    const userSheet = StyleParser.parse(
      `domain { shape: box; }\nservice { shape: cylinder; }`,
    ).value;
    const resolveSheets = [getBuiltinStyleSheet(), userSheet, getIconThemeStyleSheet()];
    const styles = resolveStyles([DOMAIN_NODE, SERVICE_NODE], resolveSheets);
    expect(styles.nodes.get("MyDomain")!.shape).toMatchObject({ url: "domain" });
    expect(styles.nodes.get("MyService")!.shape).toMatchObject({ url: "service" });
  });

  it("icon theme assigns the dedicated client shape (subtype tag picks variant)", () => {
    const resolveSheets = [getBuiltinStyleSheet(), getIconThemeStyleSheet()];
    // CLIENT_NODE has tags: ["mobile"] → resolves to the client-mobile variant.
    const styles = resolveStyles([CLIENT_NODE], resolveSheets);
    expect(styles.nodes.get("MyClient")!.shape).toMatchObject({ url: "client-mobile" });
  });

  it("icon theme: client without recognized subtype tags falls back to generic client shape", () => {
    const resolveSheets = [getBuiltinStyleSheet(), getIconThemeStyleSheet()];
    const node = { ...CLIENT_NODE, id: "Plain", tags: ["my-team-internal-tag"] } as KrsNode;
    const styles = resolveStyles([node], resolveSheets);
    expect(styles.nodes.get("Plain")!.shape).toMatchObject({ url: "client" });
  });

  it.each([
    ["mobile", "client-mobile"],
    ["web", "client-web"],
    ["desktop", "client-desktop"],
    ["cli", "client-cli"],
    ["device", "client-device"],
    ["extension", "client-extension"],
    ["embed", "client-embed"],
  ])("icon theme: client[%s] resolves to %s", (tag, shape) => {
    const resolveSheets = [getBuiltinStyleSheet(), getIconThemeStyleSheet()];
    const node = { ...CLIENT_NODE, id: `C-${tag}`, tags: [tag] } as KrsNode;
    const styles = resolveStyles([node], resolveSheets);
    expect(styles.nodes.get(`C-${tag}`)!.shape).toMatchObject({ url: shape });
  });

  it("icon theme: multi-tag client picks first-declared subtype (first-match-wins)", () => {
    const resolveSheets = [getBuiltinStyleSheet(), getIconThemeStyleSheet()];
    // Tag order on the node, NOT theme rule order, governs the choice.
    const node = { ...CLIENT_NODE, id: "Multi", tags: ["mobile", "desktop"] } as KrsNode;
    const styles = resolveStyles([node], resolveSheets);
    expect(styles.nodes.get("Multi")!.shape).toMatchObject({ url: "client-mobile" });
  });

  it("icon theme: multi-tag client respects node-tag order even when reversed", () => {
    const resolveSheets = [getBuiltinStyleSheet(), getIconThemeStyleSheet()];
    const node = { ...CLIENT_NODE, id: "Reversed", tags: ["desktop", "mobile"] } as KrsNode;
    const styles = resolveStyles([node], resolveSheets);
    expect(styles.nodes.get("Reversed")!.shape).toMatchObject({ url: "client-desktop" });
  });

  it("icon theme: single-tag client resolution comes from cascade alone", () => {
    // Regression guard: dropping the losing variants' builtin rules
    // (losingVariantTags) must leave a single-tag client alone — it is owned
    // entirely by the icon-theme cascade rules.
    const themeOnly = [getBuiltinStyleSheet(), getIconThemeStyleSheet()];
    const overrideOnTheme = StyleParser.parse(`client[mobile] { shape: box; }`).value;
    const styles = resolveStyles(
      [{ ...CLIENT_NODE, id: "Single", tags: ["mobile"] } as KrsNode],
      [...themeOnly, overrideOnTheme],
    );
    // User override on a single-tag client wins via cascade specificity ties +
    // higher source index. Re-asserting client-mobile here would clobber the
    // user choice.
    expect(styles.nodes.get("Single")!.shape).toBe("box");
  });

  it("icon theme: extra non-subtype tags do not affect first-match-wins", () => {
    const resolveSheets = [getBuiltinStyleSheet(), getIconThemeStyleSheet()];
    const node = {
      ...CLIENT_NODE,
      id: "Mixed",
      tags: ["my-internal", "web", "v2", "mobile"],
    } as KrsNode;
    const styles = resolveStyles([node], resolveSheets);
    expect(styles.nodes.get("Mixed")!.shape).toMatchObject({ url: "client-web" });
  });

  it("compileProject: icon mode does not emit false style-conflict for shape overrides", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/main.krs", `system "S" { domain "D" {} }`);
    await fs.writeFile("/main.krs.style", `domain { shape: box; }`);
    const result = await compileProject("/main.krs", fs, { displayMode: "icon" });
    expect(result.warnings.filter((w) => w.kind === "style-conflict")).toHaveLength(0);
  });
});

describe("compileProject — diagramType org style-conflict warnings", () => {
  it("does not emit style-conflict when icon theme overrides builtin (icon mode)", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/main.krs", ORG_KRS);
    const result = await compileProject("/main.krs", fs, {
      diagramType: "org",
      displayMode: "icon",
    });
    expect(result.warnings.filter((w) => w.kind === "style-conflict")).toHaveLength(0);
  });

  it("does not emit style-conflict between icon theme and user sheet (icon mode)", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/main.krs", ORG_KRS);
    await fs.writeFile("/main.krs.style", USER_STYLE);
    const result = await compileProject("/main.krs", fs, {
      diagramType: "org",
      displayMode: "icon",
    });
    expect(result.warnings.filter((w) => w.kind === "style-conflict")).toHaveLength(0);
  });
});

describe("compile — nodeMetadata viewPath in multi-system root view", () => {
  const MULTI_SYSTEM_KRS = `
system SysA {
  service ServiceA {}
}
system SysB {
  service ServiceB {}
}
`;

  it("includes viewPath for services in the first system", () => {
    const result = compile(MULTI_SYSTEM_KRS, { diagramType: "system", viewPath: [] });
    if (result.diagramType !== "system") throw new Error("expected system result");
    expect(result.nodeMetadata.get("ServiceA")?.viewPath).toEqual(["SysA", "ServiceA"]);
  });

  it("includes viewPath for services in the second system (regression: was missing before fix)", () => {
    const result = compile(MULTI_SYSTEM_KRS, { diagramType: "system", viewPath: [] });
    if (result.diagramType !== "system") throw new Error("expected system result");
    expect(result.nodeMetadata.get("ServiceB")?.viewPath).toEqual(["SysB", "ServiceB"]);
  });
});

describe("compile — nodeMetadata viewPath for ghost system services", () => {
  const CROSS_SYSTEM_KRS = `
system ECPlatform {
  service OrderService {}
  OrderService -> PaymentGateway.PaymentService "決済を依頼する"
}
system PaymentGateway {
  service PaymentService {}
}
`;

  it("includes viewPath for ghost system services in service view", () => {
    const result = compile(CROSS_SYSTEM_KRS, {
      diagramType: "system",
      viewPath: ["ECPlatform", "OrderService"],
    });
    if (result.diagramType !== "system") throw new Error("expected system result");
    expect(result.nodeMetadata.get("PaymentService")?.viewPath).toEqual([
      "PaymentGateway",
      "PaymentService",
    ]);
  });
});

describe("compile — top-level (unassigned) services and domains", () => {
  it("renders orphan services/domains inside a labeled Unassigned frame alongside real systems", () => {
    const src = `service AuthStandalone { label "認証" }
domain Payment { label "決済" }

system ECPlatform {
  service ECommerce { label "ECサイト" }
}`;
    const result = compile(src);
    if (result.diagramType !== "system") throw new Error("expected system result");
    // Both frames are drawn with their own label
    expect(result.svg).toContain("ECPlatform");
    expect(result.svg).toContain("Unassigned");
    // Orphan nodes land inside the Unassigned frame, not inside ECPlatform
    expect(result.svg).toContain("認証");
    expect(result.svg).toContain("決済");
    expect(result.svg).toContain("ECサイト");
    // The ECPlatform frame is rendered before the Unassigned frame
    expect(result.svg.indexOf("ECPlatform")).toBeLessThan(result.svg.indexOf("Unassigned"));
  });

  it("wraps orphans in an Unassigned frame even when no real system is present", () => {
    const src = `service ECommerce {
  domain Orders {
    usecase ManageOrders { label "注文管理" }
  }
}`;
    const result = compile(src);
    if (result.diagramType !== "system") throw new Error("expected system result");
    expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    expect(result.svg).not.toContain("No diagram");
    expect(result.svg).not.toContain("No nodes to render");
    expect(result.svg).toContain("Unassigned");
    expect(result.svg).toContain("ECommerce");
  });
});

describe("buildAllViewsSvgDiffProject — bundled diff (Issue #1025)", () => {
  const SYSTEM_DEPLOY_ORG_BEFORE = `
system "EC" {
  service "ECommerce" {}
}

deploy "prod" {
  oci "ec-app" { realizes = "ECommerce"; runtime = "node:20"; }
}

organization "OrgA" {
  team "TeamA" {}
}
`;

  const SYSTEM_DEPLOY_ORG_AFTER = `
system "EC" {
  service "ECommerce" {}
  service "Billing" {}
}

deploy "prod" {
  oci "ec-app" { realizes = "ECommerce"; runtime = "node:20"; }
  lambda "mailer" {}
}

organization "OrgA" {
  team "TeamA" {}
  team "TeamB" {}
}
`;

  const SYSTEM_ONLY = `
system "EC" {
  service "ECommerce" {}
}
`;
  const SYSTEM_ONLY_AFTER = `
system "EC" {
  service "ECommerce" {}
  service "Billing" {}
}
`;

  it("bundles system + deploy + org tabs when all three apply", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", SYSTEM_DEPLOY_ORG_BEFORE);
    await fs.writeFile("/after.krs", SYSTEM_DEPLOY_ORG_AFTER);

    const result = await buildAllViewsSvgDiffProject({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
    });

    expect(result.svg).toContain('id="krs-system-root"');
    expect(result.svg).toContain('id="krs-deploy-root"');
    expect(result.svg).toContain('id="krs-org-root"');
    expect(result.svg).toContain("/* karasu-diff-style */");
    expect(result.views.system).toBeDefined();
    expect(result.views.deploy).toBeDefined();
    expect(result.views.org).toBeDefined();
    // Diff annotations should be present in the bundle.
    expect(result.svg).toContain('data-diff-state="added"');
  });

  // #4353: an empty block has nothing to open the bundle on.
  it.each([
    ["system", "system S {}"],
    ["deploy", "deploy P {}"],
  ])("skips a view whose blocks are all empty: %s", async (_view, empty) => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", `${empty}\norganization O { team T {} }`);
    await fs.writeFile("/after.krs", `${empty}\norganization O { team T {} team U {} }`);

    const result = await buildAllViewsSvgDiffProject({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
    });

    expect(Object.keys(result.views)).toEqual(["org"]);
  });

  it.each([
    [
      "a later system has a node",
      "system S {}\nsystem Shop { service Web {} }",
      "system S {}\nsystem Shop { service Web {} service Api {} }",
      'data-node-id="Api"',
    ],
    [
      "an empty system is added",
      "system A {}",
      "system A {}\nsystem B {}",
      'data-container-id="B"',
    ],
    [
      "an empty system is written twice",
      "system A {}",
      "system A {}\nsystem A {}",
      'data-container-id="A"',
    ],
    ["an empty system is replaced", "system A {}", "system B {}", 'data-container-id="B"'],
  ])("keeps the system view when %s", async (_name, before, after, drawn) => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", before);
    await fs.writeFile("/after.krs", after);

    const result = await buildAllViewsSvgDiffProject({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
    });

    expect(result.svg).toContain(drawn);
  });

  it("skips deploy tab when neither side has a deploy block", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", SYSTEM_ONLY);
    await fs.writeFile("/after.krs", SYSTEM_ONLY_AFTER);

    const result = await buildAllViewsSvgDiffProject({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
    });

    expect(result.svg).toContain('id="krs-system-root"');
    expect(result.svg).not.toContain('id="krs-deploy-root"');
    expect(result.svg).not.toContain('id="krs-org-root"');
    expect(result.views.system).toBeDefined();
    expect(result.views.deploy).toBeUndefined();
    expect(result.views.org).toBeUndefined();
  });

  it("skips org tab when neither side has any team", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", DEPLOY_KRS);
    await fs.writeFile("/after.krs", DEPLOY_KRS);

    const result = await buildAllViewsSvgDiffProject({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
    });

    expect(result.svg).toContain('id="krs-system-root"');
    expect(result.svg).toContain('id="krs-deploy-root"');
    expect(result.svg).not.toContain('id="krs-org-root"');
    expect(result.views.org).toBeUndefined();
  });

  it("includes a view if it appears on only one side (added or removed)", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", SYSTEM_ONLY);
    await fs.writeFile("/after.krs", SYSTEM_DEPLOY_ORG_AFTER);

    const result = await buildAllViewsSvgDiffProject({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
    });

    expect(result.svg).toContain('id="krs-deploy-root"');
    expect(result.svg).toContain('id="krs-org-root"');
  });
});

describe("compile — edge#<id> style selector (end-to-end)", () => {
  const KRS = `
system S {
  service A {}
  service B {}
  service C {}
  A -> B "primary" #criticalWrite
  A -> C "secondary"
}
  `;

  it("targets an edge by author id", () => {
    const result = compile(KRS, {
      styleSource: `
edge { color: #000000; }
edge#criticalWrite { color: #FF0000; }
      `,
    });
    expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    if (result.diagramType !== "system") throw new Error("expected system result");
    expect(result.svg).toContain("#FF0000");
  });

  it("targets an edge by computed base id when no author id is present", () => {
    const result = compile(KRS, {
      styleSource: `
edge { color: #000000; }
edge#A->C { color: #00FF00; }
      `,
    });
    expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    if (result.diagramType !== "system") throw new Error("expected system result");
    expect(result.svg).toContain("#00FF00");
  });

  it("colors a hub's whole fan-out with one edge[from=<id>] rule", () => {
    const result = compile(KRS, {
      styleSource: `
edge { color: #000000; }
edge[from=A] { color: #3B82F6; }
      `,
    });
    expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    if (result.diagramType !== "system") throw new Error("expected system result");
    // Both A->B and A->C originate at A, so a single `from=` rule recolors the
    // whole fan-out (specificity 11 beats the base `edge` rule, score 1).
    expect(result.svg).toContain("#3B82F6");
  });

  // #3520: `face` / `feed` are all hex digits, so `#face` / `edge#feed` /
  // `edge#face->db` were lexed as colors and the rules never applied.
  it("targets nodes and edges whose ids are hex-shaped", () => {
    const result = compile(
      `
system S {
  service face {}
  service db {}
  service cafe {}
  face -> db
  face -> cafe #feed
}
      `,
      {
        styleSource: `
edge { color: #000000; }
#face { background-color: #ABCDEF; }
edge#face->db { color: #00FF00; }
edge#feed { color: #FF0000; }
        `,
      },
    );
    expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    if (result.diagramType !== "system") throw new Error("expected system result");
    expect(result.svg).toContain("#ABCDEF");
    expect(result.svg).toContain("#00FF00");
    expect(result.svg).toContain("#FF0000");
  });
});

// #3480: the app's right-click menu writes `edge#${data-edge-canonical-id}`
// into the sheet, so the id read off the SVG must parse there and name only
// that edge, whatever its endpoints are. Where the drawn result can show it,
// only that edge changes; endpoints containing -> cannot yet (#3481).
describe("compile — edge#<canonical id> written the way the app writes it", () => {
  function unescapeAttr(value: string): string {
    return value
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, ">")
      .replace(/&lt;/g, "<")
      .replace(/&amp;/g, "&");
  }
  function escapeAttr(value: string): string {
    return value
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }
  function edgeGroup(svg: string, from: string, to: string): string {
    const head = `<g data-edge-from="${escapeAttr(from)}" data-edge-to="${escapeAttr(to)}"`;
    const start = svg.indexOf(head);
    if (start < 0) throw new Error(`no edge ${from} -> ${to}`);
    return svg.slice(start, svg.indexOf("</g>", start));
  }
  function canonicalIdOf(svg: string, from: string, to: string): string {
    const m = /data-edge-canonical-id="([^"]*)"/.exec(edgeGroup(svg, from, to));
    if (!m) throw new Error(`edge ${from} -> ${to} has no canonical id`);
    return unescapeAttr(m[1]);
  }
  function strokeOf(svg: string, from: string, to: string): string | undefined {
    return [...edgeGroup(svg, from, to).matchAll(/stroke="([^"]*)"/g)]
      .map((m) => m[1])
      .find((stroke) => stroke !== "transparent");
  }
  function render(krs: string, styleSource = "") {
    const result = compile(krs, { styleSource });
    if (result.diagramType !== "system") throw new Error("expected system result");
    return result;
  }

  it.each([
    {
      name: "an endpoint with a space",
      krs: `system S {\n  service "a b" {}\n  service c {}\n  service d {}\n  "a b" -> c\n  d -> c\n}`,
      target: ["a b", "c"],
      other: ["d", "c"],
    },
    {
      name: "a trailing - next to an async edge",
      krs: `system S {\n  service "a-" {}\n  service a {}\n  service c {}\n  "a-" -> c\n  a --> c\n}`,
      target: ["a-", "c"],
      other: ["a", "c"],
    },
  ])("targets only the edge with $name", ({ krs, target, other }) => {
    const plain = render(krs);
    expect(plain.diagnostics.filter((d) => d.code === "ambiguous-edge-base")).toEqual([]);
    const id = canonicalIdOf(plain.svg, target[0], target[1]);
    expect(canonicalIdOf(plain.svg, other[0], other[1])).not.toBe(id);

    const styled = render(krs, `edge#${id} { color: #00FF00; }`);
    expect(styled.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(strokeOf(styled.svg, target[0], target[1])).toBe("#00FF00");
    expect(strokeOf(styled.svg, other[0], other[1])).not.toBe("#00FF00");
  });

  // The two bases used to be the same `a->b->c`, and so did the resolved style
  // map key: whichever edge was written last styled both (#3481). Each edge is
  // the target once, so neither write order can hide a shared key.
  const ARROW_PAIR_HEAD = `system S {\n  service a {}\n  service "b->c" {}\n  service "a->b" {}\n  service c {}\n`;
  const ARROW_PAIR = `${ARROW_PAIR_HEAD}  "a->b" -> c\n  a -> "b->c"\n}`;
  // Written the other way round, the quoted source on the second line used to
  // become the first edge's label and the second edge was lost (#3752).
  const ARROW_PAIR_REVERSED = `${ARROW_PAIR_HEAD}  a -> "b->c"\n  "a->b" -> c\n}`;

  it.each([
    { order: "the quoted source first", krs: ARROW_PAIR },
    { order: "the quoted source second", krs: ARROW_PAIR_REVERSED },
  ])(
    "gives endpoints containing -> their own id and a rule that names one of them, with $order",
    ({ krs }) => {
      const plain = render(krs);
      expect(plain.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      expect(plain.diagnostics.filter((d) => d.code === "ambiguous-edge-base")).toEqual([]);
      const first = canonicalIdOf(plain.svg, "a->b", "c");
      const last = canonicalIdOf(plain.svg, "a", "b->c");
      expect([first, last]).toEqual(['"a->b"->c', 'a->"b->c"']);
      for (const [target, other, id] of [
        [["a->b", "c"], ["a", "b->c"], first],
        [["a", "b->c"], ["a->b", "c"], last],
      ] as const) {
        const sheet = StyleParser.parse(`edge#${id} { color: #00FF00; }`);
        expect(sheet.diagnostics).toEqual([]);
        expect(sheet.value.rules[0].selector.edgeId).toBe(id);
        const styled = render(krs, `edge#${id} { color: #00FF00; }`);
        expect(strokeOf(styled.svg, target[0], target[1])).toBe("#00FF00");
        expect(strokeOf(styled.svg, other[0], other[1])).not.toBe("#00FF00");
      }
    },
  );

  // The layout read `direction` back with the same plain join, so a hint on one
  // of the pair steered the other too, or neither (#3481).
  const ARROW_PAIR_BOX = `system S {\n  service Box {\n    domain a {}\n    domain "b->c" {}\n    domain "a->b" {}\n    domain c {}\n    "a->b" -> c\n    a -> "b->c"\n  }\n}`;
  function boxOf(svg: string, id: string): { x: number; y: number } {
    const open = svg.indexOf(`data-node-id="${escapeAttr(id)}"`);
    if (open < 0) throw new Error(`no node ${id}`);
    const segment = svg.slice(open, open + 800);
    const x = /<rect\b[^>]*?\sx="([0-9.]+)"/.exec(segment);
    const y = /<rect\b[^>]*?\sy="([0-9.]+)"/.exec(segment);
    if (!x || !y) throw new Error(`no rect for ${id}`);
    return { x: parseFloat(x[1]), y: parseFloat(y[1]) };
  }
  function drawBox(styleSource: string): string {
    const result = compile(ARROW_PAIR_BOX, { styleSource, viewPath: ["S", "Box"] });
    if (result.diagramType !== "system") throw new Error("expected system result");
    return result.svg;
  }
  const FIRST = { pair: ["a->b", "c"], id: '"a->b"->c', other: ["a", "b->c"] } as const;
  const LAST = { pair: ["a", "b->c"], id: 'a->"b->c"', other: ["a->b", "c"] } as const;

  it("lays the pair out top to bottom without a direction rule", () => {
    const svg = drawBox("");
    for (const [from, to] of [FIRST.pair, LAST.pair]) {
      expect(boxOf(svg, from).y).toBeLessThan(boxOf(svg, to).y);
    }
  });

  it.each([
    { name: "the edge declared first", ...FIRST },
    { name: "the edge declared last", ...LAST },
  ])("turns only $name up when endpoints contain ->", ({ pair, id, other }) => {
    const svg = drawBox(`edge#${id} { direction: up; }`);
    expect(boxOf(svg, pair[0]).y).toBeGreaterThan(boxOf(svg, pair[1]).y);
    expect(boxOf(svg, other[0]).y).toBeLessThan(boxOf(svg, other[1]).y);
  });

  it.each([
    { name: "the edge declared first", direction: "left", ...FIRST },
    { name: "the edge declared first", direction: "right", ...FIRST },
    { name: "the edge declared last", direction: "left", ...LAST },
    { name: "the edge declared last", direction: "right", ...LAST },
  ])("turns only $name $direction when endpoints contain ->", ({ pair, id, other, direction }) => {
    const svg = drawBox(`edge#${id} { direction: ${direction}; }`);
    const [from, to] = [boxOf(svg, pair[0]), boxOf(svg, pair[1])];
    expect(from.y).toBe(to.y);
    // `left` draws the target to the left of the source, `right` to its right.
    expect(Math.sign(from.x - to.x)).toBe(direction === "left" ? 1 : -1);
    expect(boxOf(svg, other[0]).y).toBeLessThan(boxOf(svg, other[1]).y);
  });

  // The resolved style map holds kind-less keys next to `#sync` / `#async` ones,
  // and `x -> "y#sync"` keyed `x->y#sync`, the sync key of `x -> y`. Depending on
  // the write order a rule styled both edges or neither, and a `direction` hint
  // turned both or neither (#3702). Each edge is the target in both orders.
  const HASH_PLAIN = { pair: ["x", "y"], id: "x->y", other: ["x", "y#sync"] } as const;
  const HASH_QUOTED = { pair: ["x", "y#sync"], id: 'x->"y#sync"', other: ["x", "y"] } as const;
  const HASH_ORDERS = [
    { order: "plain first", edges: `x -> y\n  x -> "y#sync"` },
    { order: "quoted first", edges: `x -> "y#sync"\n  x -> y` },
  ];
  const HASH_CASES = HASH_ORDERS.flatMap(({ order, edges }) =>
    [HASH_PLAIN, HASH_QUOTED].map((target) => ({ order, edges, ...target })),
  );
  function drawHashPair(edges: string, styleSource: string): string {
    const krs = `system S {\n  service x {}\n  service y {}\n  service "y#sync" {}\n  ${edges}\n}`;
    const result = compile(krs, { styleSource, viewPath: ["S"] });
    if (result.diagramType !== "system") throw new Error("expected system result");
    expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    return result.svg;
  }

  it.each(HASH_CASES)("colors only $id when an endpoint ends in #sync ($order)", (c) => {
    const svg = drawHashPair(c.edges, `edge#${c.id} { color: #00FF00; }`);
    expect(canonicalIdOf(svg, c.pair[0], c.pair[1])).toBe(c.id);
    expect(strokeOf(svg, c.pair[0], c.pair[1])).toBe("#00FF00");
    expect(strokeOf(svg, c.other[0], c.other[1])).not.toBe("#00FF00");
  });

  it.each(HASH_CASES)("turns only $id up when an endpoint ends in #sync ($order)", (c) => {
    const svg = drawHashPair(c.edges, `edge#${c.id} { direction: up; }`);
    expect(boxOf(svg, c.pair[0]).y).toBeGreaterThan(boxOf(svg, c.pair[1]).y);
    expect(boxOf(svg, c.other[0]).y).toBeLessThan(boxOf(svg, c.other[1]).y);
  });
});

describe("compile — edge direction hint reaches the layered layout", () => {
  // Drill into a service (non-forced layer path) and observe the rendered
  // SVG to verify the direction hint reaches the layout. The top-level
  // forced kind-based layering is intentionally untouched.
  const KRS = `
system S {
  service Backend {
    domain Order { label "Order" }
    domain Payment { label "Payment" }
    Order -> Payment "calls"
  }
}
  `;

  function yOf(svg: string, id: string): number {
    // Find the <g data-node-id="..."> opener, then read the first inner rect's
    // y attribute. We can't use a single regex because the SVG has multiple
    // unrelated rects scattered between nodes.
    const open = svg.indexOf(`data-node-id="${id}"`);
    if (open < 0) throw new Error(`no data-node-id="${id}"`);
    const segment = svg.slice(open, open + 800);
    const m = /<rect\s[^>]*\sy="([0-9.]+)"/.exec(segment);
    if (!m) throw new Error(`no rect y for ${id} (segment: ${segment.slice(0, 200)})`);
    return parseFloat(m[1]);
  }

  it("targets a synthesized usecase->resource edge whose base id contains a dot", () => {
    const krs = `
system S {
  database OrderDB { table OrderTable {} }
  service Backend {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.OrderTable { operations create }
      }
    }
  }
}
    `;
    const result = compile(krs, {
      viewPath: ["S", "Backend", "Order"],
      styleSource: `edge#PlaceOrder->OrderDB.OrderTable { color: #EF4444; }`,
    });
    expect(result.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    if (result.diagramType !== "system") throw new Error("expected system result");
    expect(result.svg).toContain("#EF4444");
  });

  it("`direction: down` pushes the source above the target under the forced kind-based layout", () => {
    // service → client back-edge ends up routed upward by default. With
    // direction:down it should flow downward, with the service drawn
    // above the client. We render the top-level system view so the
    // forced kind-based path runs.
    const krs = `
system S {
  user U { label "U" }
  client C { label "C" }
  service A { label "A" }
  U -> C "uses"
  C -> A "calls"
  A -> C "push"
}
    `;
    const baseline = compile(krs);
    const downward = compile(krs, {
      styleSource: `edge#A->C { direction: down; }`,
    });
    if (baseline.diagramType !== "system" || downward.diagramType !== "system") {
      throw new Error("expected system result");
    }
    expect(yOf(baseline.svg, "C")).toBeLessThan(yOf(baseline.svg, "A"));
    expect(yOf(downward.svg, "A")).toBeLessThan(yOf(downward.svg, "C"));
  });

  it("`direction: up` flips the source/target layer order in drill-down views", () => {
    const path = ["S", "Backend"];
    const baseline = compile(KRS, { viewPath: path });
    const upward = compile(KRS, {
      viewPath: path,
      styleSource: `edge#Order->Payment { direction: up; }`,
    });
    if (baseline.diagramType !== "system" || upward.diagramType !== "system") {
      throw new Error("expected system result");
    }
    expect(yOf(baseline.svg, "Order")).toBeLessThan(yOf(baseline.svg, "Payment"));
    expect(yOf(upward.svg, "Order")).toBeGreaterThan(yOf(upward.svg, "Payment"));
  });

  it("`direction: right` pulls a service-to-service edge into the same layer and orients the arrow rightward", () => {
    // Without the hint, a service A → service C edge separates A and C
    // into adjacent forced sub-layers (A above, C below). With
    // direction:right the source is pulled into target's layer and the
    // arrow flows rightward → A (source) lands to the left of C
    // (target). Naming the value after the arrow flow keeps it
    // consistent with `up` / `down`.
    const krs = `
system S {
  user U { label "U" }
  service A { label "A" }
  service C { label "C" }
  U -> A "uses"
  A -> C "calls"
}
    `;
    const xOfRect = (svg: string, id: string): number => {
      const open = svg.indexOf(`data-node-id="${id}"`);
      if (open < 0) throw new Error(`no data-node-id="${id}"`);
      const segment = svg.slice(open, open + 800);
      const m = /<rect\b[^>]*?\bx="([0-9.]+)"/.exec(segment);
      if (!m) throw new Error(`no rect x for ${id}`);
      return parseFloat(m[1]);
    };
    const baseline = compile(krs);
    const result = compile(krs, {
      styleSource: `edge#A->C { direction: right; }`,
    });
    if (baseline.diagramType !== "system" || result.diagramType !== "system") {
      throw new Error("expected system result");
    }
    // Sanity: without the hint, A and C are vertically separated
    // (different y), so x ordering tells us nothing useful.
    expect(yOf(baseline.svg, "A")).toBeLessThan(yOf(baseline.svg, "C"));
    // With direction:right the edge pulls C into A's layer (same y);
    // arrow flows rightward → A on the left of C.
    expect(yOf(result.svg, "A")).toBe(yOf(result.svg, "C"));
    expect(xOfRect(result.svg, "A")).toBeLessThan(xOfRect(result.svg, "C"));
  });

  it("`direction: right` places the source to the right of the target within the same layer", () => {
    // A reciprocal edge pair `Inner1 <-> Inner2` produces a cycle, so
    // assignLayers' fallback puts both nodes on layer 0 — the same
    // forced-row scenario where direction:left/right is meaningful. The
    // domain-level drill-down keeps the layered layout in its
    // topological branch where applyEdgeDirectionWithinLayer runs.
    const krs = `
system S {
  service Backend {
    domain Order {
      label "Order"
      usecase Inner1 { label "Inner1" }
      usecase Inner2 { label "Inner2" }
      Inner1 -> Inner2 "forward"
      Inner2 -> Inner1 "reply"
    }
  }
}
    `;
    // Read the first x="..." attribute that follows the node group. Tries
    // <rect x="..."> and falls back to <text x="..."> for shapes that don't
    // emit an explicit rect x (some shape variants center via text only).
    const xOfRect = (svg: string, id: string): number => {
      const open = svg.indexOf(`data-node-id="${id}"`);
      if (open < 0) throw new Error(`no data-node-id="${id}"`);
      const segment = svg.slice(open, open + 800);
      const rectMatch = /<rect\b[^>]*?\bx="([0-9.]+)"/.exec(segment);
      if (rectMatch) return parseFloat(rectMatch[1]);
      const textMatch = /<text\b[^>]*?\bx="([0-9.]+)"/.exec(segment);
      if (textMatch) return parseFloat(textMatch[1]);
      throw new Error(`no x for ${id} (segment: ${segment.slice(0, 200)})`);
    };
    const path = ["S", "Backend", "Order"];
    const baseline = compile(krs, { viewPath: path });
    const reordered = compile(krs, {
      viewPath: path,
      // direction:left → arrow Inner1→Inner2 flows leftward → Inner1
      // (source) lands to the right of Inner2.
      styleSource: `edge#Inner1->Inner2 { direction: left; }`,
    });
    if (baseline.diagramType !== "system" || reordered.diagramType !== "system") {
      throw new Error("expected system result");
    }
    // Without the hint, declaration order puts Inner1 before Inner2.
    expect(xOfRect(baseline.svg, "Inner1")).toBeLessThan(xOfRect(baseline.svg, "Inner2"));
    expect(xOfRect(reordered.svg, "Inner1")).toBeGreaterThan(xOfRect(reordered.svg, "Inner2"));
  });
});

describe("compile — edge label-position and label-offset", () => {
  // Drill into a service so the simple topological path runs (no kind
  // stratification interfering). One edge with a label is enough to
  // observe where the label anchor lands.
  const KRS = `
system S {
  service Backend {
    domain Order { label "Order" }
    domain Payment { label "Payment" }
    Order -> Payment "calls"
  }
}
  `;

  // Pull the y / x attribute of the first <text> tag whose content
  // matches the given label. SVG escapes & < >, but plain word labels
  // round-trip verbatim.
  function labelAttr(svg: string, text: string, attr: "x" | "y"): number {
    const re = new RegExp(`<text\\b[^>]*\\s${attr}="([0-9.-]+)"[^>]*>${text}</text>`);
    const m = re.exec(svg);
    if (!m) throw new Error(`no <text> ${attr} for ${text}`);
    return parseFloat(m[1]);
  }

  it("`label-position: start` moves the label closer to the source end", () => {
    const path = ["S", "Backend"];
    const baseline = compile(KRS, { viewPath: path });
    const atStart = compile(KRS, {
      viewPath: path,
      styleSource: `edge#Order->Payment { label-position: start; }`,
    });
    if (baseline.diagramType !== "system" || atStart.diagramType !== "system") {
      throw new Error("expected system result");
    }
    // Order is laid out above Payment in the topological path, so
    // moving the label toward the source pulls its y upward (smaller).
    expect(labelAttr(atStart.svg, "calls", "y")).toBeLessThan(
      labelAttr(baseline.svg, "calls", "y"),
    );
  });

  it("`label-position: end` moves the label closer to the target end", () => {
    const path = ["S", "Backend"];
    const baseline = compile(KRS, { viewPath: path });
    const atEnd = compile(KRS, {
      viewPath: path,
      styleSource: `edge#Order->Payment { label-position: end; }`,
    });
    if (baseline.diagramType !== "system" || atEnd.diagramType !== "system") {
      throw new Error("expected system result");
    }
    expect(labelAttr(atEnd.svg, "calls", "y")).toBeGreaterThan(
      labelAttr(baseline.svg, "calls", "y"),
    );
  });

  it("`label-offset: 8px` shifts the label downward (single-token = y axis)", () => {
    const path = ["S", "Backend"];
    const baseline = compile(KRS, { viewPath: path });
    const shifted = compile(KRS, {
      // label-position needs to be non-default so the fractional anchor
      // path runs and the offset takes effect.
      viewPath: path,
      styleSource: `edge#Order->Payment { label-position: 0.5; label-offset: 8px; }`,
    });
    if (baseline.diagramType !== "system" || shifted.diagramType !== "system") {
      throw new Error("expected system result");
    }
    // SVG y grows downward; offset y of 8 pushes the label below the
    // baseline anchor.
    expect(labelAttr(shifted.svg, "calls", "y")).toBeGreaterThan(
      labelAttr(baseline.svg, "calls", "y"),
    );
    // Same x — single-token doesn't touch x.
    expect(labelAttr(shifted.svg, "calls", "x")).toBe(labelAttr(baseline.svg, "calls", "x"));
  });

  it("`label-offset: 4px 8px` shifts the label both right and down", () => {
    const path = ["S", "Backend"];
    const baseline = compile(KRS, { viewPath: path });
    const shifted = compile(KRS, {
      viewPath: path,
      styleSource: `edge#Order->Payment { label-position: 0.5; label-offset: 4px 8px; }`,
    });
    if (baseline.diagramType !== "system" || shifted.diagramType !== "system") {
      throw new Error("expected system result");
    }
    expect(labelAttr(shifted.svg, "calls", "x")).toBeGreaterThan(
      labelAttr(baseline.svg, "calls", "x"),
    );
    expect(labelAttr(shifted.svg, "calls", "y")).toBeGreaterThan(
      labelAttr(baseline.svg, "calls", "y"),
    );
  });

  it("default label-position keeps the historical longest-segment heuristic byte-stable", () => {
    const path = ["S", "Backend"];
    const baseline = compile(KRS, { viewPath: path });
    // Resolving an edge rule that doesn't touch label-position must not
    // shift the label at all — older diagrams stay stable for the y of
    // the existing label.
    const colored = compile(KRS, {
      viewPath: path,
      styleSource: `edge#Order->Payment { color: #ef4444; }`,
    });
    if (baseline.diagramType !== "system" || colored.diagramType !== "system") {
      throw new Error("expected system result");
    }
    expect(labelAttr(colored.svg, "calls", "y")).toBe(labelAttr(baseline.svg, "calls", "y"));
  });
});
