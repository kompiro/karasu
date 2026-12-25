// Changes to a recorded call of `render()` (#4257), on its encoded arguments:
// another slice, or another setting, than any drawn model has.
import type { Random } from "../corpus.ts";
import { joinShared, optionsAt, type Json } from "./render-call.ts";

type Encoded = { $: string; v: unknown[] };

const TEXTS = [
  "x",
  "決済",
  "注文を受け付けて在庫を引き当てるサービス",
  "🐦 <bird> & co",
  "A label far too long for one line of any card on the canvas",
  "",
];
const TEAMS = ["alpha", "beta", "9", "あ"];

/** Changes a call in place in one to four ways. Shared edges stay one object by number. */
export function mutateRender(args: unknown[], random: Random): void {
  const of = <T>(items: readonly T[]): T => items[random(items.length)]!;
  const slice = joinShared(args[0]) as Record<string, Json[]>;
  const styles = args[1] as Record<string, Encoded>;
  const cards = slice.childNodes ?? [];
  const edges = slice.childEdges ?? [];
  const anyCards = [
    ...cards,
    ...(slice.systems ?? []).flatMap((s) => (s.children as Json[]) ?? []),
  ];
  const options = () => optionsAt(args, 6);
  const map = (entries: [unknown, unknown][]) => ({ $: "Map", v: entries });
  // The last one stays: a change picked later may want one.
  const drop = (items: unknown[]) => {
    if (items.length > 1) items.splice(random(items.length), 1);
  };

  const changes: (() => void)[] = [
    () => (args[4] = args[4] === "icon" ? "shape" : "icon"),
    () => {
      const groupBy = of(["team", "boundary", undefined]);
      if (groupBy === undefined) delete options().groupBy;
      else options().groupBy = groupBy;
    },
    () =>
      (options().collapsedCategories = {
        $: "Set",
        v: of([["external"], ["infra"], []]),
      }),
  ];
  if (anyCards.length > 0) {
    changes.push(
      () => (of(anyCards).label = of(TEXTS)),
      () => (of(anyCards).description = of(TEXTS)),
      // Who owns each card, and which team is folded.
      () => {
        args[3] = map(
          anyCards.filter(() => random(3) > 0).map((c) => [c.id, of(TEAMS)]),
        );
        options().groupBy = "team";
        if (random(3) === 0)
          options().collapsedGroups = { $: "Set", v: [of(TEAMS)] };
      },
      () => {
        const members = anyCards.filter(() => random(3) > 0);
        const groups = () => TEAMS.filter(() => random(3) === 0);
        options().boundaryMembership = map(
          members.map((c) => [c.id, groups()]),
        );
        options().declaredGroupOrder = TEAMS;
        options().groupBy = "boundary";
      },
      () => {
        const column = of(["left", "center", "right"]);
        const entry = [of(anyCards).id, { column }];
        styles.layoutHints = map([
          ...(styles.layoutHints!.v as [unknown, unknown][]),
          entry as never,
        ]) as Encoded;
      },
    );
  }
  const state = () => of(["added", "removed", "changed", "unchanged"]);
  changes.push(
    () => (options().theme = of(["light", "dark"])),
    () => (options().interactive = true),
    () => (options().nodeControls = true),
  );
  if (anyCards.length > 0) {
    const some = () => anyCards.filter(() => random(2) === 0);
    changes.push(
      () => (args[2] = { $: "Set", v: some().map((c) => c.id) }),
      () => (args[5] = map(some().map((c) => [c.id, `level-${String(c.id)}`]))),
      () => (options().nodeDiffState = map(some().map((c) => [c.id, state()]))),
      () => {
        for (const [, style] of styles.nodes!.v as [string, Json][]) {
          if (random(3) === 0)
            style.borderStyle = of(["solid", "dashed", "dotted"]);
          if (random(3) === 0) style.color = of(["#000000", "#ffffff", "#7a3"]);
        }
      },
    );
  }
  if (cards.length > 1) {
    changes.push(
      () => drop(cards),
      () => void cards.push(...cards.splice(0, 1 + random(cards.length - 1))),
    );
  }
  if (cards.length > 0) {
    changes.push(() => {
      // More cards than a row holds.
      const model = of(cards);
      const more = 1 + random(12);
      for (let i = 0; i < more; i++)
        cards.push({ ...model, id: `Extra${i}`, label: of(TEXTS) });
    });
  }
  if (edges.length > 0) {
    changes.push(
      () => drop(edges),
      () => (of(edges).label = of(TEXTS)),
      () => {
        const states = edges.map(
          (e) =>
            [`${String(e.from)}->${String(e.to)}`, state()] as [
              unknown,
              unknown,
            ],
        );
        options().edgeDiffState = map(states);
      },
      () => {
        const edge = of(edges);
        [edge.from, edge.to] = [edge.to, edge.from];
      },
      () => {
        for (let i = 1 + random(6); i > 0; i--) {
          const { sameObject: _, ...edge } = of(edges);
          edges.push({
            ...edge,
            from: of(cards)?.id ?? edge.from,
            to: of(cards)?.id ?? edge.to,
          });
        }
      },
      () => {
        const labelDisplay = of(["always", "auto", "hover"]);
        for (const [, style] of styles.edges!.v as [string, Json][])
          style.labelDisplay = labelDisplay;
        (args[1] as { defaultEdgeStyle: Json }).defaultEdgeStyle.labelDisplay =
          labelDisplay;
      },
    );
  }
  for (let i = 1 + random(4); i > 0; i--) of(changes)();
}
