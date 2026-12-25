// Faults planted in the TypeScript side to show that the comparison sees each
// kind of mistake a port of the rendering can make (TPL-2598).
import { isObject, SAME } from "./render-call.ts";
import type { RenderSide, RenderUnit } from "./units.ts";

type Json = Record<string, unknown>;
type Marks = {
  hops: Json[];
  junctions: Json[];
  trunks?: unknown[];
  bands?: Json[];
};
type Placed = { moved: Map<number, unknown>; deferred: number[] };

type Routed = {
  edges: { waypoints?: Json[]; trunkId?: string }[];
  nodes: Map<string, Json>;
};
const routes = (change: (value: Routed) => void) => (value: unknown) => change(value as Routed);
const marks = (change: (value: Marks) => void) => (value: unknown) => change(value as Marks);
const labels = (change: (value: Placed) => void) => (value: unknown) => change(value as Placed);

/** Moves the first coordinate found below `value`. */
function shift(value: unknown, by: number): boolean {
  if (value === null || typeof value !== "object") return false;
  if (value instanceof Map) return [...value.values()].some((v) => shift(v, by));
  const node = value as Json;
  if (typeof node.x === "number") {
    node.x += by;
    return true;
  }
  return Object.values(node).some((v) => shift(v, by));
}

type Placement = {
  nodes: Map<string, Json>;
  edges: Json[];
  containers: Json[];
  width: number;
};
const placement = (change: (value: Placement) => void) => (value: unknown) =>
  change((value as { placement: Placement }).placement);

const svg = (change: (svg: string) => string) => (value: unknown) => {
  const drawing = value as { svg: string };
  drawing.svg = change(drawing.svg);
};

/** Changes the first field below `value` with one of these names that `change` can change. */
function inFirst(value: unknown, fields: string[], change: (found: unknown) => boolean): boolean {
  if (value === null || typeof value !== "object") return false;
  const entries = value instanceof Map ? [...value] : Object.entries(value);
  return entries.some(
    ([key, v]) => (fields.includes(String(key)) && change(v)) || inFirst(v, fields, change),
  );
}
const lose = (list: unknown) => Array.isArray(list) && list.pop() !== undefined;
const turn = (list: unknown) => {
  if (!Array.isArray(list) || list.length < 2) return false;
  if (JSON.stringify(list[0]) === JSON.stringify(list[1])) return false;
  list.unshift(...list.splice(1, 1));
  return true;
};
/** Gives the first entry of a Map the last place. */
const requeue = (map: unknown) => {
  if (!(map instanceof Map) || map.size < 2) return false;
  const [[key, value]] = map as Map<unknown, unknown>;
  map.delete(key);
  map.set(key, value);
  return true;
};
/** A thing of the model taken for the next one. */
const mistake = (found: unknown) => {
  const [first] = Array.isArray(found) ? (found as Json[]) : [];
  if (typeof first?.of !== "number") return false;
  first.of++;
  return true;
};
const PAGES: RenderUnit[] = ["system-pages", "entity-pages", "deploy-pages", "org-pages"];
const CARDS = ["childNodes", "containers", "teams"];

/** The units that answer an SVG. */
const DRAWN: RenderUnit[] = ["render", "deploy", "org", "org-tree", "team-graph", "matrix"];

export const RENDER_FAULTS: Record<
  string,
  { units: RenderUnit[]; plant: (value: unknown) => void }
> = {
  "a coordinate off by 0.05": {
    units: ["crossing-marks", "label-placement", "routing", "render"],
    plant: (value) => void shift(value, 0.05),
  },
  "hops in another order": {
    units: ["crossing-marks"],
    plant: marks((m) => void m.hops.reverse()),
  },
  "a missing hop": {
    units: ["crossing-marks"],
    plant: marks((m) => void m.hops.pop()),
  },
  "a missing junction": {
    units: ["crossing-marks"],
    plant: marks((m) => void m.junctions.pop()),
  },
  "a missing trunk band": {
    units: ["crossing-marks"],
    plant: marks((m) => void m.bands?.pop()),
  },
  "a label left at its default anchor": {
    units: ["label-placement"],
    plant: labels(({ moved }) => {
      const [first] = moved.keys();
      if (first !== undefined) moved.delete(first);
    }),
  },
  "a deferred label drawn": {
    units: ["label-placement"],
    plant: labels(({ deferred }) => void deferred.pop()),
  },
  "labels answered in another order": {
    units: ["label-placement"],
    plant: labels((placed) => {
      placed.moved = new Map([...placed.moved].reverse());
    }),
  },
  "an edge routed straight": {
    units: ["routing"],
    plant: routes(({ edges }) => {
      const bent = edges.find((e) => e.waypoints !== undefined);
      if (bent) delete bent.waypoints;
    }),
  },
  "a bend left out": {
    units: ["routing"],
    plant: routes(({ edges }) => void edges.find((e) => e.waypoints?.length)?.waypoints?.pop()),
  },
  "an edge off its trunk": {
    units: ["routing"],
    plant: routes(({ edges }) => {
      const merged = edges.find((e) => e.trunkId !== undefined);
      if (merged) delete merged.trunkId;
    }),
  },
  "cards in another order": {
    units: ["render"],
    plant: placement((p) => {
      p.nodes = new Map([...p.nodes].reverse());
    }),
  },
  "a missing edge": {
    units: ["render"],
    plant: placement((p) => void p.edges.pop()),
  },
  "a missing frame": {
    units: ["render"],
    plant: placement((p) => void p.containers.pop()),
  },
  "a canvas one pixel wider": {
    units: ["render"],
    plant: placement((p) => void p.width++),
  },
  "a card's label lost": {
    units: ["render"],
    plant: placement((p) => {
      const [card] = p.nodes.values();
      if (card) delete card.label;
    }),
  },
  "two attributes in the other order": {
    units: DRAWN,
    plant: svg((s) => s.replace(/( x="[^"]*")( y="[^"]*")/, "$2$1")),
  },
  "an attribute lost from the SVG": {
    units: DRAWN,
    plant: svg((s) => s.replace(/ fill="[^"]*"/, "")),
  },
  "another colour": {
    units: DRAWN,
    plant: svg((s) => s.replace(/fill="#./, 'fill="#5')),
  },
  "an element drawn later": {
    units: DRAWN,
    plant: svg((s) => s.replace(/(<rect [^>]*\/>)([\s\S]*)(<\/svg>)$/, "$2$1$3")),
  },
  "a wrong text": {
    units: DRAWN,
    plant: svg((s) => s.replace(/<\/text>/, ".</text>")),
  },
  "a line somewhere else": {
    // A matrix has no path.
    units: DRAWN.filter((unit) => unit !== "matrix"),
    plant: svg((s) => s.replace(/ d="M\s*(-?\d+)/, (_, x) => ` d="M${Number(x) + 1}`)),
  },
  "a lost diagnostic": {
    units: ["render"],
    plant: (value) => void (value as { diagnostics: unknown[] }).diagnostics.pop(),
  },
  "a card of a page lost": {
    units: PAGES,
    plant: (v) => void inFirst(v, CARDS, lose),
  },
  "cards of a page in another order": {
    units: PAGES,
    plant: (v) => void inFirst(v, CARDS, turn),
  },
  "a node taken for another": {
    units: ["system-pages", "entity-pages", "org-pages"],
    plant: (v) => void inFirst(v, CARDS, mistake),
  },
  "a copy of an edge in place of the edge": {
    units: ["system-pages"],
    plant: (v) => void copyEdge(v),
  },
  "an edge of a page lost": {
    units: ["system-pages", "entity-pages", "deploy-pages"],
    plant: (v) => void inFirst(v, ["childEdges", "ghostEdges"], lose),
  },
  "a map of a page in another order": {
    units: ["system-pages"],
    plant: (v) => void inFirst(v, ["resourceLabelMap"], requeue),
  },
  "a lost diagnostic of a page": {
    units: ["system-pages", "styles", "compile", "bundle"],
    plant: (v) => void inFirst(v, ["diagnostics"], lose),
  },
  "a row or a dependency lost": {
    units: ["tables"],
    plant: (v) => void (inFirst(v, ["rows"], lose) || inFirst(v, ["dependencies"], lose)),
  },
  "a style of a node lost": {
    units: ["styles"],
    plant: (v) =>
      void inFirst(v, ["nodesByPath"], (map) =>
        (map as Map<string, unknown>).delete([...(map as Map<string, unknown>).keys()][0]!),
      ),
  },
  "styles in another order": {
    units: ["styles"],
    plant: (v) => void inFirst(v, ["edges"], requeue),
  },
  "a lost warning about a style": {
    units: ["styles", "compile", "bundle"],
    plant: (v) => void inFirst(v, ["warnings", "styleWarnings"], lose),
  },
  "a card without its metadata": {
    units: ["compile"],
    plant: (v) => void inFirst(v, ["nodeMetadataByPath"], requeue),
  },
  "a card without its state": {
    units: ["diff"],
    plant: (v) => void inFirst(v, ["nodeDiffByPath", "nodeDiff"], requeue),
  },
  "a line without its state": {
    units: ["diff"],
    plant: (v) =>
      void inFirst(v, ["edgeDiff"], (map) =>
        (map as Map<string, unknown>).delete([...(map as Map<string, unknown>).keys()][0]!),
      ),
  },
  "a state drawn as another": {
    units: ["diff"],
    plant: svg((s) => s.replace('data-diff-state="added"', 'data-diff-state="changed"')),
  },
  "a frame that does not grow around the ghost band": {
    units: ["routing"],
    plant: (value) => {
      const { outer } = value as { outer?: Json };
      if (outer) outer.width = (outer.width as number) - 1;
    },
  },
};

export function withRenderFault(side: RenderSide, name: string): RenderSide {
  const fault = RENDER_FAULTS[name];
  if (fault === undefined) throw new Error(`no fault named ${name}`);
  return Object.fromEntries(
    Object.entries(side).map(([unit, run]) => [
      unit,
      (args: unknown[]) => {
        const value = run(args);
        if (fault.units.includes(unit as RenderUnit)) fault.plant(value);
        return value;
      },
    ]),
  );
}

/** Makes an edge that stands on a page twice two edges. */
function copyEdge(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (SAME in value) return delete value[SAME];
  return Object.values(value).some(copyEdge);
}
