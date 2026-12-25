// Models made up for the layout and the drawing (#4257): every construct a system
// view draws, in combinations and sizes the examples do not have.
import { randomFrom } from "../corpus.ts";

const LABELS = [
  "API",
  "Order management service",
  "注文管理",
  "とても長い名前の決済ゲートウェイ連携サービス",
  "🐦 <bird> & co",
  "x",
  "A very long label that has to be wrapped or cut because no card is as wide as this text",
];
const NODE_TAGS = ["", "", "", " [external]"];
const SHAPES = ["box", "user", "cylinder", "queue", "hexagon", "cloud"];
const COLUMNS = ["left", "center", "right"];

export function randomModel(seed: string): { krs: string; style: string } {
  const below = randomFrom(seed);
  const once = (n: number) => below(n) === 0;
  const of = <T>(items: readonly T[]): T => items[below(items.length)]!;
  const out: string[] = [];
  const add = (depth: number, text: string) =>
    out.push(`${"  ".repeat(depth)}${text}`);
  const props = (depth: number) => {
    if (!once(3)) add(depth, `label "${of(LABELS)}"`);
    if (once(3)) add(depth, `description "${of(LABELS)} ${of(LABELS)}"`);
    if (once(5)) add(depth, `facets ${of(["pii", "pci", "pii, pci"])}`);
  };
  add(0, 'facet pii { label "PII" }');
  add(0, "facet pci {}");

  let serial = 0;
  /** The domains of the services so far. */
  const cards: string[] = [];
  const services: string[] = [];
  const edge = (depth: number, froms: string[], tos: string[]) => {
    const [from, to] = [of(froms), of(tos)];
    const label = once(2) ? ` "${of(LABELS)}"` : "";
    if (from !== to)
      add(depth, `${from} ${of(["->", "->", "-->"])} ${to}${label}`);
  };
  const systems = of([1, 1, 2, 3]);
  for (let s = 0; s < systems; s++) {
    add(0, `system System${s} {`);
    if (once(2)) add(1, `label "${of(LABELS)}"`);
    const own: string[] = [];
    const card = (kind: string, count: number, body?: (id: string) => void) => {
      for (let i = 0; i < count; i++) {
        const id = `${kind[0]!.toUpperCase()}${serial++}`;
        own.push(id);
        add(1, `${kind} ${id}${kind === "service" ? of(NODE_TAGS) : ""} {`);
        props(2);
        body?.(id);
        add(1, "}");
      }
    };
    card("user", below(3));
    card("client", below(3));
    card("service", 1 + below(once(4) ? 20 : 8), (id) => {
      services.push(id);
      const domains = Array.from({ length: below(4) }, () => `D${serial++}`);
      for (const domain of domains) {
        add(2, `domain ${domain} {`);
        props(3);
        for (let i = below(3); i > 0; i--)
          add(3, `usecase U${serial++} { label "${of(LABELS)}" }`);
        const entities = Array.from({ length: below(3) }, () => `E${serial++}`);
        for (const entity of entities) {
          add(3, `entity ${entity} {`);
          if (once(2)) edge(4, [entity], entities);
          add(3, "}");
        }
        // An edge is written in the block of the node it starts from.
        for (let i = below(3); i > 0; i--)
          edge(3, [domain], once(3) ? [...cards, ...domains] : domains);
        add(2, "}");
      }
      cards.push(...domains);
    });
    for (const kind of ["database", "queue", "storage"])
      card(kind, once(2) ? 1 + below(2) : 0);
    for (let i = below(own.length * (once(4) ? 4 : 2)); i > 0; i--)
      edge(1, own, own);
    const elsewhere = services.filter((id) => !own.includes(id));
    if (elsewhere.length > 0)
      for (let i = below(4); i > 0; i--) edge(1, own, elsewhere);
    add(0, "}");
  }

  add(0, "organization Org {");
  for (let t = below(4); t > 0; t--) {
    add(1, `team team${t} {`);
    if (once(2)) add(2, `label "${of(LABELS)}"`);
    for (const id of services) if (once(3)) add(2, `owns ${id}`);
    add(1, "}");
  }
  add(0, "}");
  for (let b = below(4); b > 0; b--) {
    add(0, `boundary bound${b} {`);
    if (once(2)) add(1, `label "${of(LABELS)}"`);
    for (const id of services) if (once(3)) add(1, `contains ${id}`);
    add(0, "}");
  }

  const style: string[] = [
    `edge { label-display: ${of(["always", "auto", "hover"])}; }`,
  ];
  for (const id of services) {
    if (once(4)) style.push(`#${id} { shape: ${of(SHAPES)}; }`);
    if (once(6)) style.push(`#${id} { column: ${of(COLUMNS)}; }`);
    if (once(8)) style.push(`#${id} { font-size: ${10 + below(12)}px; }`);
  }
  if (once(4))
    style.push(`edge { direction: ${of(["down", "up", "left", "right"])}; }`);
  return { krs: out.join("\n"), style: style.join("\n") };
}
