// Models made up for the views beside the system view (#4257): deploy blocks,
// organizations and the use cases a matrix is built from, and how those views are drawn.
import { physicalTargetsOf } from "../../../packages/core/src/spec/infra-index.ts";
import { collectLegendUsage } from "../../../packages/core/src/legend/usage.ts";
import { buildStyles } from "../../../packages/core/src/renderer/all-layers-svg.ts";
import { renderDeploy } from "../../../packages/core/src/renderer/deploy-renderer.ts";
import { renderMatrixAsSvg } from "../../../packages/core/src/renderer/matrix-svg.ts";
import { renderOrgView } from "../../../packages/core/src/renderer/org-renderer.ts";
import { renderOrgTreeView } from "../../../packages/core/src/renderer/org-tree-renderer.ts";
import { renderTeamDependencyGraph } from "../../../packages/core/src/renderer/team-dependency-graph.ts";
import { resolveStyles } from "../../../packages/core/src/resolver/style-resolver.ts";
import type {
  KrsFile,
  TeamNode,
} from "../../../packages/core/src/types/ast.ts";
import type { StyleSheet } from "../../../packages/core/src/types/style.ts";
import {
  extractCrudMatrix,
  type CrudMatrixOptions,
} from "../../../packages/core/src/view/crud-matrix-extract.ts";
import { extractModelDeployView } from "../../../packages/core/src/view/deploy-view-extract.ts";
import { extractOrgView } from "../../../packages/core/src/view/org-view-extract.ts";
import { extractTeamDependencies } from "../../../packages/core/src/view/team-dependency-extract.ts";
import { withUnassignedSystem } from "../../../packages/core/src/view/unassigned-system.ts";
import { randomFrom } from "../corpus.ts";

const LABELS = [
  "API",
  "Order management service",
  "注文管理",
  "とても長い名前の決済ゲートウェイ連携サービス",
  "🐦 bird & <co>",
  "x",
  "A very long label that has to be wrapped or cut because no card is as wide as this text",
];
const UNITS = [
  "oci",
  "oci",
  "jar",
  "war",
  "lambda",
  "function",
  "assets",
  "artifact",
  "job",
];
const OPERATIONS = [
  "create",
  "read",
  "update",
  "delete",
  "create, read, update, delete",
  "read, delete",
  "list:read, archive:update",
  "zap, execute",
];
const ANNOTATIONS = ["", "", "", "", " @deprecated", " @experimental", " @wip"];

export function randomViews(seed: string): { krs: string; style: string } {
  const below = randomFrom(seed);
  const once = (n: number) => below(n) === 0;
  const of = <T>(items: readonly T[]): T => items[below(items.length)]!;
  const some = <T>(items: readonly T[], n: number) =>
    items.filter(() => once(n));
  const out: string[] = [];
  const add = (depth: number, text: string) =>
    out.push(`${"  ".repeat(depth)}${text}`);
  const label = (depth: number) => {
    if (!once(3)) add(depth, `label "${of(LABELS)}"`);
  };
  let serial = 0;

  // Systems: services with use cases over tables, and calls between them.
  const services: string[] = [];
  const domains: string[] = [];
  const tables = Array.from({ length: 1 + below(6) }, (_, i) => `Store.T${i}`);
  const systems = of([1, 1, 2]);
  for (let s = 0; s < systems; s++) {
    add(0, `system System${s} {`);
    const own: string[] = [];
    for (let i = 1 + below(once(3) ? 16 : 7); i > 0; i--) {
      const id = `S${serial++}`;
      own.push(id);
      add(1, `service ${id}${once(5) ? " [external]" : ""} {`);
      label(2);
      for (let d = below(3); d > 0; d--) {
        const domain = `D${serial++}`;
        domains.push(domain);
        add(2, `domain ${domain} {`);
        label(3);
        for (let u = below(4); u > 0; u--) {
          add(3, `usecase U${serial++} {`);
          label(4);
          for (const table of some(tables, 3)) {
            add(
              4,
              `resource ${table} {${once(5) ? "" : ` operations ${of(OPERATIONS)} `}}`,
            );
          }
          add(3, "}");
        }
        add(2, "}");
      }
      add(1, "}");
    }
    if (s === 0) {
      add(1, `database Store${once(4) ? " [external]" : ""} {`);
      tables.forEach((table) =>
        add(2, `table ${table.slice(6)} { label "${of(LABELS)}" }`),
      );
      add(1, "}");
    }
    const targets = [...services, ...own];
    for (let i = below(own.length * 3); i > 0; i--) {
      const [from, to] = [of(own), of(targets)];
      if (from !== to)
        add(
          1,
          `${from} ${of(["->", "->", "-->"])} ${to}${once(2) ? ` "${of(LABELS)}"` : ""}`,
        );
    }
    services.push(...own);
    add(0, "}");
  }

  const realizable = [...services, ...services, ...domains, "Store"];
  for (let d = below(3) + (once(8) ? 0 : 1); d > 0; d--) {
    add(0, `deploy Deploy${d} {`);
    label(1);
    for (let i = below(once(4) ? 40 : 14); i > 0; i--) {
      const kind = of(UNITS);
      add(1, `${kind} "unit-${serial++}" {`);
      label(2);
      if (!once(3)) add(2, `runtime "${of(LABELS)}"`);
      if (kind === "job" && once(2)) add(2, 'schedule "0 0 1 * *"');
      if (kind === "artifact" && once(2)) add(2, `type "${of(LABELS)}"`);
      if (kind === "oci" && once(2))
        add(2, `image "registry/${of(["api", "とり", "worker"])}:1"`);
      const targets = new Set(
        Array.from({ length: of([0, 1, 1, 1, 2, 3]) }, () => of(realizable)),
      );
      for (const target of targets) add(2, `realizes ${target}`);
      add(1, "}");
    }
    add(0, "}");
  }

  const teams: string[] = [];
  const free = [...services, ...domains];
  let elsewhere: string[] = [];
  const team = (depth: number) => {
    // Two organizations may each have a team of one id.
    const id = (once(2) && elsewhere.pop()) || `team${serial++}`;
    teams.push(id);
    add(depth, `team ${id}${of(ANNOTATIONS)} {`);
    label(depth + 1);
    if (once(3)) add(depth + 1, `description "${of(LABELS)} ${of(LABELS)}"`);
    for (const node of some(free, teams.length === 1 ? 2 : 5))
      add(depth + 1, `owns ${node}`);
    for (let m = below(once(4) ? 12 : 4); m > 0; m--) {
      add(depth + 1, `member m${serial++} {`);
      label(depth + 2);
      if (once(2)) add(depth + 2, `description "${of(LABELS)}"`);
      add(depth + 1, "}");
    }
    if (depth < 4)
      for (let c = below(once(4) ? 6 : 3 - Math.min(depth, 2)); c > 0; c--)
        team(depth + 1);
    add(depth, "}");
  };
  for (let o = of([0, 1, 1, 1, 2]); o > 0; o--) {
    elsewhere = [...teams];
    add(0, `organization Org${o} {`);
    for (let t = below(8); t > 0; t--) team(1);
    add(0, "}");
  }

  const refs = [
    "[external]",
    "@deprecated",
    "team",
    "service",
    ...services.slice(0, 2).map((s) => `#${s}`),
  ];
  for (const scope of some(["deploy", "org", ""], 3)) {
    add(0, `legend ${scope} "${of(LABELS)}" {`);
    if (once(2)) add(1, `swatch ${of(["#FF8800", "#08F"])} "${of(LABELS)}"`);
    for (const ref of some(refs, 2)) add(1, `ref ${ref} "${of(LABELS)}"`);
    add(0, "}");
  }

  const style: string[] = [];
  const painted = [
    ...some(teams, 3),
    ...some(services, 4),
    ...some(UNITS.slice(1), 4),
  ];
  for (const [i, id] of painted.entries()) {
    const selector = UNITS.includes(id) ? id : `#${id}`;
    style.push(
      `${selector} { ${of([
        `background-color: #${123 + i}; color: #FFF;`,
        "border-color: #AA3300; border-style: dashed;",
        `border-width: ${1 + below(4)}px; border-radius: ${below(20)}px;`,
        `font-size: ${10 + below(12)}px;`,
        `shape: ${of(["box", "cylinder", "hexagon", "cloud", "queue"])};`,
      ])} }`,
    );
  }
  for (const id of some(teams, 4))
    style.push(`#${id} { grid-columns: ${1 + below(6)}; }`);
  if (once(3))
    style.push(
      "team { background-color: #113355; }",
      "member { color: #00AA55; }",
    );
  if (once(3))
    style.push('@deprecated { badge-label: "Old"; badge-color: #EF4444; }');
  if (once(4)) style.push("edge { color: #336699; border-width: 3px; }");
  return { krs: out.join("\n"), style: style.join("\n") };
}

/** Draws every view beside the system view, each with the viewer settings it has. */
export function drawOtherViews(
  krsFile: KrsFile,
  imported: readonly StyleSheet[],
): void {
  const paths: string[][] = [];
  const walk = (team: TeamNode, parent: string[]): void => {
    const path = [...parent, team.id];
    paths.push(path);
    for (const child of team.children)
      if (child.kind === "team") walk(child, path);
  };
  for (const { id, teams } of krsFile.organizations)
    for (const team of teams) walk(team, [id]);
  const teams = paths.map((path) => path.at(-1)!);
  const systems = withUnassignedSystem(krsFile);
  const matrixOf = (options: CrudMatrixOptions) =>
    extractCrudMatrix(systems, options, physicalTargetsOf(krsFile));
  const report = extractTeamDependencies(krsFile);

  for (const [display, theme] of [
    ["shape", "light"],
    ["icon", "dark"],
  ] as const) {
    const { sheets } = buildStyles(
      display,
      undefined,
      theme,
      undefined,
      imported,
    );
    const legends = {
      legends: krsFile.legends,
      styleSheets: sheets,
      legendUsage: collectLegendUsage(krsFile),
    };
    for (const deploy of krsFile.deploys) {
      const slice = extractModelDeployView(krsFile, deploy.id);
      const units = [
        ...slice.containers.flatMap((c) => c.units),
        ...slice.unclassifiedUnits,
      ];
      const top = [...krsFile.services, ...krsFile.domains];
      const styles = resolveStyles(
        krsFile.systems,
        sheets,
        units,
        undefined,
        top,
      );
      renderDeploy(slice, styles, display, {
        ...legends,
        viewScope: "deploy",
        theme,
        nodeControls: display === "shape",
      });
    }
    const styles = resolveStyles(
      krsFile.systems,
      sheets,
      undefined,
      krsFile.organizations,
    );
    for (const path of [[], ...paths]) {
      const slice = extractOrgView(krsFile.organizations, path);
      renderOrgView(slice, styles, display, undefined, { ...legends, theme });
    }
    const odd = teams.filter((_, i) => i % 2 === 1);
    for (const expanded of [[], odd, teams]) {
      renderOrgTreeView(krsFile.organizations, new Set(expanded), {
        styles,
        theme,
      });
    }
    renderOrgTreeView(krsFile.organizations, new Set(), {
      theme,
      forExport: true,
    });
    renderTeamDependencyGraph(report, { theme });
  }
  renderMatrixAsSvg(matrixOf({}));
  renderMatrixAsSvg(matrixOf({ omitEmpty: true }));
  renderMatrixAsSvg(matrixOf({ excludeExternal: true }), {
    showTotals: false,
    cellHeight: 20,
  });
}
