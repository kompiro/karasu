// Changes to the model or the settings of a recorded `compile()` or bundle (#4257), on
// its encoded arguments: what a parsed file rarely has, and what no parser lets through.
import type { Random } from "../corpus.ts";
import { joinShared, SAME, type Json } from "./render-call.ts";

const TEXTS = ["x", "決済", '🐦 <bird> & "co"', "", "a.b", "A label far too long for one line"];
const TAGS = ["external", "implicit", "async", "critical", "table", "queue", "storage", "index"];
const ANNOTATIONS = ["deprecated", "experimental", "migration_target", "draft", "external", "new"];
const KINDS = ["service", "domain", "usecase", "resource", "entity", "user", "client", "database"];
const KIND_CHANGES = [...KINDS, "queue", "storage", "table", "bucket", "queue-item"];

const isNode = (node: Json) => typeof node.kind === "string" && Array.isArray(node.children);

interface Found {
  nodes: Json[];
  edges: Json[];
  units: Json[];
  teams: Json[];
  boundaries: Json[];
}

/** What the model holds, each object once, with the lists it stands in left to `splice`. */
function contentsOf(file: Json): Found {
  const found: Found = { nodes: [], edges: [], units: [], teams: [], boundaries: [] };
  const seen = new Set<unknown>();
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    const node = value as Json;
    if ("$" in node) return;
    if (node.kind === "team" || node.kind === "member") found.teams.push(node);
    else if (Array.isArray(node.contains)) found.boundaries.push(node);
    else if (isNode(node)) found.nodes.push(node);
    else if (typeof node.from === "string" && typeof node.to === "string") found.edges.push(node);
    else if (typeof node.kind === "string" && node.properties) found.units.push(node);
    for (const inner of Object.values(node)) walk(inner);
  };
  walk(file);
  return found;
}

function modelChanges(file: Json, random: Random): (() => void)[] {
  const of = <T>(items: readonly T[]): T => items[random(items.length)]!;
  const propertiesOf = (items: Json[]) => of(items).properties as Json;
  const { nodes, edges, units, teams } = contentsOf(file);
  const changes: (() => void)[] = [];
  const named = [...nodes, ...teams];
  if (named.length > 0) {
    changes.push(
      () => (of(named).label = of(TEXTS)),
      () => delete of(named).label,
      () => (of(named).id = of(named).id),
      () => (of(named).annotations = [of(ANNOTATIONS), of(ANNOTATIONS)]),
      () => (of(named).annotations = []),
    );
  }
  if (nodes.length > 0) {
    const holders = nodes.filter((n) => (n.children as unknown[]).length > 0);
    const leaves = nodes.filter((n) => !holders.includes(n));
    changes.push(
      () => (of(nodes).tags = [of(TAGS)]),
      () => (of(nodes).tags = [of(TAGS), of(TAGS)]),
      () => (of(nodes).facets = ["pii", of(TEXTS)]),
      () => (of(nodes).kind = of(KIND_CHANGES)),
      () => (((of(nodes).properties ??= {}) as Json).description = of(TEXTS)),
    );
    if (holders.length > 0) {
      changes.push(
        () => void (of(holders).children as unknown[]).splice(random(3), 1),
        () => (of(holders).children as unknown[]).reverse(),
      );
      // One node in two places, as an import through two routes has it.
      if (leaves.length > 0) {
        changes.push(() => {
          const leaf = of(leaves);
          leaf[SAME] ??= `leaf ${random(1e9)}`;
          (of(holders).children as unknown[]).push(leaf);
        });
      }
    }
    changes.push(() => {
      const [from, to] = [of(nodes), of(nodes)];
      const kind = of(["sync", "async"]);
      const loc = from.loc ?? { start: {}, end: {} };
      const edge = {
        from: from.id,
        to: to.id,
        target: [to.id],
        kind,
        tags: [],
        loc,
      };
      ((from.edges ??= []) as Json[]).push(random(2) ? edge : { ...edge, label: of(TEXTS) });
    });
  }
  if (edges.length > 0) {
    const ends = nodes.map((n) => n.id);
    const targets = edges.map((e) => e.target).filter(Array.isArray) as string[][];
    changes.push(
      () => (of(edges).to = of(ends)),
      () => (of(edges).from = of(ends)),
      () => (of(edges).kind = of(["sync", "async"])),
      () => (of(edges).tags = [of(TAGS)]),
      () => (of(edges).label = of(TEXTS)),
      () => (of(edges).cyclic = random(2) === 0),
      () => (of(edges).authorId = of(["one", "one", "two"])),
      () => (of(edges).facets = ["pii"]),
      () => delete of(edges).target,
    );
    if (targets.length > 0) {
      changes.push(
        () => (of(edges).target = [...of(targets)]),
        () => (of(edges).target = [...of(targets), of(ends) as string]),
        () => (of(edges).target = of(targets).slice(1)),
      );
    }
  }
  if (units.length > 0) {
    changes.push(
      () => (of(units).kind = of(["oci", "job", "artifact", "lambda", "assets"])),
      () => (of(units).id = of(units).id),
      () => void ((propertiesOf(units).realizes ?? []) as unknown[]).splice(0, 1),
      () => (propertiesOf(units).realizes = structuredClone(propertiesOf(units).realizes)),
      () => (propertiesOf(units).runtime = of(TEXTS)),
    );
  }
  if (teams.length > 0) {
    changes.push(() => {
      const { properties } = of(teams) as { properties?: Json };
      const owned = teams.map((t) => ((t.properties ?? {}) as Json).owns).filter(Array.isArray);
      if (properties && owned.length > 0) properties.owns = structuredClone(of(owned));
    });
  }
  return changes;
}

function settingChanges(file: Json, options: Json, random: Random): (() => void)[] {
  const of = <T>(items: readonly T[]): T => items[random(items.length)]!;
  const set = (values: unknown[]) => ({ $: "Set", v: values });
  const facets = ((file.facets ?? []) as Json[]).map(({ id }) => id).reverse();
  const changes = [
    () => (options.displayMode = of(["shape", "icon"])),
    () => (options.theme = of(["light", "dark"])),
    () => (options.groupBy = of(["team", "boundary"])),
    () => (options.selectedFacets = facets.length > 0 ? facets : ["pii", "gdpr"]),
  ];
  // The bundles draw every page, and have no more settings.
  if (options.bundle !== undefined) return changes;
  const path: unknown[] = [];
  let at = of((file.systems as Json[]).length > 0 ? (file.systems as Json[]) : [{}]);
  for (let depth = random(4); depth > 0 && at.id !== undefined; depth--) {
    path.push(at.id);
    const children = (at.children ?? []) as Json[];
    at = children.length > 0 ? of(children) : {};
  }
  const services = (file.systems as Json[]).flatMap((s) => (s.children as Json[]).map((c) => c.id));
  const { teams, boundaries } = contentsOf(file);
  const fold = (): void => {
    options.groupBy = of(["team", "boundary"]);
    const groups = (options.groupBy === "team" ? teams : boundaries).map(({ id }) => id);
    options.collapsedGroups = set([...new Set(groups)].filter(() => random(3) > 0));
    options.selectedFacets = facets;
  };
  return [
    ...changes,
    fold,
    fold,
    () => (options.viewPath = path),
    () => (options.viewPath = path),
    () => (options.diagramType = of(["system", "deploy", "org"])),
    () => (options.interactive = true),
    () => (options.nodeControls = true),
    () => (options.expandedContainers = set(services.filter(() => random(2) === 0))),
    () => (options.collapsedGroups = set([of([...services, "x"])])),
    () => (options.collapsedCategories = set(["infra", "external"].filter(() => random(2) === 0))),
  ];
}

/** The rules of all sheets of the recorded calls, each once. */
export function rulesOf(calls: readonly { args: unknown[] }[]): Json[] {
  const rules = new Map<string, Json>();
  for (const { args } of calls) {
    for (const sheet of args[1] as { rules: Json[] }[]) {
      for (const rule of sheet.rules) rules.set(JSON.stringify(rule), rule);
    }
  }
  return [...rules.values()];
}

/** Gives the author's last sheet a few rules of other models, some for a node of this one. */
function addRules(args: unknown[], pool: readonly Json[], random: Random): void {
  if (pool.length === 0) return;
  const of = <T>(items: readonly T[]): T => items[random(items.length)]!;
  const sheets = args[1] as { rules: Json[] }[];
  if (sheets.length === 0) sheets.push({ rules: [] });
  const { nodes, units, teams, edges } = contentsOf(args[0] as Json);
  const named = [...nodes, ...units, ...teams];
  for (let i = 1 + random(6); i > 0; i--) {
    const rule = structuredClone(of(pool));
    const selector = rule.selector as Json;
    if (named.length > 0 && random(2) === 0) {
      const { id, kind } = of(named);
      if (selector.id !== undefined) selector.id = id;
      else if (selector.nodeType !== undefined && selector.nodeType !== "edge")
        selector.nodeType = kind;
    }
    if (edges.length > 0 && random(2) === 0) {
      const { from, to } = of(edges);
      if (selector.edgeFrom !== undefined) selector.edgeFrom = from;
      if (selector.edgeTo !== undefined) selector.edgeTo = to;
      if (selector.edgeId !== undefined) selector.edgeId = `${String(from)}->${String(to)}`;
    }
    sheets.at(-1)!.rules.push(rule);
  }
}

/** The settings of a page of the model picked at random. */
export function settingsFor(file: unknown, random: Random): Json {
  const options: Json = {};
  for (let i = 1 + random(5); i > 0; i--) {
    const changes = settingChanges(file as Json, options, random);
    changes[random(changes.length)]!();
  }
  return options;
}

/** One to four of the changes that fit the call. */
export const mutateModel =
  (pool: readonly Json[]) =>
  (args: unknown[], random: Random): void => {
    const file = args[0] as Json;
    const options = args[2] as Json;
    joinShared(file);
    // Of the bundles, only this one is given the sheets of the imported files.
    const hasSheets = options.bundle === undefined || options.bundle === "buildAllViewsSvg";
    if (hasSheets && random(2) === 0) addRules(args, pool, random);
    for (let i = 1 + random(4); i > 0; i--) {
      const changes =
        random(4) === 0 ? settingChanges(file, options, random) : modelChanges(file, random);
      if (changes.length > 0) changes[random(changes.length)]!();
    }
  };
