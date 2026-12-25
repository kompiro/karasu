// Pairs of models written for the rules of the comparison of two models that no other
// input reaches (#4257), found with `pnpm wasm-parity:mutants --unit diff`.
import {
  buildAllViewsSvgDiffProject,
  compileDeployDiff,
  compileOrgDiff,
  compileSystemDiff,
} from "../../../packages/core/src/compile/compile-diff.ts";
import { Parser } from "../../../packages/core/src/parser/parser.ts";
import { StyleParser } from "../../../packages/core/src/parser/style-parser.ts";

interface Pair {
  before: string;
  after: string;
  style?: [string, string];
  /** Of the system view. The root is always drawn. */
  paths?: string[][];
  teams?: string[][];
}

const three = (order: string, extra = "") =>
  [...order]
    .map(
      (name) => `system ${name} {
  user Who {}
  service Api { label "${name} api" facets f${name} domain In { usecase Use {} } domain Out {} }
  service ${name}Own { facets shared }
  Who -> Api
  Api -> ${name}Own "${name}"
  ${extra}
}`,
    )
    .join("\n");

const BOUNDARIES = `system Sys {
  service One { domain D1 { usecase U1 {} } domain D2 {} domain D3 {}
    boundary In { label "Inside" contains D1 contains D2 }
    boundary Gone { label "Gone inside" contains D3 }
  }
  service Two {} service Three { facets lost } service Four {}
  database Db { facets a }
  One -> Two
  boundary Near { label "Near" contains One contains Two }
  boundary Left { label "Left" contains Three }
}
facet a { label "A" }
boundary Far { label "Far" contains One contains Four }
boundary Old { label "Old" contains Three contains Four }
organization Org { team T { label "Tee" owns One owns Two } team U { label "You" owns Three } }
organization Org2 { team T { label "Other" owns Four } }`;
const BOUNDARIES_LATER = `system Sys {
  service One { domain D1 { usecase U2 {} }
    boundary In { contains D1 }
  }
  service Two {}
  One --> Two
  boundary Near { contains One }
}
facet a { label "A2" }
boundary Far { contains One }
boundary New { label "New" contains Two }
organization Org { team T { owns One } team V { owns Two } }`;

const ORG = `system S { service A {} service B {} service C {} }
organization Org { label "Org"
  team "a#b" { label "Hash" owns A member ann { label "Ann" } member bob {}
    team "in \\"ner\\"" { owns B member kay {} team Deep { owns C member dee {} } }
    team Side { member sue {} }
  }
  team Plain { owns B }
  team "back\\\\slash" { owns C }
}
organization Two { team Plain { owns A team Deep { member xi {} } } team Last { owns C } }`;
const ORG_LATER = `system S { service A {} service B {} service D {} }
organization Org { label "Org renamed"
  team "a#b" { label "Hash 2" owns B member ann { label "Anne" } member cat {}
    team "in \\"ner\\"" { owns B owns D member kay {} }
  }
  team "back\\\\slash" { owns A }
}
organization Three { team Plain { owns A } }`;

const PAIRS: Pair[] = [
  { before: three("ABC"), after: three("CAB") },
  { before: three("ABC"), after: three("BC", "queue Q { facets fresh }") },
  { before: three("AB"), after: three("CB") },
  // A card that is gone where another of its id stays, a frame and a ghost with facets.
  {
    before: three("AB").replaceAll("user Who {}", "user Who { facets who }"),
    after: three("AB")
      .replace(/ {2}service Api \{ label "B api".*\n/, "")
      .replace(/user Who \{\}/, ""),
    paths: [["A"], ["B"], ["A", "Api"], ["B", "Api"], ["B", "Api", "In"]],
    style: ["#Api { color: #112233; shape: hexagon; column: left; }", "#AOwn { color: #445566; }"],
  },
  {
    before: BOUNDARIES,
    after: BOUNDARIES_LATER,
    paths: [
      ["Sys", "One"],
      ["Sys", "One", "D1"],
      ["Sys", "Two"],
    ],
    style: [
      "#Three { color: red; shape: cylinder; } boundary#Old { border-color: #0F0; }",
      "#Three { color: blue; } team { border-style: dotted; }",
    ],
  },
  {
    before: ORG,
    after: ORG_LATER,
    teams: [
      ["Org"],
      ["Org", "a#b"],
      ["Org", "a#b", 'in "ner"'],
      ["Org", "a#b", 'in "ner"', "Deep"],
      ["Org", "a#b", "Side"],
      ["a#b"],
      ["Plain"],
      ["Two", "Plain"],
      ["Two", "Plain", "Deep"],
      ["Org", "back\\slash"],
      ["Three", "Plain"],
      ["Org", "Nowhere"],
      ["Org", "a#b", "Nowhere"],
      ["Deep"],
    ],
    style: ["team { color: #224466; } #Deep { opacity: 0.4; }", "member { font-size: 18px; }"],
  },
  // What only one side has, outside every system.
  { before: "", after: "service Alone {}" },
  { before: "", after: "domain Alone {}" },
  { before: "", after: "organization Org {}" },
  { before: "", after: "organization Org { team T {} }" },
  { before: "", after: 'deploy D { oci "u" {} }' },
  { before: "", after: "" },
];

/** Every pair both ways, in every view, with the settings the rules ask about. */
export async function drawDiffCases(): Promise<void> {
  for (const { before, after, style = ["", ""], paths = [], teams = [] } of PAIRS) {
    const sideOf = (krs: string, own: string) => ({
      krsFile: Parser.parse(krs).value,
      styleSheets: [StyleParser.parse(own, "case.krs.style").value],
      diagnostics: [],
    });
    const sides: Record<string, object> = {
      one: sideOf(before, style[0]),
      two: sideOf(after, style[1]),
    };
    const fs = { resolved: { resolve: (side: string) => sides[side] } } as never;
    for (const [beforeEntryPath, afterEntryPath] of [
      ["one", "two"],
      ["two", "one"],
    ] as const) {
      const common = { fs, beforeEntryPath, afterEntryPath };
      await buildAllViewsSvgDiffProject(common);
      await compileDeployDiff(common);
      for (const viewPath of [undefined, ...teams]) await compileOrgDiff({ ...common, viewPath });
      for (const viewPath of [undefined, ...paths]) {
        for (const groupBy of [undefined, "team", "boundary"] as const) {
          await compileSystemDiff({ ...common, viewPath, groupBy });
          await compileSystemDiff({
            ...common,
            ...{ viewPath, groupBy, interactive: true, nodeControls: true },
            selectedFacets: ["shared", "fA", "fB", "fC", "who", "lost", "fresh", "a"],
            expandedContainers: new Set(["Api", "One"]),
          });
        }
        await compileSystemDiff({
          ...common,
          ...{ viewPath, groupBy: "team" },
          collapsedGroups: new Set(["Org.U", "Org2.T", "V", "T"]),
        });
        await compileSystemDiff({
          ...common,
          ...{ viewPath, groupBy: "boundary" },
          collapsedGroups: new Set(["Old", "Left", "New", "Gone"]),
          collapsedCategories: new Set(["infra", "external"] as const),
        });
      }
    }
  }
}
