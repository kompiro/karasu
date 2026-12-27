import { describe, it, expect, beforeEach } from "vitest";
import { cardLinkKey } from "./node-card.js";
import { render, renderFromLayout } from "./svg-renderer.js";
import type {
  HopMark,
  JunctionMark,
  LayoutEdge,
  LayoutNode,
  LayoutResult,
  TrunkBand,
} from "./layout-types.js";
import { HOP_RADIUS } from "./crossing-marks.js";
import { resolveStyles } from "../resolver/style-resolver.js";
import { extractView } from "../view/view-extract.js";
import { assignEdgeCanonicalIds } from "../resolver/canonical-id.js";
import { Parser } from "../parser/parser.js";
import { StyleParser } from "../parser/style-parser.js";
import { getBuiltinStyleSheet } from "../builtins/default-style.js";
import { loadAndRegisterIcon } from "./svg-icon-loader.js";
import type { DisplayMode } from "./layout.js";
import { resetRegistryToBuiltins } from "./shapes.js";

function renderFromSource(
  krs: string,
  style?: string,
  serviceIdsWithDeploy?: Set<string>,
  displayMode?: DisplayMode,
  /** The i / D buttons are live-viewer chrome (#2420). */
  nodeControls?: boolean,
): string {
  const parseResult = Parser.parse(krs);
  const sheets = style
    ? [getBuiltinStyleSheet(), StyleParser.parse(style).value]
    : [getBuiltinStyleSheet()];
  const styles = resolveStyles(parseResult.value.systems, sheets);
  const viewSlice = extractView(parseResult.value.systems, []);
  return render(
    viewSlice,
    styles,
    serviceIdsWithDeploy,
    parseResult.value.ownerIndex,
    displayMode,
    undefined,
    nodeControls ? { nodeControls: true } : undefined,
  );
}

describe("SVG Renderer", () => {
  it("renders empty system", () => {
    const svg = renderFromSource("system Empty {}");
    expect(svg).toContain("<svg");
    expect(svg).toContain("No nodes to render");
  });

  it("renders a single node", () => {
    const svg = renderFromSource(`
system Test {
  service ECommerce {
    label "ECサイト"
  }
}
    `);
    expect(svg).toContain("<svg");
    expect(svg).toContain("ECサイト");
    expect(svg).toContain("<rect");
  });

  it("renders client with distinct color from service", () => {
    const svg = renderFromSource(`
system Test {
  client MobileApp [mobile] { label "Mobile" }
  service ECommerce { label "EC" }
}
    `);
    expect(svg).toContain("Mobile");
    expect(svg).toContain("EC");
    // client uses purple #6D28D9 (default-style.ts), service uses #0369A1
    expect(svg).toContain("#6D28D9");
    expect(svg).toContain("#0369A1");
  });

  it("renders a single resource count badge on the client card (Issue #914)", () => {
    const svg = renderFromSource(`
system Test {
  client WebApp [web] {
    label "Web"
    resource localStorage "preferences"
    resource indexedDB "outbox"
  }
}
    `);
    expect(svg).toContain('data-meta-glyph="package"');
    expect(svg).toContain(">×2</text>");
    expect(svg).toContain('data-client-resource-count="2"');
    // Per-resource text rows are no longer emitted; the full list moved to
    // the NodeDetailPanel. A <title> tooltip preserves quick discoverability.
    expect(svg).not.toContain('data-client-resource="');
    expect(svg).toContain("localStorage &quot;preferences&quot;");
    expect(svg).toContain("indexedDB &quot;outbox&quot;");
  });

  it("emits no resource badge when the client has zero resources", () => {
    const svg = renderFromSource(`
system Test {
  client Bare [web] { label "Bare" }
}
    `);
    expect(svg).not.toContain('data-meta-glyph="package"');
    expect(svg).not.toContain("data-client-resource-count");
  });

  it("renders a capability count badge on the client card", () => {
    const svg = renderFromSource(`
system Test {
  client App [mobile] {
    label "App"
    capability camera
    capability geolocation
  }
}
    `);
    expect(svg).toContain('data-meta-glyph="capability"');
    expect(svg).toContain(">×2</text>");
    expect(svg).toContain('data-client-capability-count="2"');
    expect(svg).toContain("camera, geolocation");
  });

  it("emits no capability badge when the client has zero capabilities", () => {
    const svg = renderFromSource(`
system Test {
  client Bare [web] { label "Bare" }
}
    `);
    expect(svg).not.toContain('data-meta-glyph="capability"');
    expect(svg).not.toContain("data-client-capability-count");
  });

  it("renders multiple nodes with edges", () => {
    const svg = renderFromSource(`
system Test {
  user Customer {
    label "顧客"
  }
  service Shop {
    label "ショップ"
  }
  Customer -> Shop "購入"
}
    `);
    expect(svg).toContain("顧客");
    expect(svg).toContain("ショップ");
    expect(svg).toContain("購入");
    expect(svg).toContain("<line");
    expect(svg).toContain("marker-end");
  });

  it("applies styles from stylesheet", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce [external] {
    label "ECサイト"
  }
}
      `,
      `
[external] {
  border-style: dashed;
  background-color: #1F2937;
}
      `,
    );
    expect(svg).toContain("stroke-dasharray");
    expect(svg).toContain("#1F2937");
  });

  it("renders user shape", () => {
    const svg = renderFromSource(
      `
system Test {
  user Customer
}
      `,
      `
user {
  shape: user;
}
      `,
    );
    expect(svg).toContain("<circle");
    expect(svg).toContain("<path");
  });

  it("renders badge for annotated nodes", () => {
    const svg = renderFromSource(
      `
system Test {
  service Legacy @deprecated {
    label "旧"
  }
}
      `,
      `
@deprecated {
  badge-color: #EF4444;
  badge-icon: "⚠";
  badge-label: "非推奨";
  opacity: 0.6;
}
      `,
    );
    expect(svg).toContain("#EF4444");
    expect(svg).toContain("非推奨");
    expect(svg).toContain('opacity="0.6"');
  });

  it("default @deprecated badge label is the reference-data en label", () => {
    const svg = renderFromSource(`
system Test {
  service Legacy @deprecated {
    label "旧"
  }
}
    `);
    expect(svg).toContain("Deprecated");
    expect(svg).not.toContain("非推奨");
  });

  it("migration coexistence: @deprecated and @migration_target domains have independent badges", () => {
    // Reproduces the bug from issue #505: when two domains share the same ID but carry
    // different annotations (migration coexistence), each must render its own badge label.
    const krs = `
system OrderSystem {
  service LegacyService {
    label "Legacy Service"
    domain Contract @deprecated {
      label "Contract (deprecated)"
    }
  }
  service NewService {
    label "New Service"
    domain Contract @migration_target {
      label "Contract"
    }
  }
}
    `;

    // Render LegacyService view: should show @deprecated badge
    const parseResult = Parser.parse(krs);
    const sheets = [getBuiltinStyleSheet()];
    const legacyStyles = resolveStyles(parseResult.value.systems, sheets);
    const legacySlice = extractView(parseResult.value.systems, ["OrderSystem", "LegacyService"]);
    // The corner chip elides its label at 40% of the card width (#2420), so
    // assert on prefixes: they survive elision, and stay exact enough that the
    // negative assertions still fail if the wrong badge is drawn.
    const legacySvg = render(legacySlice, legacyStyles);
    expect(legacySvg).toContain("Deprecated");
    expect(legacySvg).not.toContain("Migration");

    // Render NewService view: should show @migration_target badge
    const newStyles = resolveStyles(parseResult.value.systems, sheets);
    const newSlice = extractView(parseResult.value.systems, ["OrderSystem", "NewService"]);
    const newSvg = render(newSlice, newStyles);
    expect(newSvg).toContain("Migration");
    expect(newSvg).not.toContain("Deprecated");
  });

  it("renders async edges as dashed", () => {
    const svg = renderFromSource(`
system Test {
  service A
  service B
  A --> B "非同期"
}
    `);
    expect(svg).toContain("stroke-dasharray");
    expect(svg).toContain("非同期");
  });

  it("keeps the sync edge solid when a parallel async edge exists between the same pair", () => {
    // Regression: the edge style map was keyed by `from->to` only, so the
    // async edge clobbered the sync edge's style and both rendered dashed.
    const svg = renderFromSource(`
system Test {
  service A
  service B
  A -> B "sync call"
  A --> B "async call"
}
    `);
    const groupFor = (kind: string) => {
      const m = svg.match(new RegExp(`<g[^>]*data-edge-kind="${kind}"[\\s\\S]*?</g>`));
      return m?.[0] ?? "";
    };
    const syncGroup = groupFor("sync");
    const asyncGroup = groupFor("async");
    expect(syncGroup).not.toBe("");
    expect(asyncGroup).not.toBe("");
    expect(syncGroup).not.toContain("stroke-dasharray");
    expect(asyncGroup).toContain('stroke-dasharray="8 4"');
  });

  it("renders dotted edges with a distinct stroke-dasharray from dashed", () => {
    const dashedSvg = renderFromSource(
      `
facet weak { label "Weak dependency" }
system Test {
  service A
  service B
  A -> B { facets weak }
}
      `,
      `
edge[facets=weak] { border-style: dashed; }
      `,
    );
    const dottedSvg = renderFromSource(
      `
facet weak { label "Weak dependency" }
system Test {
  service A
  service B
  A -> B { facets weak }
}
      `,
      `
edge[facets=weak] { border-style: dotted; }
      `,
    );
    expect(dashedSvg).toContain('stroke-dasharray="8 4"');
    expect(dottedSvg).toContain('stroke-dasharray="2 2"');
    expect(dottedSvg).not.toContain('stroke-dasharray="8 4"');
  });

  it("renders description text", () => {
    const svg = renderFromSource(`
system Test {
  service ECommerce {
    description "商品管理と注文処理"
  }
}
    `);
    expect(svg).toContain("商品管理と注文処理");
  });

  it("renders system label", () => {
    const svg = renderFromSource(`
system ECPlatform {
  label "ECプラットフォーム"
  service ECommerce
}
    `);
    expect(svg).toContain("ECプラットフォーム");
  });

  it("renders deploy button on service node when serviceIdsWithDeploy contains its id", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
  }
  service Payment {
    label "決済"
  }
}
      `,
      undefined,
      new Set(["ECommerce"]),
      undefined,
      true,
    );
    expect(svg).toContain('data-deploy-button="ECommerce"');
    expect(svg).not.toContain('data-deploy-button="Payment"');
    // Lock the deploy glyph's exact serialization: "D" in accent color, 9px,
    // bold, no font-style. The all-views byte-identity harness never emits a
    // deploy button (it passes no serviceIdsWithDeploy), so this order-sensitive
    // tail is what fences the `bold` branch of the shared `renderIconButton`.
    expect(svg).toContain(
      'fill="#3B82F6" font-size="9px" font-family="sans-serif" font-weight="bold">D</text>',
    );
  });

  it("renders clickable team button when service is owned by a team", () => {
    const svg = renderFromSource(`
system Test {
  service ECommerce {
    label "ECサイト"
  }
}
organization Corp {
  team ecTeam {
    owns ECommerce
  }
}
    `);
    expect(svg).toContain('data-team-button="ecTeam"');
    expect(svg).toContain('data-meta-glyph="team"');
  });

  it("renders info button on leaf service node with description", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
    description "商品管理と注文処理"
  }
}
    `,
      undefined,
      undefined,
      undefined,
      true,
    );
    expect(svg).toContain('data-info-button="ECommerce"');
    // Lock the info glyph's exact serialization: "i" in muted color, 10px,
    // italic, no font-weight — the italic branch of the shared
    // `renderIconButton`, distinct from the deploy button's bold branch.
    expect(svg).toContain(
      'fill="#64748B" font-size="10px" font-family="sans-serif" font-style="italic">i</text>',
    );
  });

  it("renders info button on leaf service node with team (from ownerIndex)", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
  }
}
organization Corp {
  team ecTeam {
    owns ECommerce
  }
}
      `,
      undefined,
      undefined,
      undefined,
      true,
    );
    expect(svg).toContain('data-info-button="ECommerce"');
  });

  it("does not render info button on node with no metadata", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
  }
}
    `,
      undefined,
      undefined,
      undefined,
      true,
    );
    expect(svg).not.toContain('data-info-button="ECommerce"');
  });

  describe("corner lane (#2420)", () => {
    const withEverything = `
system Test {
  service ECommerce @deprecated {
    label "ECサイト"
    description "商品管理と注文処理"
  }
}
    `;

    it("draws no i / D buttons in static output — there is nothing to click", () => {
      const svg = renderFromSource(withEverything, undefined, new Set(["ECommerce"]));
      expect(svg).not.toContain("data-info-button");
      expect(svg).not.toContain("data-deploy-button");
      expect(svg).not.toContain("krs-node-controls");
      // The annotation chip is content, so it stays.
      expect(svg).toContain('data-node-badge="ECommerce"');
    });

    it("draws both buttons, classed as strippable chrome, when the viewer asks", () => {
      const svg = renderFromSource(
        withEverything,
        undefined,
        new Set(["ECommerce"]),
        undefined,
        true,
      );
      expect(svg).toContain('data-info-button="ECommerce"');
      expect(svg).toContain('data-deploy-button="ECommerce"');
      expect(svg).toContain('class="krs-node-controls"');
    });

    it("keeps the buttons inside a user card's drawn body, not over its border", () => {
      // The user shape's card starts a medallion radius below the bounding box,
      // so a lane anchored to the box straddles the top border (reported on
      // #2444). The card rect is the second <rect> — the first is the canvas.
      const svg = renderFromSource(
        `
system Test {
  user Customer [human] {
    label "顧客"
    description "商品を購入する一般ユーザー"
  }
}
    `,
        undefined,
        undefined,
        undefined,
        true,
      );
      const card =
        /data-node-id="Customer"[^>]*><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/.exec(svg)!;
      const cardTop = Number(card[2]);
      const button = /data-info-button[\s\S]{0,200}?cy="([\d.]+)" r="8"/.exec(svg)!;
      expect(Number(button[1]) - 8).toBeGreaterThanOrEqual(cardTop);
    });

    it("keeps the chip clear of the buttons and inside the card", () => {
      const svg = renderFromSource(
        withEverything,
        undefined,
        new Set(["ECommerce"]),
        undefined,
        true,
      );
      const node = /<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/.exec(svg)!;
      const cardX = Number(node[1]);
      const cardWidth = Number(node[2]);

      const chip =
        /data-node-badge="ECommerce"[^>]*><rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/.exec(
          svg,
        )!;
      const chipRight = Number(chip[1]) + Number(chip[2]);
      const buttonLeft = Math.min(
        ...[
          ...svg.matchAll(/data-(?:info|deploy)-button="ECommerce"[\s\S]{0,200}?cx="([\d.]+)"/g),
        ].map((m) => Number(m[1]) - 8),
      );

      expect(Number(chip[1])).toBeGreaterThanOrEqual(cardX);
      expect(chipRight).toBeLessThanOrEqual(buttonLeft);
      expect(buttonLeft).toBeLessThan(cardX + cardWidth);
    });
  });

  it("does not render deploy button when serviceIdsWithDeploy is not provided", () => {
    const svg = renderFromSource(`
system Test {
  service ECommerce {
    label "ECサイト"
  }
}
    `);
    expect(svg).not.toContain("data-deploy-button");
  });

  it("renders role text on user node", () => {
    const svg = renderFromSource(`
system Test {
  user Admin [human] {
    label "管理者"
    description "システムを運用する"
    role "システム管理者"
  }
}
    `);
    expect(svg).toContain("管理者");
    expect(svg).toContain("システムを運用する");
    expect(svg).toContain("システム管理者");
    expect(svg).toContain('font-style="italic"');
  });

  it("renders link button only when linkCount > 0 but no team (lines 482-489)", () => {
    const svg = renderFromSource(`
system Test {
  service ECommerce {
    label "ECサイト"
    link "https://example.com" "Wiki"
  }
}
    `);
    expect(svg).toContain("data-link-button");
    expect(svg).toContain('data-meta-glyph="link"');
    expect(svg).not.toContain("data-team-button");
  });

  it("renders both link and team buttons when service has both", () => {
    const svg = renderFromSource(`
system Test {
  service ECommerce {
    label "ECサイト"
    link "https://example.com" "Wiki"
  }
}
organization Corp {
  team ecTeam {
    owns ECommerce
  }
}
    `);
    expect(svg).toContain("data-link-button");
    expect(svg).toContain("data-team-button");
    expect(svg).toContain('data-meta-glyph="link"');
    expect(svg).toContain('data-meta-glyph="team"');
  });
});

describe("Icon mode rendering", () => {
  const CARD_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100">
    <g class="krs-pictogram" transform="translate(6, 4)">
      <rect width="20" height="20" fill="{{color}}"/>
    </g>
    <text class="krs-label" x="30" y="19" text-anchor="start"/>
    <text class="krs-description" x="8" y="44" text-anchor="start"/>
  </svg>`;

  beforeEach(() => {
    resetRegistryToBuiltins();
    loadAndRegisterIcon("service-icon", CARD_ICON_SVG, true);
  });

  it("uses fixed 160×100 node size for icon mode with description", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
    description "商品管理"
  }
}
      `,
      `service { shape: url("service-icon"); }`,
      undefined,
      "icon",
    );
    expect(svg).toContain("<svg");
    // viewBox 160×100 into 160×100 node → scale(1, 1)
    expect(svg).toContain("scale(1, 1)");
  });

  // #2533: the card is a fixed 160px in icon mode, so the text has to be
  // fitted to it. Before this, the label was emitted at full length and long
  // ones ran out of their card and printed over the neighbouring label.
  describe("text is fitted to the fixed card (#2533)", () => {
    const LONG = "Replace order snapshot (physical delete-insert)";

    it("truncates a label that cannot fit the card", () => {
      const svg = renderFromSource(
        `system S { service Svc { label "${LONG}" } }`,
        undefined,
        undefined,
        "icon",
      );
      expect(svg).not.toContain(LONG);
      expect(svg).toMatch(/<text[^>]*>Replace order[^<]*…<\/text>/);
    });

    it("leaves a label that already fits alone", () => {
      const svg = renderFromSource(
        `system S { service Svc { label "Cancel an order" } }`,
        undefined,
        undefined,
        "icon",
      );
      expect(svg).toContain(">Cancel an order</text>");
      expect(svg).not.toContain("…");
    });

    it("keeps shape mode untouched, where the card is measured to fit", () => {
      const svg = renderFromSource(`system S { service Svc { label "${LONG}" } }`);
      expect(svg).toContain(LONG);
    });

    it("wraps the description against the card, not the shape-mode content box", () => {
      // The shape-mode box is `width - NODE_PADDING_X * 2` = 80px on a 160px
      // card, which fits ~13 characters and broke a description into stubs.
      const svg = renderFromSource(
        `system S {
  service Svc {
    label "Svc"
    description "Handles order placement and tracking"
  }
}`,
        undefined,
        undefined,
        "icon",
      );
      const lines = [...svg.matchAll(/<text[^>]*font-size="11px"[^>]*>([^<]+)<\/text>/g)].map(
        (m) => m[1],
      );
      expect(lines.length).toBeGreaterThan(0);
      const longest = Math.max(...lines.map((l) => l.length));
      // Comfortably past what the old 80px box could hold, and still inside
      // the card: the description now uses the icon card's own budget.
      expect(longest).toBeGreaterThan(15);
      expect(lines.length).toBeLessThanOrEqual(2);
    });
  });

  it("uses fixed 160×56 node size for icon mode without description", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
  }
}
      `,
      `service { shape: url("service-icon"); }`,
      undefined,
      "icon",
    );
    expect(svg).toMatch(/<rect[^>]*width="160"[^>]*height="56"/);
    // The 160×100 card design keeps its native size on the shorter card (#4358)
    expect(svg).toContain("scale(1, 1)");
  });

  it("truncates long label in icon mode", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "This is a very long service name that exceeds the width"
  }
}
      `,
      `service { shape: url("service-icon"); }`,
      undefined,
      "icon",
    );
    expect(svg).toContain("…");
    expect(svg).not.toContain("that exceeds the width");
  });

  it("wraps description to multiple lines in icon mode", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    description "This is a long description that should be wrapped into multiple lines inside the card"
  }
}
      `,
      `service { shape: url("service-icon"); }`,
      undefined,
      "icon",
    );
    expect(svg).toContain("<tspan");
  });

  it("limits description to 3 lines with ellipsis in icon mode", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    description "AAAA BBBB CCCC DDDD EEEE FFFF GGGG HHHH IIII JJJJ KKKK LLLL MMMM NNNN OOOO PPPP QQQQ RRRR SSSS"
  }
}
      `,
      `service { shape: url("service-icon"); }`,
      undefined,
      "icon",
    );
    // Should have at most 3 tspan elements
    const tspanCount = (svg.match(/<tspan/g) ?? []).length;
    expect(tspanCount).toBeLessThanOrEqual(3);
    expect(tspanCount).toBeGreaterThan(0);
    expect(svg).toContain("…");
  });

  it("injects color placeholder in builtIn icon", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "EC"
  }
}
      `,
      `service { shape: url("service-icon"); }`,
      undefined,
      "icon",
    );
    // The {{color}} placeholder should be replaced with actual color value
    expect(svg).not.toContain("{{color}}");
  });

  it("renders a border rect before icon body in icon mode", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
  }
}
      `,
      `service { shape: url("service-icon"); }`,
      undefined,
      "icon",
    );
    // A card frame rect must appear before the icon <g> element
    const rectIdx = svg.indexOf("<rect");
    const iconGIdx = svg.indexOf("<g transform=");
    expect(rectIdx).toBeGreaterThan(-1);
    expect(iconGIdx).toBeGreaterThan(-1);
    expect(rectIdx).toBeLessThan(iconGIdx);
  });

  it("border rect uses node's border-color and background-color", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
  }
}
      `,
      `service { shape: url("service-icon"); background-color: #123456; border-color: #ABCDEF; border-width: 3px; }`,
      undefined,
      "icon",
    );
    expect(svg).toContain('fill="#123456"');
    expect(svg).toContain('stroke="#ABCDEF"');
    expect(svg).toContain('stroke-width="3"');
  });

  it("border rect uses border-radius from resolved style", () => {
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
  }
}
      `,
      `service { shape: url("service-icon"); border-radius: 12px; }`,
      undefined,
      "icon",
    );
    expect(svg).toContain('rx="12"');
    expect(svg).toContain('ry="12"');
  });

  it("gives a built-in shape one rect and an icon shape a card frame, in either mode", () => {
    // A built-in shape paints its own fill/stroke, so it gets no card frame
    // on top. An icon body paints none, so it gets one — in shape mode too
    // since #2696, which is why the counts below are equal rather than the
    // frame being an icon-mode-only marker. See external-icon-card.test.ts.
    const MODEL = `
system Test {
  service ECommerce {
    label "ECサイト"
  }
}
      `;
    const rects = (svg: string): number => (svg.match(/<rect\s/g) ?? []).length;
    const builtinShape = renderFromSource(MODEL);
    const iconInShapeMode = renderFromSource(MODEL, `service { shape: url("service-icon"); }`);
    const iconInIconMode = renderFromSource(
      MODEL,
      `service { shape: url("service-icon"); }`,
      undefined,
      "icon",
    );

    // The icon SVG's own pictogram rect is the second one in both modes.
    expect(rects(iconInShapeMode)).toBe(rects(builtinShape) + 1);
    expect(rects(iconInIconMode)).toBe(rects(iconInShapeMode));
  });

  it("renders description as single-line text when icon template is used in shape mode (lines 343-359)", () => {
    // Shape mode (no displayMode) with an icon template that has a description slot.
    // → Falls into the else branch of `if (iconMode)` inside the description slot block.
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
    description "商品管理と注文処理"
  }
}
      `,
      `service { shape: url("service-icon"); }`,
      // No displayMode → iconMode = false → single-line description via lines 343-359
    );
    expect(svg).toContain("商品管理");
    // Should NOT have tspan elements (wrapText is not called in shape mode)
    expect(svg).not.toContain("<tspan");
  });

  it("truncates description with wrapText when exactly 3 lines are exceeded using CJK text (lines 681-683)", () => {
    // CJK chars are 1.5× wide. 144px / (6.5*1.5=9.75) ≈ 14 chars per line.
    // A 60-char CJK description (summarized to 50+…=51 chars) fills 3 full lines,
    // triggering the maxLines truncation path in wrapText at line 681.
    const longCjkDesc = "ア".repeat(60);
    const svg = renderFromSource(
      `
system Test {
  service ECommerce {
    description "${longCjkDesc}"
  }
}
      `,
      `service { shape: url("service-icon"); }`,
      undefined,
      "icon",
    );
    const tspanCount = (svg.match(/<tspan/g) ?? []).length;
    expect(tspanCount).toBe(3);
    expect(svg).toContain("…");
  });

  it("shape mode rendering is unchanged when displayMode is undefined", () => {
    const svgDefault = renderFromSource(`
system Test {
  service ECommerce {
    label "ECサイト"
    description "商品管理"
  }
}
    `);
    const svgShape = renderFromSource(
      `
system Test {
  service ECommerce {
    label "ECサイト"
    description "商品管理"
  }
}
      `,
      undefined,
      undefined,
      "shape",
    );
    // Both should produce identical output (no icon mode behavior)
    expect(svgDefault).toBe(svgShape);
  });
});

describe("cyclic edge rendering", () => {
  // Parse marks the cycle (#2791); no `analyze()` call is needed before rendering.
  function renderParsed(krs: string): string {
    const parseResult = Parser.parse(krs);
    const sheets = [getBuiltinStyleSheet()];
    const styles = resolveStyles(parseResult.value.systems, sheets);
    const viewSlice = extractView(parseResult.value.systems, []);
    return render(viewSlice, styles);
  }

  it("renders cyclic edge with krs-edge--cyclic class", () => {
    const krs = `
system S {
  service A {}
  service B {}
  A -> B
  B -> A
}
`;
    const svg = renderParsed(krs);
    expect(svg).toContain('class="krs-edge--cyclic"');
  });

  it("does not add krs-edge--cyclic class to non-cyclic edges", () => {
    const krs = `
system S {
  service A {}
  service B {}
  A -> B
}
`;
    const svg = renderParsed(krs);
    expect(svg).not.toContain('class="krs-edge--cyclic"');
  });

  it("renders cyclic edges with red color from builtin style", () => {
    const krs = `
system S {
  service A {}
  service B {}
  A -> B
  B -> A
}
`;
    const svg = renderParsed(krs);
    expect(svg).toContain("#EF4444");
  });

  describe("diff state attributes", () => {
    function renderWithDiff(
      krs: string,
      nodeDiff: Map<string, string>,
      edgeDiff: Map<string, string>,
    ): string {
      const parseResult = Parser.parse(krs);
      const styles = resolveStyles(parseResult.value.systems, [getBuiltinStyleSheet()]);
      const viewSlice = extractView(parseResult.value.systems, ["S"]);
      assignEdgeCanonicalIds(viewSlice.childEdges);
      return render(
        viewSlice,
        styles,
        undefined,
        parseResult.value.ownerIndex,
        undefined,
        undefined,
        {
          nodeDiffState: nodeDiff,
          edgeDiffState: edgeDiff,
        },
      );
    }

    it("emits data-diff-state on nodes that have a diff entry", () => {
      const krs = `
system S {
  service A {}
  service B {}
}
`;
      const svg = renderWithDiff(
        krs,
        new Map([
          ["A", "added"],
          ["B", "removed"],
        ]),
        new Map(),
      );
      expect(svg).toContain('data-node-id="A"');
      expect(svg).toContain('data-diff-state="added"');
      expect(svg).toContain('data-diff-state="removed"');
    });

    it("emits data-diff-state on edges that have a diff entry", () => {
      const krs = `
system S {
  service A {}
  service B {}
  A -> B
}
`;
      const svg = renderWithDiff(krs, new Map(), new Map([["A->B", "added"]]));
      expect(svg).toContain('data-edge-from="A"');
      expect(svg).toContain('data-edge-to="B"');
      expect(svg).toContain('data-diff-state="added"');
    });

    it("emits data-edge-canonical-id and data-edge-kind for unauthored edges", () => {
      const krs = `
system S {
  service A {}
  service B {}
  A -> B
  A --> B "async"
}
`;
      const svg = renderWithDiff(krs, new Map(), new Map());
      // `>` is XML-escaped inside attribute values; the browser unescapes it
      // when reading the attribute via the DOM (verified separately in the
      // PreviewPane menu test).
      expect(svg).toContain('data-edge-canonical-id="A-&gt;B"');
      expect(svg).toContain('data-edge-canonical-id="A--&gt;B"');
      expect(svg).toContain('data-edge-kind="sync"');
      expect(svg).toContain('data-edge-kind="async"');
    });

    it("emits data-edge-canonical-id from the author id when present", () => {
      const krs = `
system S {
  service A {}
  service B {}
  A -> B "primary" #criticalWrite
}
`;
      const svg = renderWithDiff(krs, new Map(), new Map());
      expect(svg).toContain('data-edge-canonical-id="criticalWrite"');
    });

    it("emits data-edge-label only for labelled edges", () => {
      const krs = `
system S {
  service A {}
  service B {}
  service C {}
  A -> B "Process payment"
  A -> C
}
`;
      const svg = renderWithDiff(krs, new Map(), new Map());
      expect(svg).toContain('data-edge-label="Process payment"');
      // The unlabelled A -> C edge must not carry an empty data-edge-label.
      expect(svg.match(/data-edge-label=/g)).toHaveLength(1);
    });

    it("emits the edge property block's payload as data attributes (#2543)", () => {
      const krs = `
system S {
  service A {}
  service B {}
  service C {}
  A -> B {
    label       "Process payment"
    description "At-least-once."
    link        "https://runbook.example.com/pay" "Runbook"
  }
  A -> C "plain"
}
`;
      const svg = renderWithDiff(krs, new Map(), new Map());
      expect(svg).toContain('data-edge-description="At-least-once."');
      expect(svg).toContain("Runbook");
      // The shorthand edge carries neither attribute, so a file that writes no
      // block produces the SVG it always did.
      expect(svg.match(/data-edge-description=/g)).toHaveLength(1);
      expect(svg.match(/data-edge-links=/g)).toHaveLength(1);
    });

    it("gives every edge a hit area even without a canonical id (#2543, #2632)", () => {
      // Two edges share the base `A->B` with no #<id>, so the canonical-id pass
      // clears both. The one carrying prose still needs to be clickable, and
      // the other one still needs to be hoverable.
      const krs = `
system S {
  service A {}
  service B {}
  A -> B {
    description "the one with prose"
  }
  A -> B "the other one"
}
`;
      const svg = renderWithDiff(krs, new Map(), new Map());
      expect(svg).not.toContain("data-edge-canonical-id");
      expect(svg).toContain('data-edge-description="the one with prose"');
      expect(svg.match(/class="krs-edge__hitline"/g)).toHaveLength(2);
      // …but not the right-click advertisement: `krs-edge--interactive` gives
      // `cursor: context-menu`, and no direction menu can open for an edge with
      // no canonical id to write a selector against.
      expect(svg).not.toContain("krs-edge--interactive");
    });

    it("keeps the property block's payload on a ghost rendering of the edge (#2543)", () => {
      // On the BillingService service view, the cross-service `Billing -> Contract`
      // edge is drawn as a ghost domain edge. That is the only place this edge
      // appears on that view, so dropping its prose there would make the
      // accepted vocabulary invisible on the view it was written for.
      const krs = `
system ECPlatform {
  service ECommerce {
    domain Contract {}
  }
  service BillingService {
    domain Billing {
      Billing -> Contract {
        label       "creates from contract"
        description "Only for contracts past their cooling-off window."
      }
    }
  }
}
`;
      const parseResult = Parser.parse(krs);
      const styles = resolveStyles(parseResult.value.systems, [getBuiltinStyleSheet()]);
      const viewSlice = extractView(parseResult.value.systems, ["ECPlatform", "BillingService"]);
      expect(viewSlice.ghostDomainEdges).toHaveLength(1);
      const svg = render(viewSlice, styles, undefined, parseResult.value.ownerIndex);
      expect(svg).toContain(
        'data-edge-description="Only for contracts past their cooling-off window."',
      );
    });

    it("marks edges with a canonical id as interactive and emits a wide transparent hitline", () => {
      const krs = `
system S {
  service A {}
  service B {}
  A -> B
}
`;
      const svg = renderWithDiff(krs, new Map(), new Map());
      // Interactive class signals hover/cursor styling in the app layer.
      expect(svg).toContain('class="krs-edge krs-edge--interactive"');
      // Wide transparent hitline behind the visible stroke for easier targeting.
      expect(svg).toContain('class="krs-edge__hitline"');
      expect(svg).toMatch(/stroke="transparent"\s+stroke-width="14"/);
    });

    it("omits data-diff-state when no diff entry is provided", () => {
      const krs = `
system S {
  service A {}
}
`;
      const svg = renderWithDiff(krs, new Map(), new Map());
      // The node group still renders, but without the diff attribute
      expect(svg).toContain('data-node-id="A"');
      expect(svg).not.toContain("data-diff-state");
    });
  });

  describe("annotation badge diff (Issue #738 / design doc D-2)", () => {
    function renderWithDiffMeta(
      krs: string,
      nodeDiffMeta: Map<string, import("../diff/view-diff.js").NodeDiffMeta>,
    ): string {
      const parseResult = Parser.parse(krs);
      const styles = resolveStyles(parseResult.value.systems, [getBuiltinStyleSheet()]);
      const viewSlice = extractView(parseResult.value.systems, ["S"]);
      assignEdgeCanonicalIds(viewSlice.childEdges);
      return render(
        viewSlice,
        styles,
        undefined,
        parseResult.value.ownerIndex,
        undefined,
        undefined,
        { nodeDiffMeta },
      );
    }

    it("marks the merged badge as added when an annotation was added", () => {
      const krs = `
system S {
  service A @deprecated {}
}
`;
      const svg = renderWithDiffMeta(
        krs,
        new Map([
          [
            "A",
            {
              state: "unchanged",
              changes: { annotations: { added: ["deprecated"], removed: [] } },
            },
          ],
        ]),
      );
      expect(svg).toContain('data-node-badge="A"');
      expect(svg).toMatch(/data-node-badge="A"[^>]*data-diff-state="added"/);
      expect(svg).toContain('data-annotation-added="deprecated"');
    });

    it("renders a ghost removed badge when the node has no current badge", () => {
      const krs = `
system S {
  service A {}
}
`;
      const svg = renderWithDiffMeta(
        krs,
        new Map([
          [
            "A",
            {
              state: "unchanged",
              changes: { annotations: { added: [], removed: ["deprecated"] } },
            },
          ],
        ]),
      );
      expect(svg).toMatch(/data-node-badge="A"[^>]*data-diff-state="removed"/);
      expect(svg).toContain('data-annotation-removed="deprecated"');
      // The ghost pill rides the same corner lane as a live chip, so it lands
      // inside the card rather than in the old floating position above it
      // (#2420). `y` above the card top would mean it escaped the lane.
      const card = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/.exec(svg)!;
      const ghost = /data-diff-state="removed"><rect x="([\d.]+)" y="([\d.]+)"/.exec(svg)!;
      expect(Number(ghost[2])).toBeGreaterThan(Number(card[2]));
      expect(Number(ghost[1])).toBeGreaterThan(Number(card[1]));
      expect(Number(ghost[1])).toBeLessThan(Number(card[1]) + Number(card[3]));
    });

    it("keeps annotation-only nodes at state=unchanged on the main group", () => {
      const krs = `
system S {
  service A @deprecated {}
}
`;
      const svg = renderWithDiffMeta(
        krs,
        new Map([
          [
            "A",
            {
              state: "unchanged",
              changes: { annotations: { added: ["deprecated"], removed: [] } },
            },
          ],
        ]),
      );
      // The node <g> itself must stay "unchanged" (no amber border) even
      // though the badge carries its own added state.
      expect(svg).toMatch(/data-node-id="A"[^>]*data-diff-state="unchanged"/);
    });
  });

  // The ghost-domain sub-label (`(parentService)` under a cross-domain ghost
  // node) is only produced by the drill-down / cross-view layout path, which
  // the source-driven `extractView` fixtures above never exercise — so this
  // fragment's exact geometry (position, 0.75 font-size ratio, the `(...)`
  // wrapping) was otherwise unlocked. Drive `renderFromLayout` with a
  // hand-built `LayoutNode` carrying `subLabel` so any edit to `renderSubLabel`
  // fails here (mirrors the coordinate/wrapping contract).
  it("renders the ghost-domain sub-label as a wrapped, positioned <text>", () => {
    const styles = resolveStyles(
      Parser.parse('system S { service Svc { label "Svc" } }').value.systems,
      [getBuiltinStyleSheet()],
    );
    const node: LayoutNode = {
      kind: "domain",
      id: "Orders",
      label: "Orders",
      properties: { links: [] },
      linkCount: 0,
      hasChildren: false,
      hasDescription: false,
      x: 10,
      y: 20,
      width: 100,
      height: 50,
      ghost: true,
      subLabel: "Payments",
    };
    const layoutResult: LayoutResult = {
      nodes: new Map([["Orders", node]]),
      edges: [],
      containers: [],
      width: 200,
      height: 200,
    };
    const svg = renderFromLayout(layoutResult, styles);

    // Default node style: fontSize 13 → subLabelFontSize = round(13 * 0.75) = 10.
    // x = node.x + width/2 = 60; y = node.y + height + subLabelFontSize + 4 = 84.
    // Parent service name is wrapped in parentheses.
    // Vertical centring rides `dy`, not `dominant-baseline`, so the label keeps
    // its position in rasterizers that drop the attribute (#2473).
    expect(svg).toContain(
      '<text x="60" y="84" text-anchor="middle" dy="0.35em" ' +
        'fill="#F9FAFB" font-size="10px" font-family="sans-serif">(Payments)</text>',
    );
  });
});

// Hops used to be one `<path>` apiece and were 43% of a dense diagram's SVG.
// Consecutive hops of one edge and stroke now share a path (#2956, split per edge
// in #3090), and grouping must not reorder them: SVG paints later elements on
// top (TPL-2956).
describe("crossing hop paths (#2956)", () => {
  const RED = { color: "#dc143c", strokeWidth: 1.5 };
  const BLUE = { color: "#1e90ff", strokeWidth: 1.5 };

  // One horizontal edge per stroke in `strokes`, edge `i` running along y = 100 + 50i.
  const renderHops = (
    strokes: { color: string; strokeWidth: number }[],
    hops: HopMark[],
    junctions: JunctionMark[] = [],
    bands: TrunkBand[] = [],
  ): string => {
    const styles = resolveStyles(
      Parser.parse('system S { service Svc { label "Svc" } }').value.systems,
      [getBuiltinStyleSheet()],
    );
    const edges: LayoutEdge[] = strokes.map((stroke, i) => {
      styles.edges.set(`a${i}->b${i}`, { ...styles.defaultEdgeStyle, ...stroke });
      return {
        from: `a${i}`,
        to: `b${i}`,
        fromPoint: { x: 0, y: 100 + 50 * i },
        toPoint: { x: 600, y: 100 + 50 * i },
      };
    });
    const node: LayoutNode = {
      kind: "service",
      id: "Svc",
      label: "Svc",
      properties: { links: [] },
      linkCount: 0,
      hasChildren: false,
      hasDescription: false,
      x: 700,
      y: 700,
      width: 100,
      height: 50,
    };
    return renderFromLayout(
      {
        nodes: new Map([["Svc", node]]),
        edges,
        containers: [],
        width: 900,
        height: 900,
        crossingMarks: { hops, junctions, bands },
      },
      styles,
    );
  };
  const hopAt = (edge: number, x: number): HopMark => ({
    x,
    y: 100 + 50 * edge,
    halfWidth: 6,
    angle: 0,
    edge,
  });
  const hopPaths = (svg: string) => {
    const layer = svg.match(/<g class="crossing-marks">.*?<\/g>/s)?.[0] ?? "";
    return [
      ...layer.matchAll(
        /<path d="([^"]*)" fill="none" stroke="([^"]*)" stroke-width="([^"]*)" data-edges="([^"]*)"/g,
      ),
    ].map((m) => ({
      subpaths: m[1].split(/ (?=M )/),
      color: m[2],
      strokeWidth: Number(m[3]),
      edges: m[4],
    }));
  };

  it("draws consecutive hops of one edge and stroke as one <path>, in their original order", () => {
    const paths = hopPaths(renderHops([RED], [hopAt(0, 100), hopAt(0, 200), hopAt(0, 300)]));
    expect(paths).toHaveLength(1);
    expect(paths[0].subpaths.map((d) => d.split(" ")[1])).toEqual(["94", "194", "294"]);
  });

  it("starts a new <path> whenever the host edge changes, even in one stroke (#3090)", () => {
    // A path shared by two edges would stay bright on hover for both, while the
    // line it bridges dims with its own edge.
    const paths = hopPaths(renderHops([RED, RED], [hopAt(0, 100), hopAt(1, 200), hopAt(0, 300)]));
    expect(paths.map((p) => p.edges)).toEqual(["0", "1", "0"]);
  });

  it("starts a new <path> whenever the stroke changes, so A, B, A stays three paths", () => {
    // Folding the second red hop into the first path would paint it under the
    // blue one, which was drawn before it.
    const paths = hopPaths(renderHops([RED, BLUE], [hopAt(0, 100), hopAt(1, 200), hopAt(0, 300)]));
    expect(paths.map((p) => p.color)).toEqual([RED.color, BLUE.color, RED.color]);
  });

  it("splits on stroke width alone, since width is part of what a hop paints", () => {
    const thick = { ...RED, strokeWidth: 3 };
    const paths = hopPaths(renderHops([RED, thick], [hopAt(0, 100), hopAt(1, 200)]));
    expect(paths.map((p) => p.strokeWidth)).toEqual([1.5, 3]);
  });

  it("paints each path in the stroke of the edge whose hops it holds, and names that edge", () => {
    const paths = hopPaths(
      renderHops([RED, BLUE], [hopAt(0, 100), hopAt(0, 150), hopAt(1, 200), hopAt(1, 300)]),
    );
    expect(paths).toEqual([
      { subpaths: [expect.any(String), expect.any(String)], ...RED, edges: "0" },
      { subpaths: [expect.any(String), expect.any(String)], ...BLUE, edges: "1" },
    ]);
  });

  it("keeps every hop's geometry: the subpaths, in order, are the arcs drawn one by one", () => {
    // The pre-#2956 per-hop `d`, written out by hand so a change to the arc
    // itself fails here and not only in the grouping.
    const hops: HopMark[] = [
      hopAt(0, 100),
      { x: 250.004, y: 175, halfWidth: 9.5, angle: 33.3, edge: 1, ry: 11 },
      hopAt(0, 400),
    ];
    const paths = hopPaths(renderHops([RED, RED], hops));
    expect(paths.flatMap((p) => p.subpaths)).toEqual([
      `M 94 100 A 6 ${HOP_RADIUS} 0 0 1 106 100`,
      "M 242.06 169.78 A 9.5 11 33.3 0 1 257.94 180.22",
      `M 394 100 A 6 ${HOP_RADIUS} 0 0 1 406 100`,
    ]);
  });

  it("still draws the merge marks after every hop", () => {
    const svg = renderHops(
      [RED, BLUE],
      [hopAt(0, 100), hopAt(1, 200)],
      [{ x: 300, y: 100, edge: 0, count: 2, edges: [0, 1] }],
    );
    const layer = svg.match(/<g class="crossing-marks">.*?<\/g>/s)?.[0] ?? "";
    expect(layer.lastIndexOf("<path")).toBeLessThan(layer.indexOf("<circle"));
  });
});

// Hover dims the edges that are not in focus. The marks sit in their own layers,
// outside the edge groups, so each one names the edges it belongs to and those
// edges carry the index it names (#3090).
describe("crossing marks name their edges (#3090)", () => {
  const RED = { color: "#dc143c", strokeWidth: 1.5 };

  const renderMarks = (
    edgeCount: number,
    marks: { hops?: HopMark[]; junctions?: JunctionMark[]; bands?: TrunkBand[] },
  ): string => {
    const styles = resolveStyles(
      Parser.parse('system S { service Svc { label "Svc" } }').value.systems,
      [getBuiltinStyleSheet()],
    );
    const edges: LayoutEdge[] = Array.from({ length: edgeCount }, (_, i) => {
      styles.edges.set(`a${i}->b${i}`, { ...styles.defaultEdgeStyle, ...RED });
      return {
        from: `a${i}`,
        to: `b${i}`,
        fromPoint: { x: 0, y: 100 + 50 * i },
        toPoint: { x: 600, y: 100 + 50 * i },
      };
    });
    const node: LayoutNode = {
      kind: "service",
      id: "Svc",
      label: "Svc",
      properties: { links: [] },
      linkCount: 0,
      hasChildren: false,
      hasDescription: false,
      x: 700,
      y: 700,
      width: 100,
      height: 50,
    };
    return renderFromLayout(
      {
        nodes: new Map([["Svc", node]]),
        edges,
        containers: [],
        width: 900,
        height: 900,
        crossingMarks: {
          hops: marks.hops ?? [],
          junctions: marks.junctions ?? [],
          bands: marks.bands ?? [],
        },
      },
      styles,
    );
  };
  const edgeIndexOf = (svg: string, from: string): string | undefined => {
    const group = svg.match(new RegExp(`<g data-edge-from="${from}"[^>]*>`))?.[0] ?? "";
    return group.match(/data-edge-index="([^"]*)"/)?.[1];
  };
  const hop = (edge: number): HopMark => ({
    x: 300,
    y: 100 + 50 * edge,
    halfWidth: 6,
    angle: 0,
    edge,
  });

  it("tags both elements of a count chip with every edge the spine carries past it", () => {
    const svg = renderMarks(3, {
      junctions: [{ x: 300, y: 100, edge: 2, count: 2, edges: [1, 2] }],
    });
    const layer = svg.match(/<g class="crossing-marks">.*?<\/g>/s)?.[0] ?? "";
    expect(layer).toMatch(/<circle [^>]*data-edges="1 2"/);
    expect(layer).toMatch(/<text [^>]*data-edges="1 2"/);
  });

  it("tags a band with every edge it carries, and keeps its 0.4 as a stroke opacity", () => {
    // A CSS `opacity` replaces an `opacity` attribute but multiplies a
    // `stroke-opacity`, so only the latter lets hover dim the band as far as its lines.
    const band: TrunkBand = {
      points: [
        { x: 50, y: 100 },
        { x: 50, y: 300 },
      ],
      count: 3,
      edge: 0,
      edges: [0, 1, 2],
    };
    const svg = renderMarks(3, { bands: [band] });
    const polyline = svg.match(/<g class="trunk-bands">(<polyline [^>]*>)/)?.[1] ?? "";
    expect(polyline).toContain('data-edges="0 1 2"');
    expect(polyline).toContain('stroke-opacity="0.4"');
    expect(polyline).not.toMatch(/ opacity=/);
  });

  it("gives the edges a mark names the same index, and no other edge one", () => {
    const svg = renderMarks(3, {
      hops: [hop(0)],
      junctions: [{ x: 300, y: 200, edge: 2, count: 2, edges: [0, 2] }],
    });
    expect(edgeIndexOf(svg, "a0")).toBe("0");
    expect(edgeIndexOf(svg, "a1")).toBeUndefined();
    expect(edgeIndexOf(svg, "a2")).toBe("2");
  });

  it("names only indices some edge carries", () => {
    const svg = renderMarks(4, {
      hops: [hop(3), hop(1)],
      junctions: [{ x: 300, y: 200, edge: 2, count: 2, edges: [1, 2] }],
      bands: [
        {
          points: [
            { x: 50, y: 100 },
            { x: 50, y: 300 },
          ],
          count: 2,
          edge: 0,
          edges: [0, 2],
        },
      ],
    });
    const indices = new Set([...svg.matchAll(/data-edge-index="(\d+)"/g)].map((m) => m[1]));
    const named = [...svg.matchAll(/data-edges="([^"]*)"/g)].flatMap((m) => m[1].split(" "));
    expect(named.length).toBeGreaterThan(0);
    for (const index of named) expect(indices).toContain(index);
  });

  it("leaves a canvas without marks byte-identical: no edge gets an index", () => {
    expect(renderMarks(2, {})).not.toContain("data-edge-index");
  });
});

// #3157: the facet overlay and diff mode dim edges, but the crossing marks that
// belong to them stayed bright. A mark now follows its edges: dimmed only when
// every edge it names is, the rule node focus and hover follow (#3090).
describe("crossing marks follow their edges' dim (#3157)", () => {
  // Three horizontal edges; edge 0 carries the selected facet, 1 and 2 do not.
  const renderWith = (
    marks: { hops?: HopMark[]; junctions?: JunctionMark[]; bands?: TrunkBand[] },
    options: { facet?: boolean; diffStates?: (string | undefined)[] } = {},
  ): string => {
    const styles = resolveStyles(
      Parser.parse('system S { service Svc { label "Svc" } }').value.systems,
      [getBuiltinStyleSheet()],
    );
    const edges: LayoutEdge[] = [0, 1, 2].map((i) => ({
      from: `a${i}`,
      to: `b${i}`,
      fromPoint: { x: 0, y: 100 + 50 * i },
      toPoint: { x: 600, y: 100 + 50 * i },
      ...(i === 0 ? { facets: ["pii"] } : {}),
      ...(options.diffStates?.[i] !== undefined
        ? { diffState: options.diffStates[i] as LayoutEdge["diffState"] }
        : {}),
    }));
    const node: LayoutNode = {
      kind: "service",
      id: "Svc",
      label: "Svc",
      properties: { links: [] },
      linkCount: 0,
      hasChildren: false,
      hasDescription: false,
      x: 700,
      y: 700,
      width: 100,
      height: 50,
    };
    return renderFromLayout(
      {
        nodes: new Map([["Svc", node]]),
        edges,
        containers: [],
        width: 900,
        height: 900,
        crossingMarks: {
          hops: marks.hops ?? [],
          junctions: marks.junctions ?? [],
          bands: marks.bands ?? [],
        },
      },
      styles,
      undefined,
      undefined,
      undefined,
      undefined,
      options.facet
        ? {
            facetOverlay: {
              entries: [{ id: "pii", label: "PII", color: "#ff00ff" }],
              membership: new Map(),
              membershipByPath: new Map(),
              colorOf: new Map([["pii", "#ff00ff"]]),
            },
          }
        : undefined,
    );
  };
  const hop = (edge: number): HopMark => ({
    x: 300,
    y: 100 + 50 * edge,
    halfWidth: 6,
    angle: 0,
    edge,
  });
  const junction = (edges: number[]): JunctionMark =>
    ({ x: 300, y: 150, count: edges.length, edge: edges[0], edges }) as JunctionMark;
  const band = (edges: number[]): TrunkBand =>
    ({
      points: [
        { x: 100, y: 150 },
        { x: 400, y: 150 },
      ],
      count: edges.length,
      edge: edges[0],
      edges,
    }) as TrunkBand;
  /** The element carrying `data-edges="<edges>"`, with any dim wrapper before it. */
  const markFor = (svg: string, tag: string, edges: string) =>
    new RegExp(`(<g opacity="[^"]+">)?<${tag} [^>]*data-edges="${edges}"[^>]*>`).exec(svg);

  it("dims a mark under the facet overlay when every edge it names is dimmed", () => {
    const svg = renderWith(
      { hops: [hop(1), hop(0)], junctions: [junction([1, 2])], bands: [band([1, 2])] },
      { facet: true },
    );
    expect(markFor(svg, "path", "1")?.[1]).toBe('<g opacity="0.28">');
    expect(markFor(svg, "circle", "1 2")?.[1]).toBe('<g opacity="0.28">');
    expect(markFor(svg, "text", "1 2")?.[1]).toBe('<g opacity="0.28">');
    expect(markFor(svg, "polyline", "1 2")?.[1]).toBe('<g opacity="0.28">');
  });

  it("keeps a mark bright when one of its edges is lit", () => {
    const svg = renderWith(
      { hops: [hop(0)], junctions: [junction([0, 1])], bands: [band([0, 2])] },
      { facet: true },
    );
    // Each mark is drawn, with no dim wrapper before it.
    const marks = [
      markFor(svg, "path", "0"),
      markFor(svg, "circle", "0 1"),
      markFor(svg, "polyline", "0 2"),
    ];
    expect(marks.map((m) => m !== null)).toEqual([true, true, true]);
    expect(marks.map((m) => m?.[1])).toEqual([undefined, undefined, undefined]);
  });

  it("marks a mark unchanged in compare mode only when every edge it names is", () => {
    const svg = renderWith(
      { hops: [hop(1)], junctions: [junction([0, 1])], bands: [band([1, 2])] },
      { diffStates: ["added", "unchanged", "unchanged"] },
    );
    expect(markFor(svg, "path", "1")?.[0]).toContain('data-diff-state="unchanged"');
    expect(markFor(svg, "polyline", "1 2")?.[0]).toContain('data-diff-state="unchanged"');
    expect(markFor(svg, "circle", "0 1")?.[0]).not.toContain("data-diff-state");
  });

  it("changes nothing with no facet selected and diff mode off (TPL-2174)", () => {
    const svg = renderWith({
      hops: [hop(1)],
      junctions: [junction([1, 2])],
      bands: [band([1, 2])],
    });
    // Each mark is drawn, so the absences below are about the marks.
    const marks = [
      markFor(svg, "path", "1"),
      markFor(svg, "circle", "1 2"),
      markFor(svg, "polyline", "1 2"),
    ];
    expect(marks.map((m) => m !== null)).toEqual([true, true, true]);
    expect(svg).not.toContain('<g opacity="0.28">');
    expect(svg).not.toContain("data-diff-state");
  });
});

describe("render with level links", () => {
  it("returns a drawing that declares the prefix its links use (#4286)", () => {
    const { systems } = Parser.parse("system Shop { service Orders {} }").value;
    const slice = extractView(systems, []);
    const links = new Map([[cardLinkKey(["Shop", "Orders"]), "system-Shop-Orders"]]);
    const styles = resolveStyles(systems, [getBuiltinStyleSheet()]);
    const svg = render(slice, styles, undefined, undefined, undefined, links);
    expect(svg).toContain('xlink:href="#system-Shop-Orders"');
    expect(svg).toMatch(/^<svg [^>]*xmlns:xlink="/);
  });
});
