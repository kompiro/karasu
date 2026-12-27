import { teamKey } from "../types/group-key.js";
import { describe, it, expect } from "vitest";
import { compile, compileSystemDiff, InMemoryFileSystemProvider } from "../index.js";
import type { SystemCompileResult } from "../index.js";
import * as ast from "../types/ast.js";
import {
  DEPLOY_AFFORDANCE_KIND_SET,
  OWNABLE_LOGICAL_KINDS,
  OWNS_TARGET_KINDS,
  OWNS_TARGET_KIND_SET,
} from "../types/ast.js";
import { Parser } from "../parser/parser.js";
import { extractView } from "../view/view-extract.js";
import { layout } from "./layout.js";
import { buildTeamLabelIndex } from "./group-labels.js";

/**
 * Issue #2157: the card affordances that surface a *resolved* relation used to
 * gate on an inline `service | domain` check, so a `client` silently lost its
 * owner chip and its deploy button even though `owns` / `realizes` resolved.
 * These tests enumerate the kinds behaviorally, so adding a kind to the spec
 * without lighting up every surface fails here rather than in a bug report.
 */

const system = (body: string): string => `system S {\n${body}\n}`;

/** One minimal model per ownable kind, each declaring a node with id `X`. */
const OWNED_NODE_BY_KIND: Record<string, string> = {
  service: system(`  service X { label "X" }`),
  // Declared directly under the system so the root view draws its card (a
  // domain nested in a service only appears in that service's drill-down).
  domain: system(`  domain X { label "X" }`),
  client: system(`  client X [web] { label "X" }`),
};

/** One minimal model per deploy-affordance kind, each declaring a node with id `X`. */
const DEPLOYED_NODE_BY_KIND: Record<string, string> = {
  service: system(`  service X { label "X" }`),
  domain: system(`  domain X { label "X" }`),
  client: system(`  client X [web] { label "X" }`),
};

function compileSystem(krs: string, nodeControls = false): SystemCompileResult {
  // The deploy button is live-viewer chrome (#2420), so the cases that assert
  // on it compile the way the app and the VS Code webview do.
  const result = compile(krs, { nodeControls });
  if (result.diagramType !== "system") throw new Error("expected a system compile result");
  return result;
}

/**
 * Every kind set `types/ast.ts` exports, as its type sees them. The shared kind
 * gates live there (TPL-2157), so a new one is a new key here.
 */
type KindSetName = {
  [K in keyof typeof ast]: (typeof ast)[K] extends ReadonlySet<string> ? K : never;
}[keyof typeof ast];

/**
 * What each exported kind set decides. A set that gates what a card presents
 * maps to its per-kind model table, which the describes below iterate; any
 * other set says why it has none. Satisfying `Record<KindSetName, …>` makes a
 * new set in `ast.ts` fail typecheck until it is placed here, so a new card
 * gate cannot land without a table its kinds are checked against.
 */
const KIND_SET_ROLE = {
  OWNABLE_KIND_SET: OWNED_NODE_BY_KIND,
  DEPLOY_AFFORDANCE_KIND_SET: DEPLOYED_NODE_BY_KIND,
  INFRA_KIND_SET: "a kind group (what an infra block is), not a gate on what a card shows",
  OWNS_TARGET_KIND_SET: "resolution of `owns`, iterated by the #2408 describe below",
  REALIZES_TARGET_KIND_SET: "resolution of `realizes`, the same list as OWNS_TARGET_KINDS",
} satisfies Record<KindSetName, Record<string, string> | string>;

describe("every card gate has a model per kind (#2157)", () => {
  const exported = new Map<string, unknown>(Object.entries(ast));

  it.each(Object.entries(KIND_SET_ROLE).filter(([, role]) => typeof role !== "string"))(
    "%s has a model for exactly its kinds",
    (name, models) => {
      const kinds = exported.get(name) as ReadonlySet<string>;
      expect(Object.keys(models).sort()).toEqual([...kinds].sort());
    },
  );
});

describe("owner chip covers every ownable kind (#2157)", () => {
  it("has a model for exactly the kinds in OWNABLE_LOGICAL_KINDS", () => {
    // Drift guard: a kind added to the constant must gain a case below, so the
    // per-kind assertions can never silently stop covering the declared set.
    expect(Object.keys(OWNED_NODE_BY_KIND).sort()).toEqual([...OWNABLE_LOGICAL_KINDS].sort());
  });

  it.each([...OWNABLE_LOGICAL_KINDS])("renders the owner chip on an owned %s", (kind) => {
    const result = compileSystem(
      `${OWNED_NODE_BY_KIND[kind]}\norganization O { team T { label "Team T" owns X } }`,
    );

    expect(result.warnings.filter((w) => w.kind === "invalid-owns")).toHaveLength(0);
    // Button identity is the team id; the chip text is the declared label.
    expect(result.svg).toContain('data-team-button="T"');
    expect(result.svg).toContain('data-meta-glyph="team"');
    expect(result.svg).toContain(">Team T</text>");
    expect(result.nodeMetadata.get("X")?.team).toBe("T");
    expect(result.nodeMetadata.get("X")?.teamLabel).toBe("Team T");
  });

  it("draws no chip for a kind outside the ownable set", () => {
    const result = compileSystem(
      `${system(`  user U { label "U" }\n  service X { label "X" }`)}\norganization O { team T { owns X } }`,
    );
    // The service's own chip is present; the user card has no team markers.
    const userCard = result.svg.slice(result.svg.indexOf('data-node-id="U"'));
    expect(userCard.slice(0, userCard.indexOf("</g>"))).not.toContain("data-team-button");
    expect(result.nodeMetadata.get("U")?.team).toBeUndefined();
  });
});

/**
 * Issue #2408: resolution accepts a wider set of kinds than presentation draws.
 * The `ast.ts` comment used to claim the two listed the same kinds, and nothing
 * checked it — so `owns <database>` resolved for the existence check while
 * `invalid-owns` still rejected the kind. These tests pin the two sets and the
 * relationship between them, so the next kind added to either fails here.
 */
describe("owns resolution accepts every OWNS_TARGET_KINDS kind (#2408)", () => {
  /** One model per resolution kind, each declaring an ownable node with id `X`. */
  const OWNS_TARGET_BY_KIND: Record<string, string> = {
    service: system(`  service X { label "X" }`),
    domain: system(`  domain X { label "X" }`),
    client: system(`  client X [web] { label "X" }`),
    database: system(`  database X { table t }`),
    // A queue leaf is declared with the `queue` keyword nested in a `queue`
    // block, and a storage leaf with `bucket`; both take a body.
    queue: system(`  queue X { queue Msg { label "Msg" } }`),
    storage: system(`  storage X { bucket B { label "B" } }`),
  };

  it("has a model for exactly the kinds in OWNS_TARGET_KINDS", () => {
    expect(Object.keys(OWNS_TARGET_BY_KIND).sort()).toEqual([...OWNS_TARGET_KINDS].sort());
  });

  it("declares presentation as a subset of resolution", () => {
    // The chip can only ever be drawn for something `owns` resolves. The reverse
    // does not hold: infra resolves but draws no chip (asserted below).
    for (const kind of OWNABLE_LOGICAL_KINDS) {
      expect(OWNS_TARGET_KIND_SET.has(kind)).toBe(true);
    }
  });

  it.each([...OWNS_TARGET_KINDS])("resolves owns against a %s with no warning", (kind) => {
    const result = compileSystem(
      `${OWNS_TARGET_BY_KIND[kind]}\norganization O { team T { label "Team T" owns X } }`,
    );

    expect(result.warnings.filter((w) => w.kind === "invalid-owns")).toHaveLength(0);
    expect(result.diagnostics.filter((d) => d.code === "owns-target-not-found")).toHaveLength(0);
  });

  it("still rejects an infra leaf as an owns target", () => {
    // A `table` exists, so the existence check accepts its id; rejecting it as
    // an owns target is `invalid-owns`' job, and that split is the reason the
    // leaf kinds are absent from OWNS_TARGET_KINDS.
    const result = compileSystem(
      `${system(`  database Db { table users }`)}\norganization O { team T { owns users } }`,
    );

    const invalid = result.warnings.filter((w) => w.kind === "invalid-owns");
    expect(invalid).toHaveLength(1);
    expect(invalid[0].params).toMatchObject({ ownedId: "users" });
    expect(result.diagnostics.filter((d) => d.code === "owns-target-not-found")).toHaveLength(0);
  });

  it("draws no team chip on an owned infra block", () => {
    // Deliberate exclusion with the same rationale as the deploy button above:
    // it dates from when the chip did not fit a stretched cylinder / cloud. What
    // the exclusion does NOT do is hide the ownership — see the Group-by-team case below, where the
    // same node sits inside its team's frame.
    const result = compileSystem(
      `${system(`  service Api { label "Api" }\n  database Db { label "Db" }`)}
organization O { team T { owns Db owns Api } }`,
    );

    expect(result.warnings.filter((w) => w.kind === "invalid-owns")).toHaveLength(0);
    // The chip is keyed by team id, so scope the assertion to each card.
    const card = (id: string): string => {
      const start = result.svg.indexOf(`data-node-id="${id}"`);
      return result.svg.slice(start, result.svg.indexOf("</g></g>", start));
    };
    expect(card("Api")).toContain('data-team-button="T"');
    expect(card("Db")).not.toContain("data-team-button");
    expect(result.nodeMetadata.get("Api")?.team).toBe("T");
    expect(result.nodeMetadata.get("Db")?.team).toBeUndefined();
  });

  it("still frames an owned infra block under Group by: team", () => {
    // The card gate is not a system-view gate: frame membership comes from the
    // ungated `ownerIndex` (grouping is id-based — ADR-1858), so the ownership
    // does read here even though the database carries no chip. Pinning it stops
    // the chip exclusion from being mistaken for "infra ownership shows nowhere",
    // and would catch a future kind filter added to the grouping axis.
    const src = `${system(`  service Api { label "Api" }\n  database Db { label "Db" }`)}
organization O { team T { label "Team T" owns Db owns Api } }`;
    const parsed = Parser.parse(src).value;
    const laid = layout(extractView(parsed.systems, ["S"]), {
      ownerIndex: parsed.ownerTeamKeys,
      teamLabels: buildTeamLabelIndex(parsed),
      groupBy: "team",
    });

    const frame = [...laid.containers.values()].find(
      (c) => c.groupId === teamKey(["O", "T"]) && c.group,
    );
    expect(frame).toBeDefined();
    for (const id of ["Api", "Db"]) {
      const node = laid.nodes.get(id);
      expect(node).toBeDefined();
      expect(node!.x).toBeGreaterThanOrEqual(frame!.x);
      expect(node!.y).toBeGreaterThanOrEqual(frame!.y);
      expect(node!.x + node!.width).toBeLessThanOrEqual(frame!.x + frame!.width);
      expect(node!.y + node!.height).toBeLessThanOrEqual(frame!.y + frame!.height);
    }
  });
});

describe("deploy affordance covers every deploy-affordance kind (#2157)", () => {
  it("has a model for exactly the kinds in DEPLOY_AFFORDANCE_KIND_SET", () => {
    // Drift guard, as for the owner chip: the cases below iterate the constant,
    // so a kind added to it without a model fails here instead of being skipped.
    expect(Object.keys(DEPLOYED_NODE_BY_KIND).sort()).toEqual(
      [...DEPLOY_AFFORDANCE_KIND_SET].sort(),
    );
  });

  it.each([...DEPLOY_AFFORDANCE_KIND_SET])("renders the deploy button on a realized %s", (kind) => {
    const result = compileSystem(
      `${DEPLOYED_NODE_BY_KIND[kind]}\ndeploy "prod" {\n  assets Bundle { realizes X }\n}`,
      true,
    );

    expect(result.warnings.filter((w) => w.kind === "unresolved-realizes")).toHaveLength(0);
    expect(result.svg).toContain('data-deploy-button="X"');
    expect(result.nodeMetadata.get("X")?.hasDeployContainer).toBe(true);
  });

  it("draws the info button on the deploy view too, not just the system view", () => {
    // The deploy view renders through `renderDeploy`, a separate call site from
    // the system view's — one that forgot to forward `nodeControls` at first,
    // which took the ⓘ off every deploy card in the app and the VS Code panel.
    const krs = `${system(`  service Api { label "Api" }`)}
deploy "prod" {
  oci ApiBox { label "Api box" image "api:1" realizes Api }
}`;
    // Deploy layout keys a unit as `<container>::<unit>` (#1666), so match the
    // attribute rather than the bare id.
    const result = compile(krs, { diagramType: "deploy", nodeControls: true });
    expect(result.svg).toMatch(/data-info-button="[^"]*ApiBox"/);
    expect(compile(krs, { diagramType: "deploy" }).svg).not.toContain("data-info-button");
  });

  it("leaves an infra block without a deploy button even when a unit realizes it", () => {
    // Deliberate exclusion, not an oversight: infra blocks are valid `realizes`
    // targets (ADR-1632), but the button dates from when they were drawn as a
    // cylinder / cloud, whose corner it did not fit. Whether to widen
    // `DEPLOY_AFFORDANCE_KIND_SET` now that they are cards (#4376) is open.
    const result = compileSystem(
      `${system(`  service Api { label "Api" }`)}
database SharedDb { label "Db" }
deploy "prod" {
  store DbUnit { realizes SharedDb }
  oci ApiBox { realizes Api }
}`,
      true,
    );

    expect(result.warnings.filter((w) => w.kind === "unresolved-realizes")).toHaveLength(0);
    expect(result.svg).toContain('data-deploy-button="Api"');
    expect(result.svg).not.toContain('data-deploy-button="SharedDb"');
    expect(result.nodeMetadata.get("SharedDb")?.hasDeployContainer).toBeUndefined();
  });
});

describe("owner chip text (#2157)", () => {
  it("falls back to the team id when the team declares no label", () => {
    const result = compileSystem(
      `${system(`  client X [web] { label "X" }`)}\norganization O { team PlatformTeam { owns X } }`,
    );
    expect(result.svg).toContain('data-team-button="PlatformTeam"');
    expect(result.svg).toContain(">PlatformTeam</text>");
    expect(result.nodeMetadata.get("X")?.teamLabel).toBeUndefined();
  });

  it("elides a long label but keeps the full id on the button", () => {
    const result = compileSystem(
      `${system(`  client X [web] { label "X" }`)}\norganization O { team T { label "Customer Experience Platform" owns X } }`,
    );
    expect(result.svg).toContain('data-team-button="T"');
    // 15 graphemes, then the ellipsis — the same budget `measureNode` reserves.
    expect(result.svg).toContain(">Customer Experi…</text>");
  });
});

/** Compiles a before/after pair into the compare (diff) system view. */
async function diffSvg(before: string, after: string): Promise<string> {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/before.krs", before);
  await fs.writeFile("/after.krs", after);
  const result = await compileSystemDiff({
    beforeEntryPath: "/before.krs",
    afterEntryPath: "/after.krs",
    fs,
  });
  return result.svg;
}

describe("owner chip label in the diff view (#2157)", () => {
  const CLIENT = system(`  client X [web] { label "X" }`);

  it("falls back to the id when a surviving team's label is deleted", async () => {
    // The #1886 stale-state guard applied to the owner-chip label space: the
    // team still exists and still owns X, so a deleted label must fall back to
    // the id rather than resurrect the before-side label.
    const svg = await diffSvg(
      `${CLIENT}\norganization O { team T { label "Old Name" owns X } }`,
      `${CLIENT}\norganization O { team T { owns X } }`,
    );
    expect(svg).not.toContain("Old Name");
    expect(svg).toContain(">T</text>");
  });

  it("keeps the before label for a team the after model no longer declares", async () => {
    // The node is `removed` along with its team, so its chip should still name
    // the former owner instead of degrading to the bare id.
    const svg = await diffSvg(
      `${CLIENT}\norganization O { team T { label "Old Name" owns X } }`,
      system(`  service Other { label "Other" }`),
    );
    expect(svg).toContain(">Old Name</text>");
  });
});

/** Lays out the root system view of `krs`, with team labels wired as in compile. */
function layoutRoot(krs: string): ReturnType<typeof layout> {
  const parsed = Parser.parse(krs);
  return layout(extractView(parsed.value.systems, []), {
    ownerIndex: parsed.value.ownerTeamKeys,
    teamLabels: buildTeamLabelIndex(parsed.value),
  });
}

describe("owner chip is measured, not just drawn (#2157)", () => {
  const CLIENT = system(`  client X [web] { label "X" }`);

  it("reserves a meta row on the owned client's card", () => {
    const unowned = layoutRoot(CLIENT).nodes.get("X")!;
    const owned = layoutRoot(`${CLIENT}\norganization O { team T { owns X } }`).nodes.get("X")!;
    expect(owned.height).toBeGreaterThan(unowned.height);
  });

  it("widens the card for a long team label the chip will draw", () => {
    const shortLabel = layoutRoot(
      `${CLIENT}\norganization O { team T { label "T" owns X } }`,
    ).nodes.get("X")!;
    const longLabel = layoutRoot(
      `${CLIENT}\norganization O { team T { label "Customer Experience" owns X } }`,
    ).nodes.get("X")!;
    expect(longLabel.width).toBeGreaterThan(shortLabel.width);
  });
});
