// The `routing` unit: `runRoutingChain(nodes, edges, groupFrames, opts)` with
// plain values where `opts` holds functions (#4257).
//
// Recorded arguments: `[nodes, edges, groupFrames, opts, labels]`, where
//   opts.ports   what `opts.ports(node)` says, by the node's key in `nodes`;
//                `frame` is "bbox" for the port frame of a rectangle, `{ shape }`
//                for a shape's at the node's size, or the frame itself
//   opts.grouped whether `opts.groupBands` is there: all the chain reads of it
//   labels       the boxes `opts.band.labels` answered, if the chain asked
import type { CoreParts, PortFrame } from "./units.ts";

type Json = Record<string, unknown>;
interface Options {
  expandedFrames?: Map<string, Json>;
  groupBands: unknown;
  ports?: (node: Json) => { frame: unknown; keepOuts: Json[] } | undefined;
  enclosure?: Json;
  band: Json & { labels: (canvas: unknown) => unknown };
}
type Ports = Map<string, { frame: unknown; keepOuts: Json[] }>;
type Captured = Omit<Options, "groupBands" | "ports"> & {
  grouped: boolean;
  ports?: Ports;
};

/** Text the chain never reads, which would make up most of the recording. */
const UNREAD = new Set([
  "properties",
  "description",
  "descriptionSummary",
  "links",
  "domainEdges",
  "degradedBoundaries",
]);
const SIDES = ["top", "right", "bottom", "left"] as const;

/** Two frames that answer alike: a depth can be a function, so it is asked along the side. */
function sameFrame(a: PortFrame, b: PortFrame): boolean {
  const depth = (
    frame: PortFrame,
    side: (typeof SIDES)[number],
    along: number,
  ) => {
    const own = frame[side].depth;
    return typeof own === "function" ? own(along) : own;
  };
  return SIDES.every(
    (side) =>
      JSON.stringify(a[side].spans) === JSON.stringify(b[side].spans) &&
      a[side].spans.every(({ from, to }) =>
        [0, 0.2, 0.5, 0.7, 1].every((t) => {
          const along = from + (to - from) * t;
          return depth(a, side, along) === depth(b, side, along);
        }),
      ),
  );
}

/** How a frame is written down; `undefined` for a curved one that is no built-in shape's. */
function frameOf(frame: PortFrame, node: Json, core: CoreParts): unknown {
  if (frame === core.bbox) return "bbox";
  if (SIDES.every((side) => typeof frame[side].depth === "number"))
    return frame;
  for (const [shape, at] of core.shapes) {
    if (sameFrame(frame, at(node.width as number, node.height as number)))
      return { shape };
  }
  return undefined;
}

const lean = (value: Json): Json =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !UNREAD.has(key)));

function capture(args: unknown[], core: CoreParts) {
  const [nodes, edges, groupFrames, opts] = args as [
    Map<string, Json>,
    Json[],
    Json[],
    Options,
  ];
  const { expandedFrames, groupBands, ports: portsOf, enclosure, band } = opts;
  let ports: Ports | undefined;
  if (portsOf) {
    ports = new Map();
    for (const [key, node] of nodes) {
      const own = portsOf(node);
      if (!own) continue;
      const frame = frameOf(own.frame as PortFrame, node, core);
      if (frame === undefined) return undefined;
      ports.set(key, { ...own, frame });
    }
  }
  const { labels: ask, ...frames } = band;
  let labels: unknown;
  // The chain gets options of its own, so the caller's object is left alone.
  args[3] = {
    ...opts,
    band: { ...band, labels: (canvas: unknown) => (labels = ask(canvas)) },
  };
  return {
    args: [
      new Map([...nodes].map(([key, node]) => [key, lean(node)])),
      edges.map(lean),
      groupFrames,
      {
        expandedFrames,
        grouped: groupBands !== null,
        ports,
        enclosure,
        band: frames,
      },
    ],
    finish: () => [labels],
  };
}

/** Every value the chain writes: the routes, and what the ghost band moves aside. */
function run(
  entry: (...args: unknown[]) => unknown,
  args: unknown[],
  core: CoreParts,
) {
  const [nodes, edges, groupFrames, captured, labels] = args as [
    Map<string, Json>,
    Json[],
    Json[],
    Captured,
    unknown,
  ];
  const { ports, grouped, band, ...rest } = captured;
  const portsOf = new Map<Json, { frame: unknown; keepOuts: Json[] }>();
  for (const [key, own] of ports ?? []) {
    const node = nodes.get(key);
    if (!node) continue;
    let { frame } = own;
    if (frame === "bbox") frame = core.bbox;
    const { shape } = frame as { shape?: string };
    if (shape !== undefined)
      frame = core.shapes.get(shape)?.(
        node.width as number,
        node.height as number,
      );
    portsOf.set(node, { ...own, frame });
  }
  const frames: Json = {
    ...band,
    labels: () => {
      if (labels === undefined)
        throw new Error("the recorded chain did not ask for the labels");
      return labels;
    },
  };
  entry(nodes, edges, groupFrames, {
    ...rest,
    groupBands: grouped ? new Map() : null,
    ports: ports && ((node: Json) => portsOf.get(node)),
    band: frames,
  });
  return {
    edges: edges.map((e) => ({
      fromPoint: e.fromPoint,
      toPoint: e.toPoint,
      waypoints: e.waypoints,
      trunkId: e.trunkId,
      outTrunkId: e.outTrunkId,
      trunkJoin: e.trunkJoin,
      groupBackward: e.groupBackward,
      bundleIndex: e.bundleIndex,
      bundleSize: e.bundleSize,
    })),
    nodes: new Map([...nodes].map(([key, { x, y }]) => [key, { x, y }])),
    outer: frames.outer,
    beside: frames.beside,
  };
}

export const routing = { capture, run };
