import { beforeEach, describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import type { SvgResult } from "./all-layers-svg.js";
import { buildAllViewsSvg, buildDrillDownSvg, buildDrillDownSvgOrg } from "./drill-down-svg.js";
import { loadExampleCorpus, renderEveryView } from "./fixtures/example-corpus.js";
import { resetRegistryToBuiltins } from "./shapes.js";
import { anchorId, sanitizeId } from "./svg-renderer.js";

// #4138: `sanitizeId` turned every non-ASCII character into `_`, so two Japanese
// ids of one length shared an anchor and one card opened the other's level. AT-4138.

beforeEach(() => {
  resetRegistryToBuiltins();
});

const anchorsOf = (svg: string): string[] =>
  [...svg.matchAll(/\sid="(krs-[^"]*)"/g)].map((m) => m[1]);

const repeated = (values: string[]): string[] =>
  values.filter((value, i) => values.indexOf(value) !== i);

/** The params of every `drill-anchor-shared` the bundle reported. */
const shared = ({ diagnostics }: SvgResult) =>
  diagnostics.flatMap((d) => (d.code === "drill-anchor-shared" ? [d.params] : []));

/** The body of the only level with this anchor. */
const levelBody = (svg: string, anchor: string): string => {
  const levels = svg.split(/(?=<g id="krs-[^"]*" class="krs-view)/);
  const own = levels.filter((level) => level.startsWith(`<g id="${anchor}"`));
  expect(own).toHaveLength(1);
  return own[0];
};

/** Path of every linked card on a level, with the anchor its link opens. */
const cardLinks = (body: string): Record<string, string> =>
  Object.fromEntries(
    [
      ...body.matchAll(
        /<a [^>]*xlink:href="#([^"]+)"><g data-node-id="[^"]+" data-node-path="([^"]+)"/g,
      ),
    ].map((m) => [m[2], m[1]]),
  );

describe("sanitizeId", () => {
  // Published permalinks hold these (docs/spec/permalink.md): the right-hand
  // side is what karasu has always emitted and must not change.
  it.each([
    ["Payment", "Payment"],
    ["payment-api", "payment-api"],
    ["order_svc2", "order_svc2"],
    ["order/svc", "order_svc"],
    ["OrderDB.OrderTable", "OrderDB_OrderTable"],
    ["Edit a draft", "Edit_a_draft"],
    ["a:b?c#d%e", "a_b_c_d_e"],
  ])("leaves the anchor of the ASCII id %s as it was", (id, segment) => {
    expect(sanitizeId(id)).toBe(segment);
  });

  it("maps each ASCII character as it always has", () => {
    for (let code = 0; code < 0x80; code++) {
      const ch = String.fromCharCode(code);
      expect(sanitizeId(ch)).toBe(/[a-zA-Z0-9_-]/.test(ch) ? ch : "_");
    }
  });

  it.each(["編集", "公開", "ユーザー管理", "注文2", "Größe", "заказ", "café", "𠮷野家", "क्षमा"])(
    "keeps the letters, marks and digits of %s",
    (id) => {
      expect(sanitizeId(id)).toBe(id);
    },
  );

  it("replaces a symbol of any script", () => {
    expect(sanitizeId("受注・発注 (新)")).toBe("受注_発注__新_");
  });
});

// The model of the Issue.
const SAME_LENGTH = `
system Shop {
  service Web {
    domain "編集" { usecase Draft { resource DraftTable } }
    domain "公開" { usecase Publish { resource PostTable } }
  }
}
`;

const BUILDERS: [string, (src: string) => SvgResult][] = [
  ["buildDrillDownSvg", (src) => buildDrillDownSvg(Parser.parse(src).value)],
  ["buildAllViewsSvg", (src) => buildAllViewsSvg(Parser.parse(src).value)],
];

describe.each(BUILDERS)("%s: non-ASCII ids of one length (#4138)", (_name, build) => {
  it("opens each card's own level", () => {
    const result = build(SAME_LENGTH);
    expect(shared(result)).toEqual([]);
    const { svg } = result;
    expect(cardLinks(levelBody(svg, "krs-system-Web"))).toEqual({
      "Shop.Web.編集": "krs-system-編集",
      "Shop.Web.公開": "krs-system-公開",
    });
    expect(levelBody(svg, "krs-system-編集")).toContain('data-node-id="Draft"');
    expect(levelBody(svg, "krs-system-公開")).toContain('data-node-id="Publish"');
  });

  it("gives the entity views their own anchors too", () => {
    const { svg } = build(`
system Shop {
  service Web {
    domain "注文" { entity Order {} }
    domain "請求" { entity Invoice {} }
  }
}
`);
    expect(levelBody(svg, "krs-entity-注文")).toContain('data-node-id="Order"');
    expect(levelBody(svg, "krs-entity-請求")).toContain('data-node-id="Invoice"');
  });

  // Ids that differ only in symbols still meet in one anchor. A fragment opens
  // one level, so the second card is drawn without a link, as for two nodes of
  // one id (#2933), instead of opening the first one's level.
  it("never links a card to the level of an id that differs only in symbols", () => {
    const result = build(`
system Shop {
  service Web {
    domain "受注/発注" { usecase First {} entity A {} }
    domain "受注・発注" { usecase Second {} entity B {} }
  }
}
`);
    // Nothing else tells the author that `受注・発注` has no level (TPL-2075).
    expect(shared(result)).toEqual([
      { nodeId: "受注・発注", anchor: "krs-system-受注_発注", ownerId: "受注/発注" },
      { nodeId: "受注・発注", anchor: "krs-entity-受注_発注", ownerId: "受注/発注" },
    ]);
    const { svg } = result;
    expect(repeated(anchorsOf(svg))).toEqual([]);
    const web = levelBody(svg, "krs-system-Web");
    expect(Object.values(cardLinks(web))).toEqual(["krs-system-受注_発注"]);
    expect(web).toContain('data-node-id="受注・発注"');
    expect(levelBody(svg, "krs-system-受注_発注")).toContain('data-node-id="First"');
    expect(levelBody(svg, "krs-entity-受注_発注")).toContain('data-node-id="A"');
  });

  // Each view has its own anchors, so a node that has no entity view leaves
  // `#krs-entity-…` to the one that has it; `a_b` is a published ASCII link.
  it.each([
    [
      "a service",
      `service "a/b" { domain D { usecase U {} } } service W { domain a_b { entity E {} } }`,
    ],
    ["a domain without entities", `service W { domain "a/b" {} domain "a.b" { entity E {} } }`],
    [
      "a domain with usecases only",
      `service W { domain "a/b" { usecase U {} } domain a_b { entity E {} } }`,
    ],
  ])("keeps the entity view of a domain whose anchor %s would share", (_by, body) => {
    const { svg } = build(`system S { ${body} }`);
    expect(levelBody(svg, "krs-entity-a_b")).toContain('data-node-id="E"');
  });

  // A browser opens the first of two elements with one `id`, and a parent's level
  // came before its sibling's: published `#krs-system-a_b` links opened `U1`.
  it("leaves a shared ASCII anchor on the level it opened, whatever the depth", () => {
    const result = build(`
system S {
  service X { domain "a/b" { usecase U1 {} } }
  service "a.b" { domain D { usecase U2 {} } }
}
`);
    expect(shared(result)).toEqual([{ nodeId: "a.b", anchor: "krs-system-a_b", ownerId: "a/b" }]);
    const { svg } = result;
    expect(repeated(anchorsOf(svg))).toEqual([]);
    expect(levelBody(svg, "krs-system-a_b")).toContain('data-node-id="U1"');
    expect(cardLinks(levelBody(svg, "krs-system-X"))).toEqual({ "S.X.a/b": "krs-system-a_b" });
    // `a.b` has no level; the one below it is still written.
    expect(cardLinks(levelBody(svg, "krs-system-root"))).toEqual({ "S.X": "krs-system-X" });
    expect(levelBody(svg, "krs-system-D")).toContain('data-node-id="U2"');
  });

  // Two nodes of one id that the path index does not cover: the shallower one
  // names the anchor (#2933), though the walk writes the other one first.
  it("keeps #krs-system-q on the node it named when an id repeats at two depths", () => {
    const result = build(
      `system S { domain A { usecase q { resource r } } database q { table t {} } }`,
    );
    // Nodes of one id are documented in permalink.md, not reported (#2933).
    expect(shared(result)).toEqual([]);
    const { svg } = result;
    const q = levelBody(svg, "krs-system-q");
    expect(q).toContain('data-node-path="S.q.t"');
    expect(q).not.toContain('data-node-path="S.A.q.r"');
  });

  it("points the back button of an entity view at a level of its own path", () => {
    const { svg } = build(`
system S {
  service W {
    domain "a/b" { usecase U {} entity E {} }
    domain "c" { domain "a.b" { usecase V {} entity F {} } }
    domain "x/y" { usecase X {} }
    domain "x.y" { usecase Y {} entity G {} }
  }
}
`);
    const back = (anchor: string) =>
      /<a [^>]*xlink:href="#([^"]+)" tabindex="0"><g class="krs-back-button"/.exec(
        levelBody(svg, anchor),
      )?.[1];
    expect(back("krs-entity-a_b")).toBe("krs-system-a_b");
    // `x.y` has no level of its own: `#krs-system-x_y` shows `x/y`.
    expect(back("krs-entity-x_y")).toBe("krs-system-W");
  });
});

it("opens each team's own level in the org view (#4138)", () => {
  const result = buildDrillDownSvgOrg(
    Parser.parse(`
organization Acme {
  team "開発" { member alice {} }
  team "運用" { member bob {} }
  team "a/b" { member carol {} }
  team "a.b" { member dave {} }
}
`).value,
  );
  expect(shared(result)).toEqual([{ nodeId: "a.b", anchor: "krs-org-Acme.a_b", ownerId: "a/b" }]);
  const { svg } = result;
  expect(levelBody(svg, "krs-org-Acme.開発")).toContain("alice");
  expect(levelBody(svg, "krs-org-Acme.運用")).toContain("bob");
  expect(levelBody(svg, "krs-org-Acme.a_b")).toContain("carol");
  // The older link opens the level it always has (#4241).
  expect(levelBody(svg, "krs-org-Acme.a_b")).toContain('<g id="krs-org-a_b" class="krs-anchor">');
  expect(repeated(anchorsOf(svg))).toEqual([]);
});

it("leaves a shared ASCII anchor of two teams on the level it opened (#4138)", () => {
  const { svg } = buildDrillDownSvgOrg(
    Parser.parse(`
organization Acme {
  team P { team "a/b" { member carol {} } }
  team "a.b" { member dave {} }
}
`).value,
  );
  expect(levelBody(svg, "krs-org-Acme.a_b")).toContain("carol");
  // The older link opens the level it always has (#4241).
  expect(levelBody(svg, "krs-org-Acme.a_b")).toContain('<g id="krs-org-a_b" class="krs-anchor">');
});

// An anchor that two nodes would emit is written once, and a card links only to
// a level that shows its own node.
it.each([
  [
    "a top-level node and a system's node with one index path",
    `system d { domain c { usecase x {} } } domain d { usecase c { resource r } }`,
    "krs-system-c",
    "d.c.x",
    [],
  ],
  [
    "two top-level nodes of one id",
    `service x { domain D { usecase U {} } } domain x { usecase V {} }`,
    "krs-system-x",
    "__unassigned__.x.D",
    [],
  ],
  [
    "a node whose id is root",
    `system S { service root { domain D { usecase U {} } } }`,
    "krs-system-D",
    "S.root.D.U",
    [{ nodeId: "root", anchor: "krs-system-root" }],
  ],
])("writes each anchor once for %s", (_case, src, anchor, shown, reported) => {
  for (const build of [buildDrillDownSvg, buildAllViewsSvg]) {
    const result = build(Parser.parse(src).value);
    // Only a node whose id differs from the anchor's holder is reported.
    expect(shared(result)).toEqual(reported);
    const { svg } = result;
    expect(repeated(anchorsOf(svg))).toEqual([]);
    const ids = new Set(anchorsOf(svg));
    for (const [, href] of svg.matchAll(/href="#(krs-[^"]+)"/g)) expect(ids).toContain(href);
    expect(levelBody(svg, anchor)).toContain(`data-node-path="${shown}"`);
  }
});

// `#krs-system-root` and `#krs-entity-root` open the top level, in the app too.
it("leaves a node whose id is root without a level of its own", () => {
  for (const build of [buildDrillDownSvg, buildAllViewsSvg]) {
    const result = build(
      Parser.parse(`system S { service A { domain root { usecase U {} entity E {} } } }`).value,
    );
    expect(shared(result)).toEqual([
      { nodeId: "root", anchor: "krs-system-root" },
      { nodeId: "root", anchor: "krs-entity-root" },
    ]);
    const { svg } = result;
    expect(cardLinks(levelBody(svg, "krs-system-A"))).toEqual({});
    expect(anchorsOf(svg)).not.toContain("krs-entity-root");
    expect(levelBody(svg, "krs-system-root")).not.toContain('data-node-path="S.A.root.U"');
  }
});

it("writes the anchor of two teams of one id at two depths once", () => {
  const result = buildDrillDownSvgOrg(
    Parser.parse(`organization A { team P { team T { member x {} } } team T { member y {} } }`)
      .value,
  );
  expect(shared(result)).toEqual([]);
  const { svg } = result;
  expect(repeated(anchorsOf(svg))).toEqual([]);
  const t = levelBody(svg, "krs-org-A.T");
  expect(t).toContain(">x<");
  expect(t).not.toContain(">y<");
});

describe("every shipped example", () => {
  it("emits each anchor once", async () => {
    const problems: string[] = [];
    let japanese = 0;
    for (const entry of await loadExampleCorpus()) {
      const anchors = anchorsOf(renderEveryView(entry, "none"));
      problems.push(...repeated(anchors).map((anchor) => `${entry.name}: ${anchor} twice`));
      japanese += anchors.filter((anchor) => /\P{ASCII}/u.test(anchor)).length;
    }
    expect(problems).toEqual([]);
    // `ja/multi-file-system` has quoted Japanese ids, so the walk is not empty.
    expect(japanese).toBeGreaterThan(0);
  }, 120_000);

  it("ja/multi-file-system: the domains that shared #krs-system-__ have their own levels", async () => {
    const entry = (await loadExampleCorpus()).find(
      (e) => e.name === "ja/multi-file-system/index.krs",
    )!;
    const anchors = anchorsOf(renderEveryView(entry, "none"));
    expect(anchors).not.toContain("krs-system-__");
    expect(anchors).toEqual(
      expect.arrayContaining([anchorId("system", "編集"), anchorId("system", "公開")]),
    );
  }, 120_000);
});
