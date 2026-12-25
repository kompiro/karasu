// The pages of the organization and deploy views as the comparison writes them down:
// `orgPages` and `deployPages` of scripts/wasm-parity/render/model-calls.ts, which here
// ask the Rust and not core.
import {
  deployPages as askDeploy,
  type ModelModules,
  orgPages as askOrg,
} from "../../../scripts/wasm-parity/render/model-calls.ts";
import type { Json } from "../../../scripts/wasm-parity/render/render-call.ts";
import { deployPages as extractDeploy, orgPages as extractOrg } from "../src/index.js";
import { withoutNull } from "./system-pages.ts";

type Tables = ReturnType<typeof extractOrg>["tables"];
type Ask = (file: Json, core: ModelModules) => unknown;

/**
 * What `ask` writes down when the function it calls answers with the pages of `extract`:
 * once to see which pages it wants, and once with these, which `restore` gives their objects.
 */
function answered<Page>(
  file: Json,
  ask: Ask,
  coreWith: (extract: (from: unknown, page: Page) => unknown) => object,
  extract: (file: Json, pages: Page[]) => { pages: Json[]; tables: Tables },
  restore: (page: Json, tables: Tables) => Json,
): unknown {
  const wanted: Page[] = [];
  ask(file, coreWith((_, page) => void wanted.push(page)) as ModelModules);
  const { pages, tables } = extract(file, wanted);
  const rest = pages.values();
  const next = () => restore(rest.next().value as Json, tables);
  return ask(file, coreWith(next) as ModelModules);
}

export function orgPages(file: Json): unknown {
  const restore = (slice: Json, { orgNodes }: Tables): Json => {
    const at = (place: unknown) => orgNodes[place as number];
    const { focusedTeam, focusedPath, teams, ancestorChain, teamPaths } = slice;
    return {
      teams: (teams as number[]).map(at),
      focusedTeam: focusedTeam === null ? null : at(focusedTeam),
      ancestorChain: (ancestorChain as number[]).map(at),
      teamPaths: new Map((teamPaths as [number, string[]][]).map(([k, path]) => [at(k), path])),
      ...(focusedPath !== null && { focusedPath }),
    };
  };
  const coreWith = (extractOrgView: unknown) => ({ org: { extractOrgView } });
  return answered<string[]>(file, askOrg, coreWith, extractOrg, restore);
}

export function deployPages(file: Json): unknown {
  const restore = (slice: Json, { units }: Tables): Json => {
    const at = (place: number) => units[place];
    return {
      ...slice,
      containers: (slice.containers as Json[]).map((container) =>
        withoutNull({ ...container, units: (container.units as number[]).map(at) }),
      ),
      unclassifiedUnits: (slice.unclassifiedUnits as number[]).map(at),
      ghostEdges: (slice.ghostEdges as Json[]).map(withoutNull),
    };
  };
  const coreWith = (extractModelDeployView: unknown) => ({ deploy: { extractModelDeployView } });
  const extract = (own: Json, selected: (string | undefined)[]) =>
    extractDeploy(
      own,
      selected.map((id) => id ?? null),
    );
  return answered<string | undefined>(file, askDeploy, coreWith, extract, restore);
}
