import { beforeEach, describe, expect, it } from "vitest";
import { compile, compileProject } from "../compile/compile.js";
import type { CompileResult } from "../compile/compile-types.js";
import { compileOrgDiff, compileSystemDiff } from "../compile/compile-diff.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { Parser } from "../parser/parser.js";
import { teamKey } from "../types/group-key.js";
import { findOrgNode } from "../view/org-view-extract.js";
import { renderOrgTreeView } from "./org-tree-renderer.js";
import { resetRegistryToBuiltins } from "./shapes.js";

// #4237: what a team is styled, badged, framed and folded by carries its
// organization (TPL-1352). org-same-id-teams.test.ts covers its path. AT-4237.

beforeEach(() => {
  resetRegistryToBuiltins();
});

const SYSTEM = `system S { service P {} service Q {} P -> Q "calls" }`;
const A = `organization A { team T { label "TA" owns P member x {} } }`;
const B = `organization B { team T @deprecated { label "TB" owns Q member y {} } }`;
const MODEL = `${SYSTEM}\n${A}\n${B}`;

const attr = (text: string) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
const frame = (org: string, id = "T") => attr(`__group_${teamKey([org, id])}__`);
const stub = (org: string, id = "T") => attr(`__group_collapsed_${teamKey([org, id])}__`);
const frames = (svg: string) =>
  [...svg.matchAll(/data-container-id="(__group_[^"]+)"/g)].map((m) => m[1]);
const nodeIds = (svg: string) => [...svg.matchAll(/data-node-id="([^"]+)"/g)].map((m) => m[1]);

/** A compile result, once it is of the view that `diagramType` asked for. */
function viewOf<K extends CompileResult["diagramType"]>(
  result: CompileResult,
  diagramType: K,
): Extract<CompileResult, { diagramType: K }> {
  if (result.diagramType !== diagramType) throw new Error(`expected the ${diagramType} view`);
  return result as Extract<CompileResult, { diagramType: K }>;
}

/** The card of `path`, up to the next one. */
function card(svg: string, path: string): string {
  const start = svg.indexOf(`data-node-path="${path}"`);
  expect(start).toBeGreaterThan(-1);
  const next = svg.indexOf("data-node-path=", start + 1);
  return svg.slice(start, next === -1 ? undefined : next);
}

describe("org cards of two same-id teams", () => {
  it.each(["shape", "icon"] as const)("badges only the annotated team (%s)", (displayMode) => {
    const { svg } = compile(MODEL, { diagramType: "org", displayMode });
    expect(card(svg, "A.T")).not.toContain("data-node-badge");
    expect(card(svg, "B.T")).toContain('data-node-badge="T"');
  });

  it("badges only the annotated team in the org tree", () => {
    const { organizations, styles } = viewOf(compile(MODEL, { diagramType: "org" }), "org");
    const svg = renderOrgTreeView(organizations, new Set(), { styles });
    expect(card(svg, "A.T")).not.toContain("data-node-badge");
    expect(card(svg, "B.T")).toContain('data-node-badge="T"');
  });

  it("expands one of them alone in the org tree, and both by a bare id", () => {
    const { organizations } = Parser.parse(MODEL).value;
    const drawn = (expanded: string[]) => {
      const svg = renderOrgTreeView(organizations, new Set(expanded));
      return ["A.T.x", "B.T.y"].filter((path) => svg.includes(`data-node-path="${path}"`));
    };
    expect(drawn([teamKey(["B", "T"])])).toEqual(["B.T.y"]);
    expect(drawn(["T"])).toEqual(["A.T.x", "B.T.y"]);
  });

  it("keeps a selector by id on every team of the id", () => {
    const styleSource = "#T { background-color: #123456; }";
    const { styles } = viewOf(compile(MODEL, { diagramType: "org", styleSource }), "org");
    for (const path of ["A.T", "B.T"])
      expect(styles.orgNodesByPath.get(path)?.backgroundColor).toBe("#123456");
  });
});

describe("the system view of two same-id teams", () => {
  const render = (collapsed: string[] = []) =>
    compile(MODEL, {
      groupBy: "team",
      interactive: true,
      collapsedGroups: new Set(collapsed),
    });

  it("draws one frame per team, each with its own label", () => {
    const { svg } = render();
    expect(frames(svg)).toEqual([frame("A"), frame("B")]);
    expect(svg).toContain(">TA</text>");
    expect(svg).toContain(">TB</text>");
  });

  it("folds one of them alone, and both by a bare id", () => {
    const one = render([teamKey(["B", "T"])]).svg;
    expect(nodeIds(one)).toContain("P");
    expect(nodeIds(one)).toContain(stub("B"));
    expect(nodeIds(one)).not.toContain("Q");

    const both = nodeIds(render(["T"]).svg);
    expect(both).toEqual(expect.arrayContaining([stub("A"), stub("B")]));
    expect(both).not.toContain("P");
  });

  it("does not read a team's key as the bare id of a team spelled like it", () => {
    const key = teamKey(["A", "T"]);
    const src = `${SYSTEM}\n${A}\norganization B { team ${JSON.stringify(key)} { owns Q member y {} } }`;
    const { svg } = compile(src, { groupBy: "team", collapsedGroups: new Set([key]) });
    expect(nodeIds(svg)).toContain("Q");
    const tree = renderOrgTreeView(Parser.parse(src).value.organizations, new Set([key]));
    expect(nodeIds(tree)).toContain("x");
    expect(nodeIds(tree)).not.toContain("y");
  });

  it("expands every team of an export, one whose id is spelled like a key too", () => {
    const id = JSON.stringify(teamKey(["A", "T"]));
    const src = `${A}\norganization B { team ${id} { member y {} } }`;
    const { organizations } = Parser.parse(src).value;
    const svg = renderOrgTreeView(organizations, new Set(), { forExport: true });
    expect(nodeIds(svg)).toEqual(expect.arrayContaining(["x", "y"]));
  });

  it("names each service's own team in its chip and its metadata", () => {
    const { nodeMetadata } = viewOf(compile(MODEL), "system");
    expect(nodeMetadata.get("P")).toMatchObject({ teamLabel: "TA", teamPath: ["A", "T"] });
    expect(nodeMetadata.get("Q")).toMatchObject({ teamLabel: "TB", teamPath: ["B", "T"] });
  });
});

describe("a node both teams own", () => {
  const owned = (a: string, b: string) =>
    Parser.parse(
      `system S { service P {} } organization A { team T ${a} { owns P } } organization B { team T ${b} { owns P } }`,
    );

  it("is reported as co-owned, and the @migration_target team wins", () => {
    const { value, diagnostics } = owned("", "@migration_target");
    expect(diagnostics.map((d) => d.code)).toContain("duplicate-owner-assignment");
    expect([...value.ownerTeamKeys.values()]).toEqual([teamKey(["B", "T"])]);
    expect([...value.ownerIndex.values()]).toEqual(["T"]);
  });

  it("goes to the first declaration otherwise", () => {
    expect([...owned("", "").value.ownerTeamKeys.values()]).toEqual([teamKey(["A", "T"])]);
  });
});

describe("a compared model with two same-id teams", () => {
  async function sides(before: string, after: string) {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", before);
    await fs.writeFile("/after.krs", after);
    return { beforeEntryPath: "/before.krs", afterEntryPath: "/after.krs", fs };
  }

  it("frames each team's nodes apart, a removed node under its former owner", async () => {
    const after = `system S { service P {} }\n${A}\n${B.replace("owns Q ", "")}`;
    const { svg } = await compileSystemDiff({ ...(await sides(MODEL, after)), groupBy: "team" });
    expect(new Set(frames(svg))).toEqual(new Set([frame("A"), frame("B")]));
  });

  it("keeps a removed node in the frame of a team whose organization was renamed", async () => {
    const before = `${SYSTEM}\norganization A { team T { owns P owns Q } }`;
    const after = `system S { service P {} }\norganization Z { team T { owns P } }`;
    const { svg } = await compileSystemDiff({ ...(await sides(before, after)), groupBy: "team" });
    expect(frames(svg)).toEqual([frame("Z")]);
    expect(nodeIds(svg)).toContain("Q");
  });

  it("pairs the teams of a renamed organization by their path below it", async () => {
    const web = (id: string, owns: string) => `team ${id} { team Web { owns ${owns} } }`;
    const before = `${SYSTEM}\norganization A { ${web("One", "P")} ${web("Two", "Q")} }`;
    const after = `system S { service Q {} }\norganization Z { ${web("Two", "Q")} team One { team Web {} } }`;
    const { svg } = await compileSystemDiff({ ...(await sides(before, after)), groupBy: "team" });
    const key = (team: string) => attr(`__group_${teamKey(["Z", team, "Web"])}__`);
    expect(new Set(frames(svg))).toEqual(new Set([key("One"), key("Two")]));
  });

  it("draws a removed team's card in its own before-side style", async () => {
    const { svg } = await compileOrgDiff(await sides(MODEL, `${SYSTEM}\n${A}`));
    expect(card(svg, "A.T")).not.toContain("data-node-badge");
    expect(card(svg, "B.T")).toContain('data-node-badge="T"');
  });
});

describe("a member removed from a team whose organization was renamed", () => {
  it("keeps its own style, not that of a card at the same path of another organization", async () => {
    const other = `@import "team.krs.style"\norganization A { team T { team X {} } }`;
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/team.krs.style", "team { background-color: #abcdef; }");
    await fs.writeFile("/before.krs", `${other}\norganization B { team T { member X {} } }`);
    await fs.writeFile("/after.krs", `${other}\norganization Z { team T {} }`);
    const { svg } = await compileOrgDiff({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
      viewPath: ["Z", "T"],
    });
    expect(card(svg, "Z.T.X")).toContain('data-diff-state="removed"');
    expect(card(svg, "Z.T.X")).not.toContain("#abcdef");
  });
});

describe("where each team is defined", () => {
  it("files two same-id teams under the files that declare them", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/a.krs", A.replace(" owns P", ""));
    await fs.writeFile("/b.krs", B.replace(" owns Q", ""));
    await fs.writeFile("/index.krs", `import "./a.krs"\nimport "./b.krs"\n${SYSTEM}`);
    const result = await compileProject("/index.krs", fs, { diagramType: "org" });
    const { orgFileIndexByPath } = viewOf(result, "org");
    expect(Object.fromEntries(orgFileIndexByPath)).toEqual({
      "A.T": "/a.krs",
      "A.T.x": "/a.krs",
      "B.T": "/b.krs",
      "B.T.y": "/b.krs",
    });
  });

  it("finds a team or a member at its path only", () => {
    const { organizations } = Parser.parse(MODEL).value;
    expect(findOrgNode(organizations, ["B", "T"])?.label).toBe("TB");
    expect(findOrgNode(organizations, ["B", "T", "y"])?.kind).toBe("member");
    expect(findOrgNode(organizations, ["B", "T", "x"])).toBeUndefined();
    expect(findOrgNode(organizations, ["T"])).toBeUndefined();
  });
});
