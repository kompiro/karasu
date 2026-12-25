import { beforeAll, describe, expect, it } from "vitest";
import {
  anchorId,
  buildOrgAnchorIndex,
  modelAnchorIds,
  orgAnchorId,
  Parser,
  sanitizeId,
} from "@karasu-tools/core";
import type { KrsFile } from "@karasu-tools/core";
// The static bundle as `karasu render` draws a resolved model, and every shipped
// example as one (the corpus core's guards walk).
import {
  buildAllViewsSvg,
  bundleSingleLevelViews,
} from "../../core/src/renderer/drill-down-svg.js";
import {
  loadExampleCorpus,
  type ExampleEntry,
} from "../../core/src/renderer/fixtures/example-corpus.js";
import { forEachTeam } from "../../core/src/types/group-key.js";
import type { HighlightAttribute } from "./state/app-reducer.js";
import { buildHash } from "./hooks/history-hash.js";

/**
 * Deep-link anchors over every shipped example (TPL-1827, docs/spec/permalink.md).
 *
 * The static all-views bundle is drawn for every example and for a fixture whose
 * ids need `sanitizeId` and whose labels differ from its ids. Two properties are
 * checked on what comes out, however the producer spelled it:
 *
 * - **one grammar.** Every `id="krs-…"` the bundle emits is `anchorId(view, id)`
 *   for an `id` the model declares (or the view's `root`), or, for a team,
 *   `orgAnchorId(organization, team)` (#4241); and every
 *   `href="#krs-…"` lands on one of them. A producer that writes `krs-<view>-<id>`
 *   without sanitizing, or keys a level by its label, goes red.
 * - **identity is the id.** Relabelling every element leaves every anchor, every
 *   link and every attribute the SPA matches a restored highlight or drill
 *   against unchanged.
 * - **one fragment on both surfaces.** For every element anchor, the SPA's
 *   `buildHash` for the same view and id returns `#` and that anchor.
 *
 * A new example joins the day it is added; the last test checks the corpus still
 * has the shapes these properties are about.
 */

/** Element-anchor view tokens (`docs/spec/permalink.md` "Anchor grammar"). */
const ANCHOR_VIEWS = ["system", "deploy", "org", "entity"] as const;

/**
 * How the SPA writes the hash for the level a static anchor names: the
 * `buildHash` call for the same view, with a drill path to that id (see
 * `spaPath`; `[]` at the root). A `Record` over `ANCHOR_VIEWS`, and a static
 * anchor outside those views is a stray above, so a new anchor view does not
 * compile until it says how the SPA writes it.
 *
 * This checks the build direction only: the static anchor and the hash the app
 * builds agree. It does not show that the app restores the level from that
 * hash; core's `anchor-ids.test.ts` checks the way back from anchor to id.
 *
 * `deploy` is `null`, not compared. The SPA's deploy view is the single-level
 * tab `#krs-deploy`, which docs/spec/permalink.md documents as outside the
 * `anchorId` grammar. The static bundle's deploy level is `#krs-deploy-root`,
 * which the SPA's `parseHash` does not read, so a static deploy anchor does not
 * open the deploy view in the app. The maintainer decided to document this in
 * docs/spec/permalink.md, in a PR of its own (#4190).
 */
const SPA_HASH = {
  system: (path) => buildHash("system", path),
  entity: (path) => buildHash("system", path, { entityView: true }),
  org: (path) => buildHash("org", path),
  deploy: null,
} satisfies Record<(typeof ANCHOR_VIEWS)[number], ((path: string[]) => string) | null>;

/**
 * Every attribute the SPA matches a hash's `:<highlight>` against. A `Record`
 * over the app's union, so a new one does not compile until it is listed and
 * checked here.
 */
const HIGHLIGHT_ATTRIBUTES = {
  "data-node-id": true,
  "data-realized-node-id": true,
} satisfies Record<HighlightAttribute, true>;

/**
 * Every attribute the SPA restores a deep link against: the highlight
 * attributes above, and the path a drilled card carries for the drill
 * (`data-node-path`, TPL-3113).
 */
const IDENTITY_ATTRIBUTES = [...Object.keys(HIGHLIGHT_ATTRIBUTES), "data-node-path"];

/**
 * Ids that need sanitizing, labels that differ from ids, and every anchor view
 * in one model, so the corpus has these shapes even if no example does.
 */
const FIXTURE = `
system "shop.v2" {
  label "Shop"
  service "order/svc" {
    label "Order Service"
    domain "ord.core" {
      label "Ordering"
      usecase Place {}
      entity Order {
        Order -> Line "has"
      }
      entity Line {}
    }
  }
  service "受付" {
    label "Reception"
    domain "編集" {
      label "Editing"
      usecase Draft {}
    }
    domain "公開" {
      label "Publishing"
      usecase Publish {}
    }
  }
  service Pay { label "Payment" }
  "order/svc" -> Pay "charges"
}
organization Acme {
  team "team.a" {
    label "Team A"
    owns "order/svc"
    team "team.b" { label "Team B" }
  }
}
deploy Prod {
  oci "web" { realizes "order/svc" }
}
`;

interface Drawn {
  name: string;
  krsFile: KrsFile;
  /**
   * The ids each anchor view may address, per `docs/spec/permalink.md`. A
   * team's own anchor also names its organization: see `teamPaths`.
   */
  ids: Record<(typeof ANCHOR_VIEWS)[number], Set<string>>;
  svg: string;
  /** Draw a (relabelled) copy of the model the same way. */
  redraw: (krsFile: KrsFile) => string;
}

function bundle(krsFile: KrsFile, entry?: ExampleEntry): string {
  return buildAllViewsSvg(
    krsFile,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    entry?.styleSheets,
  ).svg;
}

/**
 * The diff output's bundle (#650), the other producer of whole-view anchors. It
 * wraps one pre-rendered level per view, which carries no anchor of its own (as
 * the per-view diff SVGs `compile-diff.ts` hands it do not), so every anchor
 * and tab link in the result is the bundle's.
 */
function diffBundle(): string {
  const level =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10"><rect width="10" height="10"/></svg>';
  return bundleSingleLevelViews({ system: level, deploy: level, org: level }) ?? "";
}

/**
 * The ids each view may address. An org anchor names a team (or the root), a
 * deploy anchor only its single root level, and a system or entity anchor a
 * logical node, so an anchor in the wrong view's grammar goes red too.
 */
function idsPerView(krsFile: KrsFile): Drawn["ids"] {
  const { organizations, deploys, ...logical } = krsFile;
  void deploys;
  const system = declaredIds(logical);
  return {
    system,
    entity: system,
    org: declaredIds(organizations),
    deploy: new Set<string>(),
  };
}

function draw(name: string, krsFile: KrsFile, redraw: (k: KrsFile) => string): Drawn {
  return { name, krsFile, ids: idsPerView(krsFile), svg: redraw(krsFile), redraw };
}

/** Every `id` string the model declares, at any depth. */
function declaredIds(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) declaredIds(item, out);
  } else if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (key === "id" && typeof child === "string") out.add(child);
      else declaredIds(child, out);
    }
  }
  return out;
}

/** Give every labelled element a label that is not its old one. */
function relabel(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) relabel(item);
  } else if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const [key, child] of Object.entries(record)) {
      if (key === "label" && typeof child === "string") record[key] = `Relabelled ${child} x`;
      else relabel(child);
    }
  }
}

/** Every team's path, organization first. */
function teamPaths(krsFile: KrsFile): string[][] {
  const paths: string[][] = [];
  forEachTeam(krsFile.organizations, (_team, path) => paths.push(path));
  return paths;
}

const teamAnchor = (path: string[]) => orgAnchorId(path[0], path[path.length - 1]);

/**
 * A drill path to `id` in `view`, to build the hash with. For system and entity
 * levels it is the path in `nodePathIndex` when the id is there (that index
 * walks services, domains and clients, plus top-level infra: `INDEXED_KINDS` in
 * `parser/reference-validation.ts`), and otherwise the path down the model to
 * the node, which is how a usecase level gets one. Only the last segment reaches the hash, so the path is for checking that
 * `buildHash` takes that segment. Fails loud when the model has no path for an
 * id the bundle drew a level for.
 */
function spaPath(krsFile: KrsFile, id: string): string[] {
  const path = krsFile.nodePathIndex.get(id) ?? logicalPath(krsFile, id);
  if (path === undefined) throw new Error(`no path for ${id}`);
  return path;
}

type Tree = { id: string; children?: Tree[] };

/** The first path from a top-level logical node down to `id`. */
function logicalPath(krsFile: KrsFile, id: string): string[] | undefined {
  const roots = [
    ...krsFile.systems,
    ...krsFile.services,
    ...krsFile.domains,
    ...krsFile.clients,
  ] as Tree[];
  for (const root of roots) {
    const found = pathTo(root, id, []);
    if (found) return found;
  }
  return undefined;
}

function pathTo(node: Tree, id: string, above: string[]): string[] | undefined {
  const path = [...above, node.id];
  if (node.id === id) return path;
  for (const child of node.children ?? []) {
    const found = pathTo(child, id, path);
    if (found) return found;
  }
  return undefined;
}

function matches(svg: string, pattern: RegExp): string[] {
  return [...svg.matchAll(pattern)].map((m) => m[1]);
}

const anchorsOf = (svg: string) => matches(svg, /\sid="(krs-[^"]*)"/g);
const linksOf = (svg: string) => matches(svg, /\shref="#(krs-[^"]*)"/g);
const attributeValues = (svg: string, attribute: string) =>
  matches(svg, new RegExp(`\\s${attribute}="([^"]*)"`, "g")).sort();

const drawn: Drawn[] = [];

beforeAll(async () => {
  for (const entry of await loadExampleCorpus()) {
    drawn.push(draw(entry.name, entry.krsFile, (k) => bundle(k, entry)));
  }
  const fixture = Parser.parse(FIXTURE).value;
  drawn.push(draw("fixture", fixture, (k) => bundle(k)));
  drawn.push(draw("fixture (diff bundle)", fixture, () => diffBundle()));
}, 120_000);

describe("every static bundle", () => {
  it("emits only anchors in the anchorId grammar, for a declared id", () => {
    const strays = drawn.flatMap(({ name, krsFile, ids, svg }) => {
      const allowed = new Set([
        ...ANCHOR_VIEWS.flatMap((view) => [...ids[view], "root"].map((id) => anchorId(view, id))),
        ...teamPaths(krsFile).map(teamAnchor),
      ]);
      return anchorsOf(svg)
        .filter((anchor) => !allowed.has(anchor))
        .map((anchor) => `${name}: ${anchor}`);
    });
    expect(strays).toEqual([]);
  });

  // One fragment opens one level, so a repeated anchor opens another node's (#4138).
  it("emits no anchor twice", () => {
    const repeated = drawn.flatMap(({ name, svg }) => {
      const anchors = anchorsOf(svg);
      return anchors
        .filter((anchor, i) => anchors.indexOf(anchor) !== i)
        .map((anchor) => `${name}: ${anchor}`);
    });
    expect(repeated).toEqual([]);
  });

  it("links only to anchors it emits", () => {
    const dangling = drawn.flatMap(({ name, svg }) => {
      const anchors = new Set(anchorsOf(svg));
      return linksOf(svg)
        .filter((link) => !anchors.has(link))
        .map((link) => `${name}: #${link}`);
    });
    expect(dangling).toEqual([]);
  });

  // TPL-1827: the same target gives the same fragment on both surfaces, in the
  // build direction. Every element anchor the bundle emits is looked up by its
  // view and id, and the hash `buildHash` writes for that view and a drill path
  // to that id has to be exactly `#` and that anchor. Restoring a level from the
  // hash is not checked here.
  it("emits for every element anchor the fragment the SPA builds for the same view and id", () => {
    const compared = new Set<string>();
    const differ = drawn.flatMap(({ name, krsFile, ids, svg }) => {
      const anchors = new Set(anchorsOf(svg));
      return ANCHOR_VIEWS.flatMap((view) => {
        const spa = SPA_HASH[view];
        if (spa === null) return [];
        const targets: [string, () => string[]][] =
          view === "org"
            ? teamPaths(krsFile).map((path) => [teamAnchor(path), () => path])
            : [...ids[view]].map((id) => [anchorId(view, id), () => spaPath(krsFile, id)]);
        targets.push([anchorId(view, "root"), () => []]);
        return targets.flatMap(([anchor, pathOf]) => {
          if (!anchors.has(anchor)) return [];
          compared.add(view);
          const hash = spa(pathOf());
          return hash === `#${anchor}` ? [] : [`${name}: ${view}: #${anchor} vs ${hash}`];
        });
      });
    });
    expect(differ).toEqual([]);
    // Every view the SPA addresses was compared on some anchor (the corpus test
    // below makes sure a sanitized id is among each view's).
    const uncompared = ANCHOR_VIEWS.filter(
      (view) => SPA_HASH[view] !== null && !compared.has(view),
    );
    expect(uncompared).toEqual([]);
  });

  // #4241: the older `#krs-org-<team>` is an element inside the level it opens.
  // The app opens the same team for it: the one whose own hash is that level's.
  it("holds each older org anchor in the level of the team the SPA opens for it", () => {
    let checked = 0;
    const differ = drawn.flatMap(({ name, krsFile, svg }) => {
      const index = buildOrgAnchorIndex(krsFile.organizations, modelAnchorIds(krsFile).org);
      const older =
        /<g id="(krs-org-[^"]+)" class="krs-view"><g id="krs-org-([^"]+)" class="krs-anchor">/g;
      return [...svg.matchAll(older)].flatMap(([, level, segment]) => {
        // Two ids that share the older form open the top level in the app.
        const path = index.get(segment) ?? [];
        if (path.length === 0) return [];
        checked++;
        const hash = buildHash("org", path);
        return hash === `#${level}` ? [] : [`${name}: ${segment}: #${level} vs ${hash}`];
      });
    });
    expect(differ).toEqual([]);
    expect(checked).toBeGreaterThan(0);
  });

  it("keeps every anchor, link and identity attribute when every label changes", () => {
    const changed = drawn.flatMap(({ name, krsFile, svg, redraw }) => {
      const relabelled = structuredClone(krsFile);
      relabel(relabelled);
      const after = redraw(relabelled);
      const facets: [string, (s: string) => string[]][] = [
        ["anchors", anchorsOf],
        ["links", linksOf],
        ...IDENTITY_ATTRIBUTES.map(
          (attribute) =>
            [attribute, (s: string) => attributeValues(s, attribute)] as [
              string,
              (s: string) => string[],
            ],
        ),
      ];
      return facets
        .filter(([, read]) => JSON.stringify(read(svg)) !== JSON.stringify(read(after)))
        .map(([facet]) => `${name}: ${facet}`);
    });
    expect(changed).toEqual([]);
  });
});

describe("the corpus", () => {
  it("has the shapes the properties above are about", () => {
    const anchors = drawn.flatMap(({ svg }) => anchorsOf(svg));
    // Every anchor view has a level somewhere.
    for (const view of ANCHOR_VIEWS) {
      expect(anchors.some((a) => a.startsWith(`krs-${view}-`))).toBe(true);
    }
    // A level for an id sanitizeId rewrites, in each drilled view.
    for (const view of ["system", "entity", "org"] as const) {
      const sanitized = drawn.some(({ ids, svg }) =>
        [...ids[view]].some(
          (id) => sanitizeId(id) !== id && anchorsOf(svg).includes(anchorId(view, id)),
        ),
      );
      expect(sanitized).toBe(true);
    }
    // Levels for non-ASCII ids of one length, which once shared an anchor.
    for (const id of ["編集", "公開"]) expect(anchors).toContain(anchorId("system", id));
    // Every identity attribute is drawn, and relabelling changes what is drawn,
    // so the invariance above is measured on labels that are on the canvas.
    for (const attribute of IDENTITY_ATTRIBUTES) {
      expect(drawn.some(({ svg }) => attributeValues(svg, attribute).length > 0)).toBe(true);
    }
    const fixture = drawn.find((d) => d.name === "fixture")!;
    const relabelled = structuredClone(fixture.krsFile);
    relabel(relabelled);
    expect(fixture.svg).toContain("Order Service");
    expect(fixture.redraw(relabelled)).toContain("Relabelled Order Service x");
  });
});
