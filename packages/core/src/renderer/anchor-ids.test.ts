import { beforeEach, describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import { anchorIdIndex, buildOrgAnchorIndex, modelAnchorIds } from "./anchor-ids.js";
import { loadExampleCorpus, renderEveryView } from "./fixtures/example-corpus.js";
import { resetRegistryToBuiltins } from "./shapes.js";
import { anchorId, orgAnchorId, sanitizeId } from "./svg-renderer.js";

// #4138: a hash carries an id's anchor form (`受注_発注` for `受注・発注`), so the
// app finds the id among every id of the model, and opens nothing when two
// ids share the anchor. AT-4138 (AT-H).

beforeEach(() => {
  resetRegistryToBuiltins();
});

describe("modelAnchorIds", () => {
  it("lists every node of the tree, usecases and entities too, apart from the org view's ids", () => {
    const ast = Parser.parse(`
system S {
  service A { domain D { usecase U { resource R {} } entity E {} } }
}
service B {}
client C {}
database DB { table T {} }
organization O { team T1 { member M {} team T2 {} } }
`).value;
    const { system, org } = modelAnchorIds(ast);
    expect(system.sort()).toEqual(["S", "A", "D", "U", "R", "E", "B", "C", "DB", "T"].sort());
    expect(org.sort()).toEqual(["O", "T1", "M", "T2"].sort());
  });

  // `#krs-system-a_b` and `#krs-org-a_b` are different anchors, so a team
  // must not make a service's link look shared, nor the other way round.
  it("keeps a team out of the system view's ids", () => {
    const ast = Parser.parse(`system S { service a_b {} } organization O { team "a/b" {} }`).value;
    const { system, org } = modelAnchorIds(ast);
    expect(anchorIdIndex(system).get("a_b")).toBe("a_b");
    expect(anchorIdIndex(org).get("a_b")).toBe("a/b");
  });

  it("lists an id declared twice once", () => {
    const ast = Parser.parse(`system S { service X {} } system S2 { service X {} }`).value;
    expect(modelAnchorIds(ast).system.filter((id) => id === "X")).toEqual(["X"]);
  });
});

/** The id `anchor` names among `ids`, as the app finds it. */
const idForAnchor = (anchor: string, ids: string[]) => anchorIdIndex(ids).get(sanitizeId(anchor));

describe("anchorIdIndex", () => {
  it.each<[string, string[], string | null | undefined]>([
    // An ASCII id is its own anchor form, as it always was.
    ["orders", ["orders", "billing"], "orders"],
    ["受注_発注", ["受注・発注", "受注"], "受注・発注"],
    // An old link, or a hand-written one, in the raw form finds the id too.
    ["受注・発注", ["受注・発注"], "受注・発注"],
    ["order_svc", ["order/svc"], "order/svc"],
    // Two ids share the anchor: the link cannot say which one it was made for.
    ["order_svc", ["order_svc", "order/svc"], null],
    ["受注_発注", ["受注・発注", "受注/発注"], null],
    // The same id twice is one id.
    ["編集", ["編集", "編集"], "編集"],
    ["__", ["編集", "公開"], undefined],
    ["missing", [], undefined],
  ])("%s among %j is %s", (anchor, ids, expected) => {
    expect(idForAnchor(anchor, ids)).toBe(expected);
  });

  it("finds the id of every element anchor the example bundles draw", async () => {
    const problems: string[] = [];
    let symbols = 0;
    for (const entry of await loadExampleCorpus()) {
      const ids = modelAnchorIds(entry.krsFile);
      const index = anchorIdIndex(ids.system);
      const orgIndex = buildOrgAnchorIndex(entry.krsFile.organizations, ids.org);
      const svg = renderEveryView(entry, "none");
      for (const [, view, nodeId] of svg.matchAll(/\sid="krs-(system|entity|org)-([^"]*)"/g)) {
        if (nodeId === "root") continue;
        if (view === "org") {
          // Either form opens the team whose anchor it is (#4241).
          const path = orgIndex.get(nodeId);
          const team = path?.[path.length - 1] ?? "";
          const forms = path?.length ? [orgAnchorId(path[0], team), anchorId("org", team)] : [];
          if (!forms.includes(`krs-org-${nodeId}`)) problems.push(`${entry.name}: ${nodeId}`);
          continue;
        }
        const id = index.get(nodeId);
        if (id === undefined || id === null || anchorId(view, id) !== `krs-${view}-${nodeId}`) {
          problems.push(`${entry.name}: krs-${view}-${nodeId} -> ${id}`);
        } else if (id !== nodeId) symbols++;
      }
    }
    expect(problems).toEqual([]);
    // The corpus has ids with replaced symbols, so the lookup is exercised.
    expect(symbols).toBeGreaterThan(0);
  }, 120_000);
});

// #4241: an org anchor names the organization and the team. AT-4241.
describe("buildOrgAnchorIndex", () => {
  const indexOf = (src: string) => {
    const file = Parser.parse(src).value;
    return buildOrgAnchorIndex(file.organizations, modelAnchorIds(file).org);
  };

  it("finds every team by its organization, whatever its depth", () => {
    const index = indexOf(`
organization A { team T { member x {} } team tree {} team root {} }
organization B { team P { team T { member y {} } } }`);
    expect(index.get("A.T")).toEqual(["A", "T"]);
    expect(index.get("B.T")).toEqual(["B", "P", "T"]);
    expect(index.get("B.P")).toEqual(["B", "P"]);
    expect(index.get("A.tree")).toEqual(["A", "tree"]);
    expect(index.get("A.root")).toEqual(["A", "root"]);
    // The older form opens the team it always has.
    expect(index.get("T")).toEqual(["A", "T"]);
    expect(index.get("P")).toEqual(["B", "P"]);
    expect(index.get("B.missing")).toBeUndefined();
  });

  it("tells apart ids that share the older form, in two organizations", () => {
    const index = indexOf(`organization A { team "a/b" {} } organization B { team a_b {} }`);
    expect(index.get("A.a_b")).toEqual(["A", "a/b"]);
    expect(index.get("B.a_b")).toEqual(["B", "a_b"]);
    expect(index.get("a_b")).toEqual([]);
  });

  it.each([
    ["two teams of one organization", `organization A { team "a/b" {} team a_b {} }`, "A.a_b"],
    [
      "two organizations",
      `organization "x/y" { team T {} } organization x_y { team T {} }`,
      "x_y.T",
    ],
    [
      "three teams, two of one id",
      `organization "x/y" { team T {} } organization x_y { team T {} } organization "x/y" { team T { member m {} } }`,
      "x_y.T",
    ],
  ])("opens the top level for an anchor %s share", (_case, src, segment) => {
    expect(indexOf(src).get(segment)).toEqual([]);
  });

  it("keeps the first team with something in it when an organization repeats an id", () => {
    const index = indexOf(`organization A { team T {} team P { team T { member x {} } } }`);
    expect(index.get("A.T")).toEqual(["A", "P", "T"]);
  });

  it("reads A.T as the team T of A, not as a team whose id is spelled that way", () => {
    const src = `organization B { team "A.T" { member x {} } }`;
    expect(indexOf(src).get("A.T")).toEqual(["B", "A.T"]);
    expect(indexOf(`${src} organization A { team T {} }`).get("A.T")).toEqual(["A", "T"]);
  });
});
