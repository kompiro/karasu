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

async function diffSvg(before: string, after: string, sheet = SHEET): Promise<string> {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/theme.krs.style", sheet);
  await fs.writeFile("/before.krs", before);
  await fs.writeFile("/after.krs", after);
  const result = await compileSystemDiff({
    beforeEntryPath: "/before.krs",
    afterEntryPath: "/after.krs",
    fs,
    viewPath: [],
  });
  return result.svg;
}

/** The markup of the card drawn for `path`, up to the next card. */
function card(svg: string, path: string): string {
  const start = svg.indexOf(`data-node-path="${path}"`);
  if (start === -1) throw new Error(`no card for ${path}`);
  const next = svg.indexOf("data-node-path=", start + 1);
  return svg.slice(start, next === -1 ? undefined : next);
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
  const SHEET = `resource { background-color: #111111; }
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
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/theme.krs.style", SHEET);
    await fs.writeFile("/before.krs", model(before));
    await fs.writeFile("/after.krs", model(after));
    const own = await compileProject("/before.krs", fs, { viewPath: pageOfD });
    const compare = await compileSystemDiff({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
      viewPath: pageOfD,
    });
    const path = `S.App.D.${id.includes(".") ? `&quot;${id}&quot;` : id}`;
    const removed = card(compare.svg, path);
    expect(removed).toMatch(/data-diff-state="removed"/);
    return { own: card(own.svg, path), removed, compare: compare.svg };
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
});

// Every per-card value a page reads, on every page of every example: #3197 and #4552
// were each one way to miss one.
describe("removed cards of the examples (#4552)", () => {
  it("look as they do on before's page when everything on the page is removed", async () => {
    const { fs } = await exampleFiles();
    const different: string[] = [];
    let compared = 0;
    for (const { name, krsFile } of await loadExampleCorpus()) {
      for (const chain of pagesOf(withUnassignedSystem(krsFile))) {
        const viewPath = chain.map((node) => node.id);
        const emptied = chain.map(({ kind, id }) => `${kind} ${JSON.stringify(id)} {`).join("\n");
        await fs.writeFile("/emptied.krs", emptied + "}".repeat(chain.length));
        const { svg } = await compileSystemDiff({
          beforeEntryPath: `/${name}`,
          afterEntryPath: "/emptied.krs",
          fs,
          viewPath,
        });
        const own = cardsByPath((await compileProject(`/${name}`, fs, { viewPath })).svg);
        for (const [path, markup] of cardsByPath(svg)) {
          if (!markup.includes('data-diff-state="removed"')) continue;
          compared++;
          if (look(markup) !== look(own.get(path) ?? "")) different.push(`${name} ${path}`);
        }
      }
    }
    expect(compared).toBeGreaterThan(1000);
    expect(different).toEqual([]);
  });
});

/** The chain of nodes down to each page with cards, without the "Unassigned" system's. */
function pagesOf(systems: readonly KrsNode[]): KrsNode[][] {
  const drills = new Set(["system", "service", "domain", "database"]);
  const below = (node: KrsNode, above: KrsNode[]): KrsNode[][] => {
    if (!drills.has(node.kind) || node.children.length === 0) return [];
    const chain = [...above, node];
    return [chain, ...node.children.flatMap((child) => below(child, chain))];
  };
  return systems.filter((system) => !isUnassignedSystem(system)).flatMap((s) => below(s, []));
}

/** The markup of each card by its path. */
function cardsByPath(svg: string): Map<string, string> {
  const paths = [...svg.matchAll(/data-node-path="([^"]*)"/g)].map(([, path]) => path);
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
