// Changes to a recorded call of a renderer beside the system view (#4257), on its
// encoded arguments: diff states, texts and settings no drawn model has.
import type { Random } from "../corpus.ts";
import { joinShared, optionsAt, type Json } from "./render-call.ts";
import type { RenderUnit } from "./units.ts";

type Entries = [unknown, unknown][];

const TEXTS = [
  "x",
  "決済",
  "注文を受け付けて在庫を引き当てるサービス",
  '🐦 <bird> & "co"',
  "A label far too long for one line of any card on the canvas",
  "",
];
const STATES = ["added", "removed", "changed", "unchanged", "moved"];

/** Every object below `value`, each place of a shared one on its own. */
function below(value: unknown, wanted: (node: Json) => boolean): Json[] {
  if (value === null || typeof value !== "object") return [];
  const inner = Object.values(value).flatMap((v) => below(v, wanted));
  return !Array.isArray(value) && wanted(value as Json)
    ? [value as Json, ...inner]
    : inner;
}

type Change = (args: unknown[], random: Random) => void;
type Of = <T>(items: readonly T[]) => T;

/** One to three of the changes that fit the call. */
const some =
  (
    changesOf: (args: unknown[], of: Of, random: Random) => (() => void)[],
  ): Change =>
  (args, random) => {
    const of: Of = (items) => items[random(items.length)]!;
    joinShared(args);
    // Asked again each time: a change may leave nothing for another to change.
    for (let i = 1 + random(3); i > 0; i--) of(changesOf(args, of, random))();
  };

const map = (entries: Entries) => ({ $: "Map", v: entries });
const isNode = (node: Json) =>
  typeof node.id === "string" && typeof node.kind === "string";

/** Texts and annotations of the nodes below `root`. */
function nodeChanges(root: unknown, of: Of, random: Random): (() => void)[] {
  const nodes = below(root, isNode);
  if (nodes.length === 0) return [];
  return [
    () => (of(nodes).label = of(TEXTS)),
    () => (((of(nodes).properties ??= {}) as Json).description = of(TEXTS)),
    () =>
      (of(nodes).annotations = of([
        ["deprecated"],
        ["experimental", "wip"],
        [],
        ["あ"],
      ])),
    () => {
      const children = nodes
        .map((n) => n.children)
        .filter((c) => Array.isArray(c) && c.length > 1);
      if (children.length > 0) (of(children) as unknown[]).splice(random(2), 1);
    },
  ];
}

const diffStates = (root: unknown, of: Of, random: Random) =>
  map(
    below(root, isNode)
      .filter(() => random(2) === 0)
      .map((n) => [n.id, of(STATES)]),
  );

export const VIEW_MUTATIONS: Partial<Record<RenderUnit, Change>> = {
  deploy: some((args, of, random) => {
    const slice = args[0] as Json &
      Record<"containers" | "unclassifiedUnits" | "ghostEdges", Json[]>;
    const { containers, unclassifiedUnits, ghostEdges } = slice;
    const options = () => optionsAt(args, 3);
    const ids = containers.map((c) => c.serviceId);
    const changes = [
      ...nodeChanges(slice, of, random),
      () => (args[2] = args[2] === "icon" ? "shape" : "icon"),
      () => (options().theme = of(["light", "dark"])),
      () => (options().nodeControls = true),
      () => (options().nodeDiffState = diffStates(slice, of, random)),
      () =>
        (options().containerDiffState = map(ids.map((id) => [id, of(STATES)]))),
      () => (slice.deployLabel = of(TEXTS)),
    ];
    if (containers.length > 0) {
      const units = containers.flatMap((c) => c.units as Json[]);
      changes.push(
        () =>
          (of(containers).kindBand = of(["job", "job", "compute", "mixed"])),
        () => (of(containers).serviceLabel = of(TEXTS)),
        () =>
          void containers.push(
            ...containers.splice(0, random(containers.length)),
          ),
        () => {
          // More units than a row holds, and one id twice.
          const model = units.length > 0 ? of(units) : undefined;
          if (!model) return;
          for (let i = random(14); i > 0; i--) {
            const unit = {
              ...model,
              id: `extra${random(12)}`,
              label: of(TEXTS),
            };
            (of([unclassifiedUnits, of(containers).units]) as Json[]).push(
              unit,
            );
          }
        },
        // Cycles, lines to itself and lines to a container that is not there.
        () => {
          for (let i = 1 + random(8); i > 0; i--) {
            const kind = of(["sync", "async"]);
            const edge = {
              from: of(ids),
              to: of([...ids, ...ids, "Nowhere"]),
              kind,
            };
            ghostEdges.push(random(2) ? { ...edge, label: of(TEXTS) } : edge);
          }
        },
      );
    }
    if (ghostEdges.length > 0) {
      changes.push(
        () => (of(ghostEdges).diffState = of(STATES)),
        () => {
          const states = ghostEdges.map((e): [unknown, unknown] => [
            `${String(e.from)}->${String(e.to)}`,
            of(STATES),
          ]);
          options().edgeDiffState = map(states);
        },
      );
    }
    return changes;
  }),
  org: some((args, of, random) => {
    const options = () => optionsAt(args, 4);
    const slice = args[0] as Json;
    const paths = ((slice.teamPaths as { v?: Entries } | undefined)?.v ??
      []) as [Json, string[]][];
    /** A state for each node a team below `root` owns, by the key the renderer looks it up with. */
    const ownsStates = (root: unknown) =>
      map(
        below(root, (n) => n.kind === "team").flatMap((team) =>
          ((((team.properties ?? {}) as Json).owns ?? []) as string[][]).map(
            (path): [unknown, unknown] => [
              `${String(team.id)}#owns#${path.join(".")}`,
              of(STATES),
            ],
          ),
        ),
      );
    return [
      ...nodeChanges(slice, of, random),
      () => (args[2] = args[2] === "icon" ? "shape" : "icon"),
      () => (options().theme = of(["light", "dark"])),
      () => (options().nodeDiffState = diffStates(slice, of, random)),
      () => (options().edgeDiffState = ownsStates(slice)),
      () =>
        (options().teamDiffState = map(
          paths
            .filter(() => random(2) === 0)
            .map(([team]) => [
              team,
              {
                nodeDiffState: diffStates(team, of, random),
                edgeDiffState: ownsStates(team),
              },
            ]),
        )),
      () =>
        (args[3] = map(
          paths.map(([, path]) => [
            path.join("."),
            `krs-org-${path.join("-")}`,
          ]),
        )),
      () => (options().emptyLabels = { orgNoTeams: of(TEXTS) }),
      () => delete slice.teamPaths,
    ];
  }),
  "org-tree": some((args, of, random) => {
    const options = () => optionsAt(args, 2);
    const teams = below(args[0], (n) => n.kind === "team").map((n) => n.id);
    return [
      ...nodeChanges(args[0], of, random),
      () => (options().theme = of(["light", "dark"])),
      () => (options().forExport = random(2) === 0),
      () => delete options().styles,
      () => {
        const styles = options().styles as Record<string, unknown> | undefined;
        const hints = teams.map((id): [unknown, unknown] => [
          id,
          { gridColumns: of([0, -1, 1, 2.5, 5]) },
        ]);
        if (styles) styles.layoutHints = map(hints);
      },
      () => (options().nodeDiffState = diffStates(args[0], of, random)),
      () => (args[1] = { $: "Set", v: teams.filter(() => random(2) === 0) }),
    ];
  }),
  "team-graph": some((args, of, random) => {
    const report = args[0] as Record<string, Json[]>;
    const { teams = [], dependencies = [] } = report;
    const options = () => optionsAt(args, 1);
    const changes: (() => void)[] = [
      () => (options().theme = of(["light", "dark"])),
      () => (options().emptyStateLabels = { teamDependencyNone: of(TEXTS) }),
      () =>
        (options().emptyStateLabels = {
          teamDependencyUnowned: `${of(TEXTS)} {count} $& {count}`,
        }),
    ];
    if (teams.length > 0) {
      changes.push(
        () => (of(teams).label = of(TEXTS)),
        () => (of(teams).id = of(teams).id),
        () => {
          const model = of(teams);
          for (let i = 1 + random(6); i > 0; i--) {
            const id = `Extra${i}`;
            teams.push({ ...model, id, path: `Org.${id}` });
          }
        },
        () => {
          for (let i = 1 + random(teams.length * 2); i > 0; i--) {
            const from = of(teams);
            const to = of([...teams, { id: "Nowhere", path: "Org.Nowhere" }]);
            const kind = of(["sync", "async"]);
            const relation = of(["cross-team", "cross-team", "nested"]);
            dependencies.push({
              fromTeam: from.id,
              toTeam: to.id,
              fromTeamPath: from.path,
              toTeamPath: to.path,
              kind,
              relation,
              via: [],
            });
          }
        },
      );
    }
    if (dependencies.length > 0) {
      changes.push(
        () =>
          void dependencies.push(
            ...dependencies.splice(0, random(dependencies.length)),
          ),
        () => {
          const dep = of(dependencies);
          [dep.fromTeam, dep.toTeam] = [dep.toTeam, dep.fromTeam];
          [dep.fromTeamPath, dep.toTeamPath] = [
            dep.toTeamPath,
            dep.fromTeamPath,
          ];
        },
      );
    }
    return changes;
  }),
  matrix: some((args, of, random) => {
    const matrix = args[0] as Record<string, Json[]>;
    const { rows = [], columns = [] } = matrix;
    const cells = (args[0] as { cells: { v: Entries } }).cells.v as [
      string,
      Json,
    ][];
    const changes: (() => void)[] = [
      () => (optionsAt(args, 1).cellHeight = of([16, 20.5, 40])),
      () => (optionsAt(args, 1).showTotals = random(2) === 0),
      () => void rows.splice(0, random(3)),
      () => void columns.splice(0, random(3)),
    ];
    if (cells.length > 0) {
      // The notes go into the finished SVG as the text of a replacement.
      changes.push(() => {
        const cell = of(cells)[1];
        Object.assign(cell, {
          hasUnknown: true,
          unknownVerbs: of([["$&"], ["a$$b", "$`"], ["ｆ", "🐦"]]),
        });
      });
    }
    if (rows.length > 0) changes.push(() => (of(rows).label = of(TEXTS)));
    if (columns.length > 0) {
      changes.push(
        () => (of(columns).label = of(TEXTS)),
        () => (of(columns).external = random(2) === 0),
      );
    }
    return changes;
  }),
};
