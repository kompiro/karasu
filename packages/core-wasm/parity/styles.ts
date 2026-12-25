// The styles of a model as the comparison writes them down: `styles` of
// scripts/wasm-parity/render/model-calls.ts, with the answer of the Rust.
import { systemPagesOf, withLooks } from "../../../scripts/wasm-parity/render/model-calls.ts";
import type { Json } from "../../../scripts/wasm-parity/render/render-call.ts";
import { edgeStylesOf, resolvedStylesOf } from "../src/compile.js";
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
    edges: edgeStylesOf(edges),
    deploy: resolvedStylesOf(deploy),
    org: resolvedStylesOf(org),
    system: resolvedStylesOf(system),
    pages: pages.map(edgeStylesOf),
    diagnostics: diagnostics.map(({ loc, ...rest }) => ({
      ...rest,
      loc: loc === undefined ? undefined : tables.locs![loc],
    })),
  });
}
