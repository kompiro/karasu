// Checks about the names a model may use: tags, annotations, facets, and the names
// a style selector or a `legend` refers to.

import type { KrsNode, KrsFile, NodeIdPath, TeamNode, LegendRefTarget } from "../types/ast.js";
import type { StyleSheet, StyleSelector } from "../types/style.js";
import type { Warning } from "../types/warnings.js";
import { collectLegendUsage, legendRefHasUsage } from "../legend/usage.js";
import { targetsMayBeImported } from "./import-coupled.js";
import { facetWalkRoots } from "../renderer/facet-overlay.js";
import { canvasSpelling } from "../view/anchored-edges.js";
import { edgeBaseId } from "./canonical-id.js";
import { REFERENCE_DATA } from "../builtins/reference-data.js";
import {
  TOOL_ANNOTATIONS,
  TOOL_TAGS,
  selectorUsesToolVocabularyOnly,
} from "../builtins/tool-vocabulary.js";
import { formatSelector } from "../style/serialize.js";

/** Names outside the vocabulary, or that nothing declares. */
export function vocabularyWarnings(
  file: KrsFile,
  sheets: StyleSheet[],
  systemSheetCount: number,
): Warning[] {
  return [
    ...detectTagsNotBuiltin(file),
    ...detectTagsNotApplicable(file),
    ...detectAnnotationsNotBuiltin(file),
    ...detectStyleSelectorsNotBuiltin(sheets, systemSheetCount),
    ...detectFacetsNotDeclared(file),
    ...detectUnresolvedLegendRefs(file, indexStyleSelectors(sheets)),
  ];
}

/**
 * A builtin tag written on a node kind outside its declared `appliesTo`
 * (#2225). `appliesTo` was declared for every builtin tag, exposed through
 * `reference.ts` and printed in the generated spec table, but no consumer
 * validated it — so `service Api [index]` parsed, rendered no badge, and
 * emitted nothing. That is TPL-1503's forbidden fourth state (accepted,
 * inert, undocumented) surviving in the **kind** dimension after #2159
 * resolved it in the **name** dimension; from the author's side the two are
 * indistinguishable ("I wrote a tag and nothing happened").
 *
 * Only builtin names are checked: a non-builtin name has no `appliesTo` to
 * violate and already draws `tag-not-builtin`, so warning twice on one tag
 * would say the same thing in two registers. System-assigned tags
 * (`SYSTEM_ASSIGNED_TAGS`) are absent from `REFERENCE_DATA.tags` and so
 * are skipped by the same lookup rather than by a second exclusion list.
 *
 * The shape tags inferred from infra sub-kinds (`table` / `queue-item` /
 * `bucket` → `[table]` / `[queue]` / `[storage]`) are derived in the style
 * resolver against dot-notation ids and never enter `node.tags`, so they
 * cannot reach this walk; `warnings.test.ts` pins that so a future change to
 * the inference path cannot start producing false positives here.
 */
function detectTagsNotApplicable(file: KrsFile): Warning[] {
  const applicability = new Map<string, string[]>(
    REFERENCE_DATA.tags.map((t) => [t.name, t.appliesTo]),
  );
  const warnings: Warning[] = [];

  const checkTags = (tags: string[], kind: string, nodeId: string, loc: KrsNode["loc"]): void => {
    for (const tag of tags) {
      const appliesTo = applicability.get(tag);
      if (!appliesTo || appliesTo.includes(kind)) continue;
      warnings.push({
        kind: "tag-not-applicable",
        params: { nodeId, tag, nodeKind: kind, appliesTo },
        loc,
      });
    }
  };
  const visit = (node: KrsNode): void => {
    checkTags(node.tags, node.kind, node.id, node.loc);
    // `[async]` / `[sync]` declare appliesTo: ["edge"], so edges are checked
    // against the literal kind "edge" rather than the node they hang off.
    for (const edge of node.edges) {
      checkTags(edge.tags, "edge", `${edge.from} -> ${edge.to}`, edge.loc);
    }
    for (const child of node.children) visit(child);
  };

  for (const system of file.systems) visit(system);
  for (const client of file.clients) visit(client);
  for (const service of file.services) visit(service);
  for (const domain of file.domains) visit(domain);
  for (const database of file.databases) visit(database);
  for (const queue of file.queues) visit(queue);
  for (const storage of file.storages) visit(storage);
  return warnings;
}

/**
 * Tag names outside the tool vocabulary. `.krs language v2.0` closes the tag
 * register (ADR-2065 decision 4, #2677): the name still parses, so existing
 * files keep compiling, but it has no effect and is warned about. There is
 * deliberately **no suppression condition**: a style selector or legend ref
 * proves the name is intentional, but intent does not change the outcome.
 * This is TPL-1503 state (2): warned as unknown.
 */
function detectTagsNotBuiltin(file: KrsFile): Warning[] {
  const allowed = TOOL_TAGS;
  const warnings: Warning[] = [];

  const checkTags = (tags: string[], nodeId: string, loc: KrsNode["loc"]): void => {
    for (const tag of tags) {
      if (!allowed.has(tag)) {
        warnings.push({ kind: "tag-not-builtin", params: { nodeId, tag }, loc });
      }
    }
  };
  const visit = (node: KrsNode): void => {
    checkTags(node.tags, node.id, node.loc);
    for (const edge of node.edges) {
      checkTags(edge.tags, `${edge.from} -> ${edge.to}`, edge.loc);
    }
    for (const child of node.children) visit(child);
  };

  for (const system of file.systems) visit(system);
  for (const client of file.clients) visit(client);
  for (const service of file.services) visit(service);
  for (const domain of file.domains) visit(domain);
  for (const database of file.databases) visit(database);
  for (const queue of file.queues) visit(queue);
  for (const storage of file.storages) visit(storage);
  return warnings;
}

/**
 * Annotation names outside the builtin lifecycle vocabulary: the same contract
 * as `detectTagsNotBuiltin` (parses, no effect, warned, no suppression).
 * A near-miss of a builtin name never reaches this walk: the parser rejects it
 * as `annotation-possible-typo` (an error) and keeps it out of the model. Also
 * covers `team` blocks, which accept the same annotation grammar
 * (spec § Team annotations).
 */
function detectAnnotationsNotBuiltin(file: KrsFile): Warning[] {
  const builtins = TOOL_ANNOTATIONS;
  const warnings: Warning[] = [];

  const checkAnnotations = (annotations: string[], nodeId: string, loc: KrsNode["loc"]): void => {
    for (const annotation of annotations) {
      if (!builtins.has(annotation)) {
        warnings.push({ kind: "annotation-not-builtin", params: { nodeId, annotation }, loc });
      }
    }
  };
  const visit = (node: KrsNode): void => {
    checkAnnotations(node.annotations, node.id, node.loc);
    for (const child of node.children) visit(child);
  };
  const visitTeam = (team: TeamNode): void => {
    checkAnnotations(team.annotations, team.id, team.loc);
    for (const child of team.children) {
      if (child.kind === "team") visitTeam(child);
    }
  };

  for (const system of file.systems) visit(system);
  for (const client of file.clients) visit(client);
  for (const service of file.services) visit(service);
  for (const domain of file.domains) visit(domain);
  for (const database of file.databases) visit(database);
  for (const queue of file.queues) visit(queue);
  for (const storage of file.storages) visit(storage);
  for (const organization of file.organizations) {
    for (const team of organization.teams) visitTeam(team);
  }
  return warnings;
}

/**
 * v1.x deprecation for `.krs.style` **selectors** that target a tag or
 * annotation name outside the tool vocabulary (#2175, design
 * `tags-and-facets.md` (B8)).
 *
 * #2159 deprecated the names on the *model* side and deliberately stopped
 * there: at that point a sheet's `[pci] { … }` rule was the only way to style
 * a cross-cutting concern, and warning about it would have told the author to
 * stop doing the one thing that worked. Facet selectors (`[facets=<id>]`) are
 * the migration target, so the style-side half fires from the release that
 * ships them — never before.
 *
 * Both halves fire for one name, on purpose. `[pci]` written on a node and
 * `[pci] { … }` written in a sheet are two separate edits, and warning only
 * once would leave whichever site was quiet unfound.
 *
 * System sheets are skipped: the builtin theme and any injected theme sheets
 * are not the author's to edit, and they use builtin vocabulary by
 * construction. The `sourceIndex` split is the same one `detectStyleConflicts`
 * uses.
 *
 * In `.krs language v2.0` such a rule matches nothing (#2677):
 * `flattenSheetsInCascadeOrder` leaves it out of the cascade. This warning is
 * what tells the author the rule is dead (TPL-1503: accepted but inert must be
 * warned).
 */
function detectStyleSelectorsNotBuiltin(sheets: StyleSheet[], systemSheetCount: number): Warning[] {
  const allowedTags = TOOL_TAGS;
  const allowedAnnotations = TOOL_ANNOTATIONS;
  const warnings: Warning[] = [];

  for (const sheet of sheets.slice(systemSheetCount)) {
    for (const rule of sheet.rules) {
      const selector = formatSelector(rule.selector);
      for (const tag of rule.selector.tags) {
        if (allowedTags.has(tag)) continue;
        warnings.push({
          kind: "style-tag-selector-not-builtin",
          params: { tag, selector },
          loc: rule.selector.loc,
        });
      }
      for (const annotation of rule.selector.annotations) {
        if (allowedAnnotations.has(annotation)) continue;
        warnings.push({
          kind: "style-annotation-selector-not-builtin",
          params: { annotation, selector },
          loc: rule.selector.loc,
        });
      }
    }
  }
  return warnings;
}

/**
 * A `facets <id>` reference must name a declared `facet` block (#2065 Part B).
 *
 * This is the resolver-side validator every cross-reference property is
 * required to ship with (TPL-20260510-10): the parser accepts any identifier,
 * so without this a one-character slip (`facets pcl`) would silently put the
 * element in a facet nobody ever looks at.
 *
 * It lives here, not in the parser, because the declaration and the reference
 * may sit in different files — `analyze()` runs on the import-merged model, so
 * the merged-space requirement (TPL-20260718-02) holds by construction rather
 * than by a suppress-and-re-derive pass.
 *
 * **Sheet-less / single-document context (TPL-20260612-01):** this warning is
 * *not* suppressed in the LSP. It is import-coupled, so a project that declares
 * its facets in one file and references them in another over-reports there —
 * the same trade `unresolved-handles` already makes. The
 * alternative costs more: typo detection against the declared set is this
 * diagnostic's whole point, and suppressing it would switch that off in the
 * editor, which is exactly where a typo gets made (ADR-2173; #3726 kept it).
 *
 * Walks the **declaration sites** rather than reading `facetIndex`. The index is
 * keyed by bare node id and unions across scopes, so resolving a location from
 * it can only ever be a guess when two nodes in different scopes share an id
 * (ADR-927) — it pointed at whichever was visited first, which is not
 * necessarily the node that wrote the reference. A diagnostic's whole value is
 * landing on the line the author must edit, so it is derived from the site that
 * carries the property (TPL-1352 — the identifying dimension the flat index
 * drops is exactly the one this needs). `analyze()` receives the import-merged
 * tree, so walking it is still a merged-space check.
 */
function detectFacetsNotDeclared(file: KrsFile): Warning[] {
  const declared = new Set(file.facets.map((f) => f.id));
  const warnings: Warning[] = [];

  const visit = (node: KrsNode, ancestors: NodeIdPath): void => {
    const path = [...ancestors, node.id];
    for (const facetId of node.facets ?? []) {
      if (declared.has(facetId)) continue;
      warnings.push({
        kind: "facet-not-declared",
        params: { subject: node.id, facetId },
        loc: node.loc,
      });
    }
    // Edges carry the property too since #2544, and for the same reason nodes
    // are walked instead of an index: the reference has to be reported on the
    // edge that wrote it. An edge has no id of its own, so it names itself by
    // its canonical base form — the same string `edge#<id>` addresses it with,
    // so what the warning prints can be pasted into a style selector.
    for (const edge of node.edges) {
      for (const facetId of edge.facets ?? []) {
        if (declared.has(facetId)) continue;
        warnings.push({
          kind: "facet-not-declared",
          params: { subject: edgeBaseId(canvasSpelling(edge, path)), facetId },
          loc: edge.loc,
        });
      }
    }
    for (const child of node.children) visit(child, path);
  };
  for (const root of facetWalkRoots(file)) visit(root, []);

  return warnings;
}

/**
 * Each `ref` entry in a `legend` block must resolve through the existing
 * style cascade. Emit a warning when the target is not present in any
 * node (annotations / tags / ids / kinds) or style rule selector.
 */
function detectUnresolvedLegendRefs(file: KrsFile, stylesIndex: StyleSelectorIndex): Warning[] {
  if (file.legends.length === 0) return [];
  if (targetsMayBeImported(file)) return [];

  // Single source of truth for "is this ref's target in use". The renderer
  // consumes the same helper (see legend/usage.ts and svg-builder.ts) so
  // both layers agree on what "resolved" means.
  const usage = collectLegendUsage(file);

  const warnings: Warning[] = [];
  for (const legend of file.legends) {
    for (const entry of legend.entries) {
      if (entry.kind !== "ref") continue;
      if (
        legendRefHasUsage(entry.target, usage) ||
        legendRefMatchesStyle(entry.target, stylesIndex)
      ) {
        continue;
      }
      warnings.push({
        kind: "legend-ref-unresolved",
        params: {
          target: stringifyLegendRefTarget(entry.target),
          ...(legend.title ? { legendTitle: legend.title } : {}),
        },
        loc: entry.loc,
      });
    }
  }
  return warnings;
}

interface StyleSelectorIndex {
  annotations: Set<string>;
  tags: Set<string>;
  ids: Set<string>;
  nodeTypes: Set<string>;
}

function indexStyleSelectors(sheets: StyleSheet[]): StyleSelectorIndex {
  const annotations = new Set<string>();
  const tags = new Set<string>();
  const ids = new Set<string>();
  const nodeTypes = new Set<string>();
  for (const sheet of sheets) {
    for (const rule of sheet.rules) {
      const sel: StyleSelector = rule.selector;
      // A rule outside the tool vocabulary matches nothing (#2677), so it cannot
      // be what a legend ref resolves to: the swatch side drops it in
      // `flattenSheetsInCascadeOrder`, and the two must agree.
      if (!selectorUsesToolVocabularyOnly(sel)) continue;
      if (sel.id) ids.add(sel.id);
      if (sel.nodeType) nodeTypes.add(sel.nodeType);
      for (const a of sel.annotations) annotations.add(a);
      for (const t of sel.tags) tags.add(t);
    }
  }
  return { annotations, tags, ids, nodeTypes };
}

function legendRefMatchesStyle(target: LegendRefTarget, styles: StyleSelectorIndex): boolean {
  switch (target.kind) {
    case "annotation":
      return styles.annotations.has(target.name);
    case "tag":
      return styles.tags.has(target.name);
    case "selector": {
      const sel = target.selector;
      if (sel.startsWith("#")) return styles.ids.has(sel.slice(1));
      // `.class` selectors are accepted by the parser for forward
      // compatibility, but `.krs.style` does not have CSS-style classes
      // (see docs/spec/style.md). Always unresolved for now.
      if (sel.startsWith(".")) return false;
      // Bare type selector (`service`, `domain`, etc.).
      return styles.nodeTypes.has(sel);
    }
  }
}

function stringifyLegendRefTarget(target: LegendRefTarget): string {
  switch (target.kind) {
    case "annotation":
      return `@${target.name}`;
    case "tag":
      return `[${target.name}]`;
    case "selector":
      return target.selector;
  }
}
