import { describe, expect, it } from "vitest";
import { compileProject } from "../compile/compile.js";
import { compileSystemDiff } from "../compile/compile-diff.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import type { KrsNode } from "../types/ast.js";
import { isUnassignedSystem, withUnassignedSystem } from "../view/unassigned-system.js";
import { exampleFiles, loadExampleCorpus } from "./fixtures/example-corpus.js";

// #3197: in compare mode a removed card was styled by its bare id. Styles were
// resolved against the after model only, so a removed card had no path entry,
// and on the multi-system root a same-named card in another frame answered the
// bare id: the removed `Admin.Mail` was drawn with `Shop.Mail`'s look instead
// of the red it had. Per-node values are keyed by path (ADR-2934).

const SHEET = `service[external] { background-color: #ff0000; }\n`;

const BEFORE = `@import "theme.krs.style"
system Shop {
  service Mail {}
}
system Admin {
  service Mail [external] {}
}
`;

const AFTER = `@import "theme.krs.style"
system Shop {
  service Mail {}
}
system Admin {
  service Console {}
}
`;

interface Page {
  after: string;
  sheet: string;
  viewPath: string[];
  groupBy?: "team" | "boundary";
  selectedFacets?: string[];
}

/** The page of `after` by itself. */
async function pageSvg({ after, sheet, ...view }: Page): Promise<string> {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/theme.krs.style", sheet);
  await fs.writeFile("/after.krs", after);
  return (await compileProject("/after.krs", fs, view)).svg;
}

/** The same page, compared with `before`. */
async function compareSvg(page: Page & { before: string }): Promise<string> {
  const { before, after, sheet, ...view } = page;
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/theme.krs.style", sheet);
  await fs.writeFile("/before.krs", before);
  await fs.writeFile("/after.krs", after);
  const result = await compileSystemDiff({
    beforeEntryPath: "/before.krs",
    afterEntryPath: "/after.krs",
    fs,
    ...view,
  });
  return result.svg;
}

const diffSvg = (before: string, after: string, sheet = SHEET): Promise<string> =>
  compareSvg({ before, after, sheet, viewPath: [] });

/** The markup of the card drawn for `path`, up to the next card. A user beside a service has a source path. */
function card(svg: string, path: string): string {
  const cards = [...svg.matchAll(/data-(?:source-)?node-path="([^"]*)"/g)];
  const at = cards.findIndex(([, drawn]) => drawn === path);
  if (at === -1) throw new Error(`no card for ${path}`);
  return svg.slice(cards[at].index, cards[at + 1]?.index);
}

describe("a removed card keeps its own style in compare mode (#3197)", () => {
  it("draws the removed card with the style it had, not a same-named card's", async () => {
    const svg = await diffSvg(BEFORE, AFTER);
    expect(card(svg, "Admin.Mail")).toMatch(/data-diff-state="removed"/);
    expect(card(svg, "Admin.Mail")).toContain("#ff0000");
    expect(card(svg, "Shop.Mail")).not.toContain("#ff0000");
  });

  it("does not paint a removed card with a same-named card's style either way round", async () => {
    // The styled card survives and the plain one is removed: the removed card
    // must not take the survivor's red.
    const after = `@import "theme.krs.style"
system Shop {
  service Billing {}
}
system Admin {
  service Mail [external] {}
}
`;
    const svg = await diffSvg(BEFORE, after);
    expect(card(svg, "Shop.Mail")).toMatch(/data-diff-state="removed"/);
    expect(card(svg, "Shop.Mail")).not.toContain("#ff0000");
    expect(card(svg, "Admin.Mail")).toContain("#ff0000");
  });

  it("places the removed card by its own column hint, not a same-named card's", async () => {
    // `column: left` pins the external `Admin.Mail` to the left side column,
    // although its consumer `Gamma` sits on the right. The plain `Shop.Mail`
    // has no hint. Once `Admin.Mail` is removed, the bare id `Mail` answers
    // with `Shop.Mail`'s empty hint, and without its own path entry the
    // removed card would move back to the consumer's side.
    const sheet = `service[external] { column: left; }\n`;
    const system = (name: string, mail: string | null) => `system ${name} {
  service Alpha {}
  service Beta {}
  service Gamma {}${mail === null ? "" : `\n  service Mail ${mail} {}\n  Gamma -> Mail`}
  database Db {}
  Alpha -> Db
}
`;
    const before = `@import "theme.krs.style"\n${system("Shop", "")}${system("Admin", "[external]")}`;
    const after = `@import "theme.krs.style"\n${system("Shop", "")}${system("Admin", null)}`;

    const unchanged = await diffSvg(before, before, sheet);
    const removed = await diffSvg(before, after, sheet);
    expect(card(removed, "Admin.Mail")).toMatch(/data-diff-state="removed"/);
    expect(cardX(unchanged, "Admin.Mail")).toBeLessThan(cardX(unchanged, "Admin.Alpha"));
    expect(cardX(removed, "Admin.Mail")).toBeLessThan(cardX(removed, "Admin.Alpha"));
  });
});

/** The x of the card's first rect, which is where the card is placed. */
function cardX(svg: string, path: string): number {
  const match = /<rect x="([\d.]+)"/.exec(card(svg, path));
  if (match === null) throw new Error(`no rect for ${path}`);
  return Number(match[1]);
}

// #4552: the card of a `resource` stands beside the usecase that holds the reference,
// so no node has its path. Before's page finds its look by id and annotations, and a
// removed one has to be looked up the same way.
describe("a removed resource card looks as it does on before's page (#4552)", () => {
  const RULES = `resource { background-color: #111111; }
resource[table] { background-color: #222222; }
resource@deprecated { background-color: #333333; column: right; }
entity { background-color: #444444; }
`;
  const DB = `database Db { table T { label "Orders" } table Q {} }`;
  const reads = (ref: string) => `resource ${ref} { operations read }`;
  interface Model {
    /** What the usecase `U` of the domain `D` holds. */
    uses?: string;
    /** Beside that usecase, in `D`. */
    inD?: string;
    /** The domains before and after `D`. */
    above?: string;
    below?: string;
  }
  const model = ({ uses = "", inD = "", above = "", below = "" }: Model) =>
    `@import "theme.krs.style"
system S {
  ${DB}
  service App {
    ${above}
    domain D { usecase U { ${uses} } usecase Other { ${reads("Db.Q")} } ${inD} }
    ${below}
  }
}
`;
  const pageOfD = ["S", "App", "D"];

  /** The card `id` of the page of `D`: on before's own page, and removed in the compare. */
  async function bothCards(before: Model, after: Model, id: string) {
    const page = { sheet: RULES, viewPath: pageOfD };
    const own = await pageSvg({ ...page, after: model(before) });
    const compare = await compareSvg({ ...page, before: model(before), after: model(after) });
    const path = `S.App.D.${id.includes(".") ? `&quot;${id}&quot;` : id}`;
    const removed = card(compare, path);
    expect(removed).toMatch(/data-diff-state="removed"/);
    return { own: card(own, path), removed, compare };
  }

  it("has the style of its kind when no other reference is left", async () => {
    const { own, removed } = await bothCards({ uses: reads("Db.T") }, {}, "Db.T");
    expect(own).toContain("#222222");
    expect(look(removed)).toBe(look(own));
  });

  it("has its own style and badge when another domain's reference is left", async () => {
    const below = `domain E { usecase V { ${reads("Db.T @deprecated")} } }`;
    const plain = await bothCards({ uses: reads("Db.T"), below }, { below }, "Db.T");
    expect(plain.own).toContain("#222222");
    expect(look(plain.removed)).toBe(look(plain.own));
    // Declared first, the plain reference is the one the bare id answers with.
    const above = `domain A { usecase V { ${reads("Db.T")} } }`;
    const old = await bothCards({ uses: reads("Db.T @deprecated"), above }, { above }, "Db.T");
    expect(old.own).toContain("#333333");
    expect(old.own).toContain("Deprecated");
    expect(look(old.removed)).toBe(look(old.own));
  });

  it("is placed by its own column hint, not by another reference's", async () => {
    // `column: right` holds for a deprecated reference only.
    const isRight = async (own: string, other: string): Promise<boolean> => {
      const below = `domain E { usecase V { ${reads(other)} } }`;
      const { compare } = await bothCards({ uses: reads(own), below }, { below }, "Db.T");
      const x = (id: string) => cardX(compare, `S.App.D.&quot;${id}&quot;`);
      return x("Db.T") > x("Db.Q");
    };
    expect(await isRight("Db.T @deprecated", "Db.T")).toBe(true);
    expect(await isRight("Db.T", "Db.T @deprecated")).toBe(false);
  });

  it("has the style of a resource, not of the entity it names", async () => {
    const before = { uses: reads("Order"), below: "domain E { entity Order {} }" };
    const { own, removed } = await bothCards(before, { below: before.below }, "Order");
    expect(own).toContain("#111111");
    expect(look(removed)).toBe(look(own));
    // Also when the entity has moved to this domain, where its path is the card's.
    const moved = await bothCards(before, { inD: "entity Order {}" }, "Order");
    expect(look(moved.removed)).toBe(look(moved.own));
  });

  it("has the style of the annotations it inherits from its usecase", async () => {
    // Declared first, the plain reference is the one the bare id answers with.
    const above = `domain A { usecase V { ${reads("Db.T")} } }`;
    const inD = `usecase Old @deprecated { ${reads("Db.T")} }`;
    const { own, removed } = await bothCards({ inD, above }, { above }, "Db.T");
    expect(own).toContain("#333333");
    expect(look(removed)).toBe(look(own));
  });

  it("leaves a card that is still there with after's look", async () => {
    const page = { sheet: RULES, viewPath: pageOfD };
    /** The card `path` on the page of `after`, by itself and in the compare. */
    const kept = async (before: Model, after: Model, path: string) => {
      const compare = await compareSvg({ ...page, before: model(before), after: model(after) });
      expect(card(compare, path)).toMatch(/^[^>]* data-diff-state="unchanged"/);
      const own = await pageSvg({ ...page, after: model(after) });
      return { own: card(own, path), compare: card(compare, path) };
    };
    const table = await kept(
      { uses: reads("Db.T @deprecated") },
      { uses: reads("Db.T") },
      "S.App.D.&quot;Db.T&quot;",
    );
    expect(table.own).toContain("#222222");
    expect(table.compare).toContain("#222222");
    expect(table.compare).not.toContain("#333333");
    // The entity it names was in this domain, where its path is the card's.
    const entity = await kept(
      { uses: reads("Order"), inD: "entity Order {}" },
      { uses: reads("Order"), below: "domain E { entity Order {} }" },
      "S.App.D.Order",
    );
    expect(entity.own).toContain("#111111");
    expect(look(entity.compare)).toBe(look(entity.own));
  });
});

describe("what only before has looks as it does on before's page (#4552)", () => {
  const RULES = `usecase { background-color: #111111; }
usecase@deprecated { background-color: #222222; }
entity { background-color: #333333; }
domain { border-color: #444444; }
user { background-color: #555555; }
user[external] { background-color: #666666; }
`;
  const app = (domains: string) =>
    `@import "theme.krs.style"\nsystem S { service App { domain K {} ${domains} } }\n`;
  const pageOfD = ["S", "App", "D"];

  it("is a usecase, where an entity has taken its id", async () => {
    const before = app("domain D { usecase Order {} usecase Other {} }");
    const after = app("domain D { entity Order {} usecase Other {} }");
    const own = await pageSvg({ after: before, sheet: RULES, viewPath: pageOfD });
    const compare = await compareSvg({ before, after, sheet: RULES, viewPath: pageOfD });
    expect(card(own, "S.App.D.Order")).toContain("#111111");
    expect(look(card(compare, "S.App.D.Order"))).toBe(look(card(own, "S.App.D.Order")));
  });

  it.each([
    ["has no facet", "usecase Order {}", "entity Order { facets pii }"],
    ["has a facet", "usecase Order { facets pii }", "entity Order {}"],
  ])("is a usecase that %s, where an entity has taken its id", async (_, was, is) => {
    const page = { sheet: RULES, viewPath: pageOfD, selectedFacets: ["pii"] };
    const pii = 'facet pii { label "PII" }\n';
    const before = app(`domain D { ${was} }`) + pii;
    const own = await pageSvg({ ...page, after: before });
    const compare = await compareSvg({ ...page, before, after: app(`domain D { ${is} }`) + pii });
    expect(isInFacet(own, "S.App.D.Order")).toBe(was.includes("facets"));
    expect(isInFacet(compare, "S.App.D.Order")).toBe(was.includes("facets"));
  });

  it.each([
    ["boundary", "boundary", (id: string) => `boundary ${id} { contains S.App.D.Order }`, ""],
    ["boundary of the domain", "boundary", () => "", "contains Order"],
    ["team", "team", (id: string) => `organization O { team ${id} { owns S.App.D.Order } }`, ""],
  ] as const)(
    "is in its own %s, not in that of an entity of its id",
    async (_, groupBy, top, own) => {
      const model = (kind: string, group: string) =>
        app(`domain D { ${kind} Order {} usecase X {} ${own && `boundary ${group} { ${own} }`} }`) +
        top(group);
      const page = { sheet: RULES, viewPath: pageOfD, groupBy };
      const before = model("usecase", "Former");
      const groups = (svg: string) => frames(svg).filter(([id]) => id.startsWith("__group_"));
      const [former] = groups(await pageSvg({ ...page, after: before }));
      expect(former[0]).toContain("Former");
      const compare = await compareSvg({ ...page, before, after: model("entity", "Current") });
      expect(groups(compare).map(([id]) => id)).toEqual([former[0]]);
    },
  );

  it("is no boundary a usecase has left that is still there (ADR-1886)", async () => {
    const model = (members: string) =>
      app(`domain D { usecase X {} usecase Y {} boundary Group { contains ${members} } }`);
    const page = { sheet: RULES, viewPath: pageOfD, groupBy: "boundary" as const };
    const own = await pageSvg({ ...page, after: model("Y") });
    const compare = await compareSvg({
      ...page,
      before: model("X\ncontains Y"),
      after: model("Y"),
    });
    expect(frames(own)).toHaveLength(4);
    expect(frames(compare)).toEqual(frames(own));
  });

  it("is a user who no longer uses the service, and has changed since", async () => {
    const model = (user: string, edge: string) =>
      `@import "theme.krs.style"\nsystem S { ${user} service App { domain D {} } ${edge} }\n`;
    const before = model("user Buyer {}", "Buyer -> App");
    const after = model("user Buyer [external] {}", "");
    const own = await pageSvg({ after: before, sheet: RULES, viewPath: ["S", "App"] });
    const compare = await compareSvg({ before, after, sheet: RULES, viewPath: ["S", "App"] });
    expect(card(own, "S.Buyer")).toContain("#555555");
    expect(card(compare, "S.Buyer")).toMatch(/data-diff-state="removed"/);
    expect(look(card(compare, "S.Buyer"))).toBe(look(card(own, "S.Buyer")));
  });

  it("is a whole page, with its frames, when after no longer has the domain", async () => {
    // `A` is declared first, so its deprecated `U` is the one the bare id answers with.
    const before = app("domain A { usecase U @deprecated {} } domain D { usecase U {} }");
    const own = await pageSvg({ after: before, sheet: RULES, viewPath: pageOfD });
    const compare = await compareSvg({
      before,
      after: app(""),
      sheet: RULES,
      viewPath: pageOfD,
    });
    expect(card(own, "S.App.D.U")).toContain("#111111");
    expect(look(card(compare, "S.App.D.U"))).toBe(look(card(own, "S.App.D.U")));
    expect(frames(own).map(([id]) => id)).toEqual(["S", "App", "D"]);
    expect(frames(own).at(-1)?.[1]).toContain("#444444");
    expect(frames(compare)).toEqual(frames(own));
  });

  it("leaves the frames after still has around that page with after's look", async () => {
    const model = (version: string, domain: string) =>
      `@import "theme.krs.style"
system S { label "${version} S" service App { label "${version} App" ${domain} } }\n`;
    const before = model("Old", 'domain D { label "Old D" usecase U {} }');
    const compare = await compareSvg({
      before,
      after: model("New", ""),
      sheet: RULES,
      viewPath: pageOfD,
    });
    const titles = frames(compare).map(([, markup]) => />([^<]+)<\/text>/.exec(markup)?.[1]);
    expect(titles).toEqual(["New S", "New App", "Old D"]);
  });

  it("is the page of a top-level domain, with the frame around the top level", async () => {
    const sheet = "system { color: #777777; border-color: #888888; }\n";
    const before = `@import "theme.krs.style"\ndomain Top { usecase U {} }\n`;
    const own = await pageSvg({ after: before, sheet, viewPath: ["Top"] });
    const after = `@import "theme.krs.style"\nsystem S { service Z {} }\n`;
    const compare = await compareSvg({ before, after, sheet, viewPath: ["Top"] });
    expect(frames(own)[0][1]).toContain("#888888");
    expect(frames(compare)).toEqual(frames(own));
  });

  it("is a removed system, with the columns it had", async () => {
    const sheet = "#T { grid-columns: 1; }\n";
    const S = `@import "theme.krs.style"\nsystem S { service A {} }\n`;
    const before = `${S}system T { service B {} service C {} service D {} }\n`;
    const own = await pageSvg({ after: before, sheet, viewPath: [] });
    const compare = await compareSvg({ before, after: S, sheet, viewPath: [] });
    expect(new Set(["B", "C", "D"].map((id) => cardX(own, `T.${id}`))).size).toBe(1);
    expect(frames(compare)).toEqual(frames(own));
  });
});

// Every per-card value a page reads, on every page of every example: #3197 and #4552
// were each one way to miss one.
describe("removed cards of the examples (#4552)", { timeout: 60_000 }, () => {
  it("look as they do on before's page when after has none of them, with or without the page", async () => {
    const { fs } = await exampleFiles();
    const different: string[] = [];
    let compared = 0;
    for (const { name, krsFile } of await loadExampleCorpus()) {
      for (const chain of pagesOf(withUnassignedSystem(krsFile))) {
        const viewPath = chain.map((node) => node.id);
        const ownSvg = (await compileProject(`/${name}`, fs, { viewPath })).svg;
        const own = cardsByPath(ownSvg);
        if (own.size === 0) continue;
        const emptied = chain.map(({ kind, id }) => `${kind} ${JSON.stringify(id)} {`).join("\n");
        for (const after of new Set([emptied + "}".repeat(chain.length), ""])) {
          await fs.writeFile("/after.krs", after);
          const { svg } = await compileSystemDiff({
            beforeEntryPath: `/${name}`,
            afterEntryPath: "/after.krs",
            fs,
            viewPath,
          });
          const page = `${name} ${viewPath.join(".")} ${after === "" ? "gone" : "emptied"}`;
          for (const [path, markup] of cardsByPath(svg)) {
            if (!markup.includes('data-diff-state="removed"')) continue;
            compared++;
            if (look(markup) !== look(own.get(path) ?? "")) different.push(`${page} ${path}`);
          }
          // Those of the page itself: a ghost is after's, and so is the frame around it.
          const around = frames(svg).map(([id]) => id);
          const missing = frames(ownSvg).filter(
            ([id]) => viewPath.includes(id) && !around.includes(id),
          );
          if (missing.length > 0) different.push(`${page} frames`);
        }
      }
    }
    expect(compared).toBeGreaterThan(2000);
    expect(different).toEqual([]);
  });
});

/** The chain of nodes down to each page, which is empty for the root's. */
function pagesOf(systems: readonly KrsNode[]): KrsNode[][] {
  const below = (node: KrsNode, above: KrsNode[]): KrsNode[][] => {
    const chain = isUnassignedSystem(node) ? above : [...above, node];
    const own = chain.length > 0 ? [chain] : [];
    return [...own, ...node.children.flatMap((child) => below(child, chain))];
  };
  return [[], ...systems.flatMap((system) => below(system, []))];
}

/** The id of each frame around the cards, outermost first, and how it is drawn. */
function frames(svg: string): [id: string, markup: string][] {
  return [...svg.matchAll(/<g data-container-id="([^"]*)".*?<\/g>/gs)].map(([markup, id]) => [
    id,
    markup,
  ]);
}

/** Whether the facet overlay rings the card of `path`, which dims every other one. */
function isInFacet(svg: string, path: string): boolean {
  const tag = /^[^>]*/.exec(card(svg, path))![0];
  expect(tag.includes('opacity="0.28"')).toBe(!tag.includes("data-facet-member"));
  return tag.includes("data-facet-member");
}

/** The markup of each card by its path. */
function cardsByPath(svg: string): Map<string, string> {
  const paths = [...svg.matchAll(/data-(?:source-)?node-path="([^"]*)"/g)].map(([, path]) => path);
  return new Map(paths.map((path) => [path, card(svg, path)]));
}

/** All a card draws, to the end of its own group, without its position and diff state. */
function look(markup: string): string {
  let depth = 1;
  const end = [...markup.matchAll(/<g\b|<\/g>/g)].find(([tag]) => {
    depth += tag === "</g>" ? -1 : 1;
    return depth === 0;
  });
  return markup
    .slice(0, end?.index)
    .replace(/ data-diff-state="\w+"/, "")
    .replace(/ (x|y|x1|x2|y1|y2|cx|cy|d|points|transform)="[^"]*"/g, "");
}
