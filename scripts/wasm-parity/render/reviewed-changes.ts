// What a caller of `render()` may give and no .krs leads to, for the reviewed cases
// that need it (#4257): each changes the arguments of the call the case makes.
type Style = Record<string, unknown>;
interface Rule {
  selector: { nodeType?: string; tags: string[]; id?: string };
}
interface Options {
  [name: string]: unknown;
  styleSheets: { rules: Rule[] }[];
}
interface Styles {
  nodes: Map<string, Style>;
  nodesByPath: Map<string, Style>;
  edges: Map<string, Style>;
  defaultNodeStyle: Style;
  defaultEdgeStyle: Style;
}
interface Slice {
  childNodes: Style[];
  systems: { children: Style[] }[];
}
type Args = [
  Slice,
  Styles,
  Set<string>,
  unknown,
  unknown,
  Map<string, string>,
  Options,
];
type Change = (args: Args) => void;

const option =
  (name: string, value: unknown): Change =>
  (args) => {
    args[6][name] = value;
  };

/** The colour of every badge. */
const badgeColor =
  (color: string): Change =>
  ([, styles]) => {
    for (const map of [styles.nodes, styles.nodesByPath]) {
      for (const style of map.values())
        if (style.badgeLabel) style.badgeColor = color;
    }
  };

const annotationsOfA = (added: string[], removed: string[]): Change =>
  option(
    "nodeDiffMeta",
    new Map([
      ["A", { state: "changed", changes: { annotations: { added, removed } } }],
    ]),
  );

/** By the name of the case. */
export const CHANGES: Record<string, Change> = {
  "facetLegendTitle ignored": option("facetLegendTitle", "観点"),
  "empty facetLegendTitle replaced": option("facetLegendTitle", ""),
  "no viewScope with facets": (args) => {
    delete args[6].viewScope;
  },
  "id with type matches": ([, , , , , , { styleSheets }]) => {
    const { rules } = styleSheets.at(-1)!;
    const ofServices = rules.find(
      ({ selector }) =>
        selector.nodeType === "service" && selector.tags.length === 0,
    )!;
    rules.push({
      ...ofServices,
      selector: { ...ofServices.selector, id: "A" },
    });
  },
  "empty badge colour": badgeColor(""),
  "untrimmed colour": badgeColor(" #123456 "),
  "chip room beside buttons ignored": (args) => {
    args[2] = new Set(["A"]);
  },
  "badge changed state": annotationsOfA([], ["new"]),
  "badge added state": annotationsOfA(["deprecated"], []),
  "ghost chip": annotationsOfA([], ["deprecated"]),
  "added annotations joined": annotationsOfA(["new", "deprecated"], []),
  "removed annotations joined": annotationsOfA([], ["new", "draft"]),
  nodeDiffMeta: annotationsOfA([], []),
  containerDiffState: option("containerDiffState", new Map([["S", "added"]])),
  "empty label": option("emptyLabels", { systemNoNodes: "なし" }),
  "changed ghosts dimmed": option(
    "nodeDiffState",
    new Map(["E", "B", "U"].map((id) => [id, "added"])),
  ),
  "empty link target": (args) => {
    args[5] = new Map([
      ["S.A", ""],
      ["A", ""],
    ]);
  },
  "expanded width": ([, styles]) => {
    styles.defaultNodeStyle = { ...styles.defaultNodeStyle, borderWidth: 5 };
  },
  "edge style without kind": ([, styles]) => {
    styles.edges = new Map([
      ["A->B", { ...styles.defaultEdgeStyle, color: "#112233" }],
    ]);
  },
  "name put in twice": option("emptyLabels", {
    controlExpand: "{name} {name}",
  }),
  "style with annotations": ([slice, styles]) => {
    const style = [...styles.nodes.values()][0]!;
    styles.nodesByPath = new Map();
    styles.nodes = new Map([
      ["A", style],
      ["A@new", { ...style, color: "#112233" }],
    ]);
    for (const node of [...slice.childNodes, ...slice.systems[0]!.children]) {
      node.annotations = ["new"];
    }
  },
};
