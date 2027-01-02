import { BUILTIN_STYLE_SOURCE } from "./default-style.js";
import { BUILTIN_ICON_SOURCES } from "../shapes/builtin-icons.generated.js";
import {
  REFERENCE_DATA,
  SYNTAX_SECTIONS,
  STYLE_SELECTOR_EXAMPLES,
  SELECTOR_SPECIFICITY,
} from "./reference-data.js";
import type {
  RefView,
  ThemedBadgeColor,
  SyntaxSection,
  SyntaxByView,
  StyleSelectorExamplesByView,
  SelectorSpecificityRow,
} from "./reference-data.js";
import {
  GETTING_STARTED_PROJECT,
  GETTING_STARTED_PROJECT_EN,
  DEPLOY_ONLY_PROJECT,
  DEPLOY_ONLY_PROJECT_EN,
  ORG_ONLY_PROJECT,
  ORG_ONLY_PROJECT_EN,
  type ExampleProject,
} from "./examples.js";

export interface NodeKindInfo {
  kind: string;
  description: string;
  canContain: string[];
  properties: string[];
}

export interface TagInfo {
  name: string;
  appliesTo: string[];
  description: string;
}

export interface AnnotationInfo {
  name: string;
  description: string;
  /**
   * `color` is per theme on purpose: a consumer that shows the badge has to
   * pick the palette its surface is drawn in, and there is no theme-free value
   * to reach for by mistake. The Reference panel painted the dark value under
   * the light theme while this was a single string (#2482).
   */
  defaultBadge: { color: ThemedBadgeColor; icon: string; label: string };
}

export interface StylePropertyInfo {
  name: string;
  appliesTo: "node" | "edge" | "both";
  valueType: string;
  keywords?: string[];
  description: string;
}

export interface ShapeInfo {
  name: string;
  description: string;
  defaultFor?: string;
}

/** A built-in icon a stylesheet can name (#2858). */
export interface BuiltinIconInfo {
  name: string;
  /** The declaration that draws a node with it. */
  example: string;
}

export interface DeployUnitKindInfo {
  kind: string;
  description: string;
  properties: string[];
}

export interface OrgKindInfo {
  kind: string;
  description: string;
  canContain: string[];
  properties: string[];
}

/**
 * A top-level construct that groups or labels existing elements instead of
 * declaring one — `boundary` and `facet` (#2316). Neither is a node kind nor an
 * org kind, so they are their own list rather than rows appended to one.
 *
 * `experimental` is true while the notation has not passed the promotion gate
 * (ADR-1820). Consumers must surface it: the construct is listed so it can be
 * found, and flagged so being listed does not read as a stability promise.
 */
export interface GroupingConstructInfo {
  construct: string;
  description: string;
  properties: string[];
  /** How an element is written into the set, in one line. */
  membership: string;
  experimental: boolean;
}

// Re-export the snippet types (defined alongside the data in reference-data.ts,
// since — unlike the locale-split reference entries — they have no en/ja split)
// so consumers import the whole reference surface from one place.
export type {
  RefView,
  ThemedBadgeColor,
  SyntaxSection,
  SyntaxByView,
  StyleSelectorExamplesByView,
  SelectorSpecificityRow,
};

export interface KarasuReference {
  nodeKinds: NodeKindInfo[];
  deployUnitKinds: DeployUnitKindInfo[];
  orgKinds: OrgKindInfo[];
  /** `boundary` / `facet` — grouping and membership constructs over elements (#2316). */
  groupingConstructs: GroupingConstructInfo[];
  tags: TagInfo[];
  annotations: AnnotationInfo[];
  styleProperties: StylePropertyInfo[];
  shapes: ShapeInfo[];
  /**
   * The icons core registers itself, in manifest order. Read from the module
   * the registration reads, so the list cannot name a different set (TPL-1415);
   * the `docs/spec/style.md` table is generated from this same list.
   */
  builtinIcons: BuiltinIconInfo[];
  builtinStyleSource: string;
  /** The canonical all-views Getting Started sample (also seeds Memory mode). */
  sampleKrs: string;
  /**
   * Per-view starter samples for the reference's Samples tab: `system` is the
   * all-views Getting Started, `deploy` / `org` are the minimal single-block
   * examples. Sourced from `examples/` so they can't drift (#1548).
   */
  samplesByView: SamplesByView;
  /**
   * Reference-panel Syntax-tab sections per view (literal `.krs` snippets +
   * a marker for the per-view kind table). Moved out of the app so the
   * snippets can't drift from `docs/spec/syntax.md` (#1586).
   */
  syntaxByView: SyntaxByView;
  /** Reference-panel Styles-tab `.krs.style` selector examples per view (#1586). */
  styleSelectorExamplesByView: StyleSelectorExamplesByView;
  /** Reference-panel "Selector Specificity" table — mirrors `docs/spec/style.md` (#1586). */
  selectorSpecificity: SelectorSpecificityRow[];
}

export interface SamplesByView {
  system: string;
  deploy: string;
  org: string;
}

/**
 * Locale accepted by `getReference`. Kept as a local alias so the core
 * package has no cross-package dependency on the app-layer `Locale` type.
 */
export type ReferenceLocale = "en" | "ja";

// The Reference panel's "Samples" tab shows the canonical Getting Started
// example. Sourcing it from examples.ts (generated from
// examples/ja/getting-started/index.krs by `pnpm gen:examples`, #3345)
// keeps it from drifting — see docs/adr/1296-reference-data-single-source.md, Issue #1335.
function indexKrs(project: ExampleProject): string {
  const file = project.files.find((f) => f.path === "index.krs");
  if (!file) throw new Error(`example project "${project.name}" has no index.krs`);
  return file.content;
}

const _cache = new Map<ReferenceLocale, KarasuReference>();

export function getReference(locale: ReferenceLocale = "en"): KarasuReference {
  const cached = _cache.get(locale);
  if (cached) return cached;

  const data = REFERENCE_DATA;
  const ref: KarasuReference = {
    nodeKinds: data.nodeKinds.map((k) => ({
      kind: k.kind,
      description: k.description[locale],
      canContain: k.canContain,
      properties: k.properties,
    })),
    deployUnitKinds: data.deployUnitKinds.map((k) => ({
      kind: k.kind,
      description: k.description[locale],
      properties: k.properties,
    })),
    orgKinds: data.orgKinds.map((k) => ({
      kind: k.kind,
      description: k.description[locale],
      canContain: k.canContain,
      properties: k.properties,
    })),
    groupingConstructs: data.groupingConstructs.map((g) => ({
      construct: g.construct,
      description: g.description[locale],
      properties: g.properties,
      membership: g.membership[locale],
      experimental: g.experimental,
    })),
    tags: data.tags.map((t) => ({
      name: t.name,
      appliesTo: t.appliesTo,
      description: t.description[locale],
    })),
    annotations: data.annotations.map((a) => ({
      name: a.name,
      description: a.description[locale],
      defaultBadge: {
        color: a.defaultBadge.color,
        icon: a.defaultBadge.icon,
        label: a.defaultBadge.label[locale],
      },
    })),
    styleProperties: data.styleProperties.map((p) => ({
      name: p.name,
      appliesTo: p.appliesTo,
      valueType: p.valueType,
      ...(p.keywords ? { keywords: p.keywords } : {}),
      description: p.description[locale],
    })),
    shapes: data.shapes.map((sh) => ({
      name: sh.name,
      description: sh.description[locale],
      ...(sh.defaultFor !== undefined ? { defaultFor: sh.defaultFor } : {}),
    })),
    builtinIcons: BUILTIN_ICON_SOURCES.map(({ name }) => ({
      name,
      example: `shape: url("${name}")`,
    })),
    builtinStyleSource: BUILTIN_STYLE_SOURCE,
    sampleKrs: indexKrs(locale === "ja" ? GETTING_STARTED_PROJECT : GETTING_STARTED_PROJECT_EN),
    samplesByView: {
      system: indexKrs(locale === "ja" ? GETTING_STARTED_PROJECT : GETTING_STARTED_PROJECT_EN),
      deploy: indexKrs(locale === "ja" ? DEPLOY_ONLY_PROJECT : DEPLOY_ONLY_PROJECT_EN),
      org: indexKrs(locale === "ja" ? ORG_ONLY_PROJECT : ORG_ONLY_PROJECT_EN),
    },
    syntaxByView: SYNTAX_SECTIONS,
    styleSelectorExamplesByView: STYLE_SELECTOR_EXAMPLES,
    selectorSpecificity: SELECTOR_SPECIFICITY.map((row) => ({
      label: row.label[locale],
      example: row.example,
      specificity: row.specificity,
    })),
  };

  _cache.set(locale, ref);
  return ref;
}
