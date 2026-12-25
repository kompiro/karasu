// Models made up for the extraction and the cascade (#4257): few ids used again in
// many places, every reference between two parts of a model, and rules for all of it.
// Unlike the other two makers these models may hold errors: the views draw them too.
import { randomFrom } from "../corpus.ts";

const LABELS = ["Label", "注文管理", "🐦 & <b>", "x", "Zeta", "alpha", "Ärger"];
const OPERATIONS = [
  "read",
  "create",
  "create, read",
  "list:read, place:create",
  "zap",
  "zap, read",
];
const TEAMS = ["Core", "Web", "Ops", "Api", "Data", "Pay"];
const PROPERTIES = [
  ...["color: #123456;", "color: tomato;", "background-color: #FFF;", "border-color: #0F0;"],
  ...["border-width: 3px;", "border-width: 0;", "border-style: dotted;", "border-radius: 0;"],
  ...["border-radius: 12px;", "opacity: 0.5;", "opacity: 0;", "font-size: 18px;"],
  ...["font-weight: normal;", "font-family: Noto Sans, serif;", "stroke-width: 4px;"],
  ...["stroke-style: dashed;", "stroke-style: dotted; border-style: solid;", "direction: up;"],
  ...["direction: left;", "column: left;", "column: right;", "grid-columns: 3;"],
  ...["label-position: start;", "label-position: 0.25;", "label-position: end;"],
  ...["label-offset: 8px;", "label-offset: 4px -8px;", "label-max-chars: none;"],
  ...["label-max-chars: 12;", "label-display: hover;", "label-display: always;"],
  ...['badge-label: "Old \\"one\\"";', 'badge-icon: "!";', "badge-color: red;"],
  ...["shape: hexagon;", "shape: cylinder;", 'shape: url("service");', 'shape: url("nowhere");'],
  // The cascade leaves these out, and what stands beside them stays.
  ...["border-width: -1px; color: #00F;", "column: top;", "grid-columns: 0;", "shape: blob;"],
  ...["opacity: 7; opacity: 0.2;", "label-offset: 1em 2px;", "nonsense: 1; color: #ABC;"],
];

export function randomWhole(seed: string): { krs: string; style: string } {
  const below = randomFrom(seed);
  const once = (n: number) => below(n) === 0;
  const of = <T>(items: readonly T[]): T => items[below(items.length)]!;
  const some = <T>(items: readonly T[], n: number) => items.filter(() => once(n));
  const out: string[] = [];
  const add = (depth: number, text: string) => out.push(`${"  ".repeat(depth)}${text}`);

  const used: Record<string, string[]> = {
    service: [],
    domain: [],
    entity: [],
    client: [],
  };
  /** Mostly a new id, else one that a node of this kind has elsewhere. */
  const idOf = (kind: string, prefix: string, count: number): string => {
    const id = once(6) && !once(3) ? `"${prefix}.${below(2)}"` : `${prefix}${below(count)}`;
    (used[kind] ??= []).push(id);
    return id;
  };
  const suffix = () =>
    (once(5) ? " [external]" : "") + (once(6) ? of([" @deprecated", " @draft", " @new"]) : "");
  const props = (depth: number) => {
    if (once(2)) add(depth, `label "${of(LABELS)}"`);
    if (once(6)) add(depth, `description "${of(LABELS)}"`);
    if (once(5)) add(depth, `facets ${of(["pii", "pci", "pii, pci"])}`);
  };
  let edgeId = 0;
  const edge = (depth: number, from: string, to: string) => {
    const label = once(3) ? ` "${of(LABELS)}"` : "";
    const tag = once(6) ? of([" [critical]", " [async]", " [implicit]"]) : "";
    const id = once(6) ? ` #e${once(3) ? 0 : edgeId++}` : "";
    const block = once(6) ? ` { facets pii }` : "";
    add(depth, `${from} ${of(["->", "->", "-->"])} ${to}${label}${tag}${id}${block}`);
  };
  const nodeId = (): string => {
    const kinds = Object.values(used).filter((ids) => ids.length > 0);
    return kinds.length > 0 ? of(of(kinds)) : "Nowhere";
  };
  /** A node as a reference may name it: alone, or below another. */
  const nodeRef = (): string => {
    const leaf = nodeId();
    if (!once(3)) return leaf;
    const parents = [...used.service!, ...used.domain!, "Sys0", "Sys1"];
    return `${of(parents)}.${leaf}`;
  };
  const stores = [
    "Db0.t0",
    "Db0.t1",
    "Db1.t0",
    "Q0.m0",
    "St0.b0",
    "App0.s0",
    "App1.s1",
    "Db0.none",
  ];

  const edges = (depth: number, from: () => string, n: number) => {
    for (let i = below(n); i > 0; i--) edge(depth, once(8) ? nodeId() : from(), nodeRef());
  };
  const usecase = (depth: number) => {
    add(depth, `usecase ${idOf("usecase", "U", 9)}${suffix()} {`);
    props(depth + 1);
    for (let i = below(4); i > 0; i--) {
      // Now and then one twice in a usecase, or one no store has.
      const name = once(5) ? of([...used.entity!, "Loose"]) : of(stores);
      const tag = once(6) ? of([" [external]", " [queue]"]) : "";
      const author = once(6) ? ` #r${below(4)}` : "";
      const body = once(5) ? "" : ` operations ${of(OPERATIONS)} `;
      add(depth + 1, `resource ${name}${tag}${author} {${body}${once(6) ? ' label "R" ' : ""}}`);
    }
    add(depth, "}");
  };
  const domain = (depth: number) => {
    const id = idOf("domain", "D", 7);
    add(depth, `domain ${id}${suffix()} {`);
    props(depth + 1);
    for (let i = below(once(4) ? 4 : 2); i > 0; i--) usecase(depth + 1);
    const entities = Array.from({ length: below(4) }, () => idOf("entity", "E", 7));
    for (const entity of entities) {
      add(depth + 1, `entity ${entity}${once(8) ? " [external]" : ""} {`);
      if (once(2)) add(depth + 2, `label "${of(LABELS)}"`);
      if (!once(3)) add(depth + 2, `table ${of(["Db0.t0", "Db0.t1", "Db0.t2", "Db1.t0"])}`);
      for (let i = below(4); i > 0; i--) {
        const target = once(2) ? of(used.entity!) : `${of(used.domain!)}.${of(used.entity!)}`;
        edge(depth + 2, once(6) ? of(used.entity!) : entity, target);
      }
      add(depth + 1, "}");
    }
    edges(depth + 1, () => id, 3);
    add(depth, "}");
  };
  const service = (depth: number) => {
    const id = idOf("service", "S", 7);
    add(depth, `service ${id}${suffix()} {`);
    props(depth + 1);
    if (once(3)) add(depth + 1, `delivers ${of(["App0", "App1", "App0, App1", "App0, App0"])}`);
    for (let i = below(3); i > 0; i--) domain(depth + 1);
    if (once(6)) usecase(depth + 1);
    if (once(6)) {
      add(depth + 1, `boundary B${below(3)} { contains ${of(used.domain!.concat("D0"))} }`);
    }
    edges(depth + 1, () => (once(4) ? of(used.domain!.concat("D0")) : id), 4);
    add(depth, "}");
  };
  const client = (depth: number, name: string) => {
    used.client!.push(name);
    add(depth, `client ${name}${of(["", " [web]", " [mobile]"])} {`);
    props(depth + 1);
    for (let i = below(4); i > 0; i--) {
      const own = once(3) ? "" : ` s${below(2)}`;
      add(depth + 1, `resource ${of(["localStorage", "indexedDB"])}${own} "${of(LABELS)}"`);
    }
    if (once(3)) add(depth + 1, 'capability camera { label "Cam" }');
    edges(depth + 1, () => name, 3);
    add(depth, "}");
  };
  const infra = (depth: number) => {
    // A client now and then has the id of a store.
    for (const db of some(["Db0", "Db1", once(4) ? "App1" : "Db0"], 2)) {
      add(depth, `database ${db}${suffix()} {`);
      if (once(2)) add(depth + 1, `label "${of(LABELS)}"`);
      const tables = some(["t0", "t1", "t2"], 1).slice(below(2));
      for (const t of tables) add(depth + 1, `table ${t} {${once(2) ? ' label "T" ' : ""}}`);
      if (once(2) && tables.length > 1) {
        for (let i = 1 + below(3); i > 0; i--) edge(depth + 1, of(tables), of(tables));
      }
      add(depth, "}");
    }
    if (once(2)) add(depth, 'queue Q0 { queue m0 { label "M" } }');
    if (once(2)) add(depth, "storage St0 { bucket b0 {} }");
  };

  add(0, 'facet pii { label "PII" }');
  if (once(2)) add(0, "facet pci {}");
  const systems = of([0, 1, 1, 1, 2, 2, 3]);
  for (let s = 0; s < systems; s++) {
    add(0, `system Sys${once(8) ? 0 : s}${suffix()} {`);
    if (once(2)) add(1, `label "${of(LABELS)}"`);
    if (once(3)) add(1, `user Who${below(2)} { role "${of(LABELS)}" }`);
    for (const name of some(["App0", "App1"], 2)) client(1, name);
    for (let i = below(once(3) ? 6 : 4); i > 0; i--) service(1);
    if (once(5)) domain(1);
    infra(1);
    edges(1, nodeId, 7);
    if (once(4)) edge(1, "Who0", nodeRef());
    if (once(3)) add(1, `boundary B${below(3)} { contains ${nodeRef()} }`);
    add(0, "}");
  }
  // Nodes outside every system.
  if (systems === 0 || once(2)) {
    for (let i = below(3); i > 0; i--) service(0);
    if (once(2)) domain(0);
    if (once(2)) infra(0);
    if (once(3)) client(0, of(["App0", "App2"]));
  }

  const units = ["oci", "job", "lambda", "function", "assets", "jar"];
  for (let d = below(3); d > 0; d--) {
    add(0, `deploy Dep${once(5) ? 0 : d} {`);
    if (once(2)) add(1, `label "${of(LABELS)}"`);
    for (let i = below(9); i > 0; i--) {
      add(1, `${of(units)} "u${below(12)}" {`);
      if (once(2)) add(2, `runtime "${of(["node", ""])}"`);
      for (let r = of([0, 1, 1, 1, 2]); r > 0; r--) {
        add(2, `realizes ${once(4) ? of(["Db0", "Q0", "Sys0.Db0", "App0"]) : nodeRef()}`);
      }
      add(1, "}");
    }
    add(0, "}");
  }

  const team = (depth: number) => {
    add(depth, `team ${once(8) ? '"T.x"' : of(TEAMS)}${once(6) ? " @deprecated" : ""} {`);
    if (once(2)) add(depth + 1, `label "${of(LABELS)}"`);
    for (let i = below(5); i > 0; i--) {
      add(depth + 1, `owns ${once(5) ? of(["Db0", "Q0", "St0", "App0", "App2"]) : nodeRef()}`);
    }
    if (once(3)) add(depth + 1, `member ${of(["ann", "bob", "Core"])} { label "M" }`);
    if (depth < 5) for (let i = below(depth < 2 ? 3 : 2); i > 0; i--) team(depth + 1);
    add(depth, "}");
  };
  for (let o = below(4); o > 0; o--) {
    // A team may have the id of an organization.
    add(0, `organization ${of(["Org", "Org2", "Core"])} {`);
    if (once(2)) add(1, `label "${of(LABELS)}"`);
    for (let t = below(3); t > 0; t--) team(1);
    add(0, "}");
  }
  for (let b = below(3); b > 0; b--) {
    add(0, `boundary B${b} {`);
    if (once(2)) add(1, `label "${of(LABELS)}"`);
    for (let i = below(4); i > 0; i--) add(1, `contains ${nodeRef()}`);
    add(0, "}");
  }
  for (const scope of some(["", "deploy", "org", "service", "domain", "system"], 4)) {
    add(0, `legend ${scope} "Legend" {`);
    for (const ref of ["[external]", "@deprecated", "service", "#S0", "team"]) {
      if (once(2)) add(1, `ref ${ref} "${of(LABELS)}"`);
    }
    add(1, `swatch #FF8800 "${of(LABELS)}"`);
    add(0, "}");
  }

  const plain = (id: string) => (/^\w+$/.test(id) ? id : "S0");
  const all = () => plain(of([...Object.values(used).flat(), "S0", "D0"]));
  const kinds = [...Object.keys(used), "system", "database", "table", "resource", "user", "queue"];
  const selector = (): string => {
    const kind = of([...kinds, ...units, "team", "member"]);
    const teamId = plain(of(TEAMS));
    const end = () => `edge[${of(["from", "to"])}=${all()}]`;
    return of([
      () => kind,
      () => `#${all()}`,
      () => `#u${below(12)}`,
      () => `#${teamId}`,
      () => `team#${teamId}`,
      () =>
        `${kind}${of(["[external]", "@deprecated", "[facets=pii]", "[facets=pii][facets=pci]"])}`,
      () => of(["[external]", "@deprecated", "@draft", "[facets=pii]", "team@deprecated"]),
      () => "edge",
      () => `edge[${of(["async", "sync", "critical", "cyclic", "implicit", "projected"])}]`,
      () => of(["edge[facets=pii]", "edge[facets=pii][facets=pci]", "edge[read]", "edge[write]"]),
      () => `edge#e${below(3)}`,
      () => `edge#${all()}->${all()}`,
      end,
      () => `${end()}[async]`,
      () => of(["boundary", "boundary#B1", "boundary#B2", "team"]),
    ])();
  };
  const style = Array.from(
    { length: below(16) },
    () => `${selector()} { ${of(PROPERTIES)} ${once(3) ? of(PROPERTIES) : ""} }`,
  );
  return { krs: out.join("\n"), style: style.join("\n") };
}
