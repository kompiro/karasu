// Calls of the views beside the system view for the rules an independent review
// found no other input reaches (#4257): the rules are in `reviewed-view-rules.json`.
import { ownsEdgeKey } from "../../../packages/core/src/diff/org-view-diff.ts";
import { nodePathRefId } from "../../../packages/core/src/parser/node-path.ts";
import { Parser } from "../../../packages/core/src/parser/parser.ts";
import { buildStyles } from "../../../packages/core/src/renderer/all-layers-svg.ts";
import { renderDeploy } from "../../../packages/core/src/renderer/deploy-renderer.ts";
import { renderMatrixAsSvg } from "../../../packages/core/src/renderer/matrix-svg.ts";
import { renderOrgView } from "../../../packages/core/src/renderer/org-renderer.ts";
import { renderOrgTreeView } from "../../../packages/core/src/renderer/org-tree-renderer.ts";
import { renderTeamDependencyGraph } from "../../../packages/core/src/renderer/team-dependency-graph.ts";
import { resolveStyles } from "../../../packages/core/src/resolver/style-resolver.ts";
import type { ResolvedStyles } from "../../../packages/core/src/types/style.ts";
import {
  extractModelDeployView,
  type DeployViewSlice,
} from "../../../packages/core/src/view/deploy-view-extract.ts";
import { extractOrgView } from "../../../packages/core/src/view/org-view-extract.ts";

const listed = <T>(count: number, make: (i: number) => T) =>
  Array.from({ length: count }, (_, i) => make(i));

function parsed(krs: string) {
  const { value, diagnostics } = Parser.parse(krs);
  const error = diagnostics.find((d) => d.severity === "error");
  if (error) throw new Error(`${error.code}: ${krs}`);
  return value;
}

function deploy(
  krs: string,
  options?: Parameters<typeof renderDeploy>[3],
  change?: (slice: DeployViewSlice) => void,
) {
  const file = parsed(krs);
  const slice = extractModelDeployView(file);
  const units = [
    ...slice.containers.flatMap((c) => c.units),
    ...slice.unclassifiedUnits,
  ];
  const { sheets } = buildStyles("shape", "", undefined, undefined, []);
  const top = [...file.services, ...file.domains];
  const styles = resolveStyles(file.systems, sheets, units, undefined, top);
  change?.(slice);
  renderDeploy(slice, styles, "shape", options);
}

/** `count` services, each realized by one unit, or all units by the first of `services`. */
const units = (
  count: number,
  label: (i: number) => string,
  services = count,
  kind = "oci",
) =>
  `system S {\n${listed(Math.max(services, 1), (i) => `service s${i} {}`).join("\n")}\n}\n` +
  `deploy D {\n${listed(count, (i) => {
    const realizes = services === 0 ? "" : `realizes s${i % services}`;
    return `${kind} u${i} { label "${label(i)}" ${realizes} }`;
  }).join("\n")}\n}`;

export function drawDeploys(): void {
  const wide = (letters: number) => (i: number) =>
    `${"x".repeat(letters - 2)}${10 + i}`;
  for (const count of [2, 3, 4, 5]) {
    for (let letters = 12; letters < 60; letters++) {
      deploy(units(count, () => "x".repeat(letters)));
      deploy(units(count + 2, () => "x".repeat(letters), 1));
    }
  }
  for (const count of [4, 5, 6, 9, 12, 26, 30]) {
    for (const letters of [3, 16, 30, 60, 90]) {
      deploy(units(count, wide(letters), 1));
      deploy(units(count, wide(letters), 0));
      deploy(units(count, wide(letters), count, "job"));
    }
  }
  const one = units(1, () => "u");
  deploy(
    'system S { service s {} }\ndeploy D { store a { type "T" image "I" realizes s } }',
  );
  deploy(
    'system S { service s {} }\ndeploy D { store a { type "T" runtime "" realizes s } }',
  );
  deploy(
    'system S { service s {} }\ndeploy D { store a { runtime "" realizes s } }',
  );
  const unnamed = {
    emptyLabels: { deployJobBand: "", deployUnclassified: "", deployTitle: "" },
  };
  deploy(
    units(2, () => "u", 2, "job"),
    unnamed,
  );
  deploy(
    units(2, () => "u", 0),
    unnamed,
  );
  deploy("deploy D {}", unnamed);
  // Two containers of one node, and an edge to it.
  deploy(
    units(3, () => "u"),
    undefined,
    ({ containers, ghostEdges }) => {
      containers.push({ ...containers[1]!, units: [] });
      ghostEdges.push(
        { from: "s0", to: "s1", kind: "sync" },
        { from: "s1", to: "s2", kind: "sync" },
      );
    },
  );
  deploy(one, undefined, ({ containers }) =>
    containers.push({ ...containers[0]! }),
  );
  // Two containers without an edge to them, before others that have one.
  deploy(
    units(3, () => "u"),
    undefined,
    ({ containers, ghostEdges }) => {
      containers.unshift({ ...containers[0]!, units: [] });
      ghostEdges.push({ from: "s1", to: "s2", kind: "sync" });
    },
  );
  // An edge to the frame of the jobs.
  deploy(
    `system S { service s {}\nservice t {} }\ndeploy D { oci u { realizes s }\njob j { realizes t } }`,
    undefined,
    ({ ghostEdges }) =>
      ghostEdges.push({ from: "s", to: "__job_band__", kind: "sync" }),
  );
  // Two edges of one pair pull their target further than one does.
  deploy(
    units(4, () => "u"),
    undefined,
    ({ ghostEdges }) => {
      const pairs = [
        ["s0", "s2"],
        ["s1", "s2"],
        ["s0", "s3"],
        ["s0", "s3"],
        ["s1", "s3"],
      ] as const;
      for (const [from, to] of pairs)
        ghostEdges.push({ from, to, kind: "sync" });
    },
  );
  for (const from of ["s0", "s1"]) {
    deploy(
      units(5, () => "u"),
      undefined,
      ({ ghostEdges }) => {
        const pairs = [
          ["s0", "s2"],
          ["s0", "s2"],
          ["s1", "s2"],
          [from, "s3"],
          ["s1", "s4"],
        ] as const;
        for (const [a, b] of pairs)
          ghostEdges.push({ from: a, to: b, kind: "sync" });
      },
    );
  }
}

function organizations(
  krs: string,
  style = "",
  options: Record<string, unknown> = {},
  change?: (styles: ResolvedStyles) => void,
) {
  const file = parsed(krs);
  const [{ id, teams } = { id: "", teams: [] }] = file.organizations;
  const paths = teams.map((team) => [id, team.id]);
  const links = new Map(paths.map((path) => [nodePathRefId(path), "#below"]));
  const drawn = (["shape", "icon"] as const).map((display) => {
    const { sheets } = buildStyles(display, style, undefined, undefined, []);
    const styles = resolveStyles(
      file.systems,
      sheets,
      undefined,
      file.organizations,
    );
    change?.(styles);
    for (const path of [[], ...paths]) {
      const slice = extractOrgView(file.organizations, path);
      renderOrgView(slice, styles, display, links, {
        legends: file.legends,
        ...options,
      });
    }
    return styles;
  });
  const expanded = new Set(teams.map((team) => team.id));
  renderOrgTreeView(file.organizations, expanded, {
    styles: drawn[0],
    ...options,
  });
}

export function drawOrganizations(): void {
  const plain =
    "organization O { team t { owns s\nmember m {} } }\nsystem S { service s {} }";
  const odd = ['a"b', "<&>", "a.b", "a#b", "a\\b"];
  for (const id of odd) {
    const quoted = JSON.stringify(id);
    const krs = `organization O { team ${quoted} { owns s\nmember ${quoted} {} } }\nsystem S { service s {} }`;
    organizations(
      krs,
      'team { badge-icon: "!"; }\nmember { badge-icon: "!"; }',
      {
        edgeDiffState: new Map([
          [ownsEdgeKey(id, "s"), "added"],
          [ownsEdgeKey(id, "S.s"), "added"],
        ]),
      },
    );
  }
  organizations(
    plain,
    'team { badge-label: "Old"; }\nmember { badge-label: "Old"; }',
  );
  organizations(
    plain,
    'team { badge-icon: "<&"; }\nmember { badge-icon: "<&"; }',
  );
  organizations(
    plain,
    "edge { stroke-width: 4px; }\nedge { border-width: 4px; }",
  );
  organizations(
    plain,
    'team { badge-icon: "!"; }\nmember { badge-icon: "!"; }',
    {},
    (styles) => {
      for (const byNode of [styles.nodes, styles.nodesByPath]) {
        for (const style of byNode.values()) style.badgeColor = "";
      }
    },
  );
  const birds = "🐦".repeat(30);
  organizations(
    `organization O { team t { member m { description "${birds}" } } }`,
  );
  organizations(
    `${plain}\nlegend org "L" { swatch #FF8800 "s"\nref team "t" }`,
  );
  for (const orgNoTeams of ["", "none <&>"]) {
    renderOrgTreeView([], new Set(), { emptyStateLabels: { orgNoTeams } });
  }
}

type Report = Parameters<typeof renderTeamDependencyGraph>[0];

export function drawTeamGraphs(): void {
  const none = {
    teams: [],
    dependencies: [],
    unowned: [],
    overlaps: [],
  } as unknown as Report;
  const some = {
    ...none,
    teams: [{ id: "a", path: "O.a" }],
    unowned: [1],
    overlaps: [1, 2],
  } as unknown as Report;
  for (const label of ["", "none <&>", "x".repeat(90)]) {
    renderTeamDependencyGraph(none, {
      emptyStateLabels: { orgNoTeams: label },
    });
    renderTeamDependencyGraph(some, {
      emptyStateLabels: { teamDependencyOverlap: label },
    });
  }
  renderTeamDependencyGraph(some, {
    emptyStateLabels: { teamDependencyOverlap: "{count} {count} $&" },
  });
}

type Matrix = Parameters<typeof renderMatrixAsSvg>[0];

export function drawMatrices(): void {
  // The ends of each range of wide characters, and what lies beside them.
  const codes = [
    ...[
      0x1100, 0x115f, 0x1160, 0x2e7f, 0x2e80, 0xa000, 0xa4cf, 0xa4d0, 0xac00,
      0xd7a3, 0xd7a4,
    ],
    ...[
      0xf8ff, 0xf900, 0xfaff, 0xfb00, 0xfe30, 0xfe4f, 0xfe50, 0xff00, 0xff60,
      0xff61, 0xffe0,
    ],
    ...[0xffe6, 0xffe7, 0x1ffff, 0x20000, 0x3ffff, 0x40000],
  ];
  for (const code of codes) {
    const label = String.fromCodePoint(code).repeat(40);
    // A cell that is written to and says nothing else, in a row and a column without totals.
    const cell = {
      recognized: new Set(),
      hasUnknown: false,
      unknownVerbs: [],
      declared: false,
    };
    const matrix = {
      rows: [{ usecaseId: "u", label }],
      columns: [{ resourceId: "r", label, external: false }],
      cells: new Map([["u::r", { ...cell, isWrite: true }]]),
      rowTotals: new Map(),
      columnTotals: new Map(),
      omitted: { rows: 0, columns: 1 },
    } as unknown as Matrix;
    renderMatrixAsSvg(matrix);
    renderMatrixAsSvg(matrix, { showTotals: undefined });
  }
}
