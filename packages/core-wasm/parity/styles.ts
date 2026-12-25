// The styles of a model as the comparison writes them down: `styles` of
// scripts/wasm-parity/render/model-calls.ts, with the answer of the Rust.
import { systemPagesOf, withLooks } from "../../../scripts/wasm-parity/render/model-calls.ts";
import type { Json } from "../../../scripts/wasm-parity/render/render-call.ts";
import { resolvedStyles } from "../src/index.js";
import { rootsOf } from "./system-pages.ts";

/**
 * The deploy units of a file as `extractModelDeployView` orders them: by what they
 * realize, and then those that realize nothing. Gone when the Rust extracts that view.
 */
function unitsOf(file: Json): object[] {
  const candidates = rootsOf(file).flatMap((system) =>
    ((system.children ?? []) as Json[]).map((child) => [system.id, child.id] as string[]),
  );
  const [block] = file.deploys as { nodes: Json[] }[];
  const containers = new Map<string, Set<object>>();
  const rest: object[] = [];
  for (const unit of block?.nodes ?? []) {
    const { realizes = [] } = unit.properties as { realizes?: { path: string[] }[] };
    if (realizes.length === 0) rest.push(unit);
    for (const { path } of realizes) {
      const matches = candidates.filter(
        (full) =>
          path.length <= full.length && path.every((id, i) => id === full.at(i - path.length)),
      );
      const key = matches.length === 1 ? JSON.stringify(matches[0]) : path.at(-1)!;
      const units = containers.get(key) ?? new Set();
      containers.set(key, units.add(unit));
    }
  }
  return [...containers.values()].flatMap((units) => [...units]).concat(rest);
}

const MAPS = [
  ...["nodes", "nodesByPath", "edges", "paintedColors", "paintedColorsByPath"],
  ...["layoutHints", "layoutHintsByPath", "orgNodesByPath", "orgLayoutHintsByPath"],
];
const FRAMES = ["boundaryFrames", "teamFrames"];

type Entries = [string, Json][];
const edgeStyle = (style: Json): Json => ({
  ...style,
  // JSON has no infinity.
  labelMaxChars: style.labelMaxChars ?? Infinity,
});
const edgeStyles = (entries: Entries) =>
  new Map(entries.map(([key, style]) => [key, edgeStyle(style)]));

function restored(resolved: Json): Json {
  const own: Json = { ...resolved, defaultEdgeStyle: edgeStyle(resolved.defaultEdgeStyle as Json) };
  for (const name of MAPS) own[name] = new Map(resolved[name] as Entries);
  for (const name of FRAMES) {
    const { base, byId } = resolved[name] as { base: Json; byId: Entries };
    own[name] = { base, byId: new Map(byId) };
  }
  own.edges = edgeStyles(resolved.edges as Entries);
  return own;
}

export function styles(file: Json, sheets: object[], options: Json): unknown {
  const paths = systemPagesOf(rootsOf(file)).filter(({ expanded }) => expanded === undefined);
  const { system, deploy, org, edges, pages, diagnostics, tables } = resolvedStyles(
    file,
    sheets,
    options,
    unitsOf as (file: object) => object[],
    paths.map(({ path }) => path),
  );
  return withLooks({
    edges: edgeStyles(edges),
    deploy: restored(deploy),
    org: restored(org),
    system: restored(system),
    pages: pages.map(edgeStyles),
    diagnostics: diagnostics.map(({ loc, ...rest }) => ({
      ...rest,
      loc: loc === undefined ? undefined : tables.locs![loc],
    })),
  });
}
