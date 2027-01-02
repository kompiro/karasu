import { describe, expect, it } from "vitest";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { compileSystemDiff } from "./compile-diff.js";

/**
 * A dotted `resource` has no label of its own: its card draws the label of what it
 * names, which each model answers for itself. A compare draws the cards of two
 * models on one canvas, so each card has to keep the answer of its own side (#4551).
 */

interface Side {
  /** Declared in the system: the table, or the client and its storage. */
  declares?: string;
  /** The body of the usecase `U`. */
  uses?: string;
}

const model = ({ declares = "", uses = "" }: Side): string => `system S {
  ${declares}
  service App { domain D { usecase U { ${uses} } } }
}`;

/** The one resource card of the compare on the page of `D`. */
async function resourceCard(before: Side, after: Side) {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/p/before.krs", model(before));
  await fs.writeFile("/p/after.krs", model(after));
  const { svg, nodeDiff } = await compileSystemDiff({
    beforeEntryPath: "/p/before.krs",
    afterEntryPath: "/p/after.krs",
    fs,
    viewPath: ["S", "App", "D"],
  });
  const [id, meta] = [...nodeDiff].find(([key]) => key !== "U")!;
  const texts = [...svg.matchAll(/<text[^>]*>([^<]*)</g)].map(([, text]) => text);
  // All but the card's own text: the breadcrumb, the usecase, and the `R` or `W` on its edge.
  const common = new Set(["S", "App", "D", "U", "R", "W"]);
  return { id, meta, drawn: texts.filter((text) => !common.has(text)) };
}

const table = (label: string) => `database Db { table T { label "${label}" } }`;
const readsTable = "resource Db.T { operations read }";
const storage = (kind: string, name: string) =>
  `client WebApp [web] { resource ${kind} Theme "${name}" }`;
const setsTheme = "resource WebApp.Theme { operations update }";

describe("the label of a resource card in a compare (#4551)", () => {
  it("keeps the label a removed card had, when its table went with it", async () => {
    const card = await resourceCard({ declares: table("Orders"), uses: readsTable }, {});
    expect(card).toEqual({ id: "Db.T", meta: { state: "removed" }, drawn: ["Orders"] });
  });

  it("keeps the label a removed card had, when its table has another one now", async () => {
    const card = await resourceCard(
      { declares: table("Old"), uses: readsTable },
      { declares: table("New") },
    );
    expect(card).toEqual({ id: "Db.T", meta: { state: "removed" }, drawn: ["Old"] });
  });

  it("keeps the name and the kind of a client storage a removed card named", async () => {
    const card = await resourceCard(
      { declares: storage("localStorage", "karasu-theme"), uses: setsTheme },
      { declares: storage("sessionStorage", "other-key") },
    );
    expect(card).toEqual({
      id: "WebApp.Theme",
      meta: { state: "removed" },
      drawn: ["karasu-theme (localStorage)"],
    });
  });

  it("draws a removed card by its id when it named nothing, though after declares it", async () => {
    const card = await resourceCard({ uses: readsTable }, { declares: table("New") });
    expect(card).toEqual({ id: "Db.T", meta: { state: "removed" }, drawn: ["Db.T"] });
  });

  it("labels an added card from the after side", async () => {
    const card = await resourceCard(
      { declares: table("Old") },
      { declares: table("New"), uses: readsTable },
    );
    expect(card).toEqual({ id: "Db.T", meta: { state: "added" }, drawn: ["New"] });
  });

  it("marks a card of both sides changed when the label it draws changed", async () => {
    const card = await resourceCard(
      { declares: storage("localStorage", "karasu-theme"), uses: setsTheme },
      { declares: storage("sessionStorage", "other-key"), uses: setsTheme },
    );
    expect(card).toEqual({
      id: "WebApp.Theme",
      meta: {
        state: "changed",
        changes: {
          label: { before: "karasu-theme (localStorage)", after: "other-key (sessionStorage)" },
        },
      },
      drawn: ["other-key (sessionStorage)"],
    });
  });

  it("marks a card of both sides changed when what it names is gone, and draws its id", async () => {
    const card = await resourceCard(
      { declares: table("Orders"), uses: readsTable },
      { uses: readsTable },
    );
    expect(card).toEqual({
      id: "Db.T",
      meta: { state: "changed", changes: { label: { before: "Orders", after: "Db.T" } } },
      drawn: ["Db.T"],
    });
  });

  it("leaves a card unchanged when a label that reads like its id comes or goes", async () => {
    const named = { declares: table("Db.T"), uses: readsTable };
    const unnamed = { uses: readsTable };
    const card = { id: "Db.T", meta: { state: "unchanged" }, drawn: ["Db.T"] };
    expect(await resourceCard(unnamed, named)).toEqual(card);
    expect(await resourceCard(named, unnamed)).toEqual(card);
  });

  it("leaves a card of both sides unchanged when its label is the same", async () => {
    const side = { declares: table("Orders"), uses: readsTable };
    const card = await resourceCard(side, side);
    expect(card).toEqual({ id: "Db.T", meta: { state: "unchanged" }, drawn: ["Orders"] });
  });
});
