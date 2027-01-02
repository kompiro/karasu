import type { PartTranslations } from "./catalog-parts.js";
import type { MessageParams } from "./translator.js";

/**
 * Translations — the single source of truth for all translatable strings
 * in the karasu app.
 *
 * Each key maps to one of:
 *   - `string`                              : a static phrase (no interpolation)
 *   - `(params: {...}) => string`           : a phrase with typed interpolation
 *
 * Per ADR-34, the locale files (`en.ts`, `ja.ts`)
 * implement this map. The `en.ts` file must be complete (this is what the
 * TypeScript type enforces). The `ja.ts` file may be partial; any key
 * missing in `ja.ts` falls through to the English value at render time.
 *
 * Keys are added incrementally as each app subsystem is translated in the
 * rollout phases documented in ADR-34.
 * Phase A (this file's initial version) seeds the map with the strings
 * needed by the language selector itself, so Phase C1 (toolbar + selector)
 * can consume them immediately.
 */

export type Translations = {
  "languageSelector.label": string;
  "languageSelector.english": string;
  "languageSelector.japanese": string;

  // Theme selector
  "theme.label": string;
  "theme.system": string;
  "theme.light": string;
  "theme.dark": string;

  // Gallery viewer (#2997): the theme and language switches on its preview toolbar.
  "viewer.theme.toLight.ariaLabel": string;
  "viewer.theme.toDark.ariaLabel": string;
  "viewer.locale.toEnglish.ariaLabel": string;
  "viewer.locale.toJapanese.ariaLabel": string;

  // Settings pane — display (#2376)
  "settings.display.title": string;
  "settings.displayMode.label": string;
  "settings.displayMode.shape": string;
  "settings.displayMode.icon": string;
  "settings.displayMode.hint": string;

  // Project selector (Phase C3)
  "projectInit.error.title": string;
  "projectInit.error.hint": string;
  "projectSelector.dropdown.ariaLabel": string;
  "projectSelector.namePlaceholder": string;
  "projectSelector.new.title": string;
  "projectSelector.new.button": string;
  "projectSelector.rename.title": string;
  "projectSelector.rename.button": string;
  "projectSelector.delete.title": string;
  "projectSelector.delete.button": string;
  "projectSelector.delete.confirm": (params: { name: string }) => string;
  "projectSelector.export.title": string;
  "projectSelector.export.button": string;
  "projectSelector.import.title": string;
  "projectSelector.import.button": string;
  "projectSelector.translate.title": string;
  "projectSelector.translate.button": string;
  "projectSelector.ok": string;
  "projectSelector.cancel": string;
  "project.error.create": (params: { detail: string }) => string;
  "project.error.rename": (params: { detail: string }) => string;
  "project.error.delete": (params: { detail: string }) => string;
  "project.error.export": (params: { detail: string }) => string;
  "project.error.import": (params: { detail: string }) => string;
  "project.error.openExample": (params: { detail: string }) => string;
  /** The list was read again after another tab changed it, or on coming back (#4478). */
  "project.error.list": (params: { detail: string }) => string;
  "project.error.save": (params: { file: string; detail: string }) => string;
  "project.error.snapshot": (params: { detail: string }) => string;
  "project.error.dismiss": string;

  // Serve mode (`karasu serve`): what the preview shows instead of a diagram
  "serve.error.fileNotFound": (params: { file: string }) => string;
  "serve.error.loadFailed": string;

  // Translate dialog
  "translateDialog.title": string;
  "translateDialog.description": string;
  "translateDialog.format.label": string;
  "translateDialog.format.compose": string;
  "translateDialog.format.k8s": string;
  "translateDialog.format.openapi": string;
  "translateDialog.format.db": string;
  "translateDialog.format.wrangler": string;
  "translateDialog.loadHint": string;
  "translateDialog.loadFile": string;
  "translateDialog.loadFile.aria": string;
  "translateDialog.sourceContent": string;
  "translateDialog.advanced": string;
  "translateDialog.sourceName.label": string;
  "translateDialog.sourceName.aria": string;
  "translateDialog.service.label": string;
  "translateDialog.service.aria": string;
  "translateDialog.database": string;
  "translateDialog.granularity.label": string;
  "translateDialog.granularity.resourceDefault": string;
  "translateDialog.granularity.operation": string;
  "translateDialog.granularity.aggregateDefault": string;
  "translateDialog.granularity.table": string;
  "translateDialog.emitBindings": string;
  "translateDialog.emitCrudDecoration": string;
  "translateDialog.system.label": string;
  "translateDialog.system.aria": string;
  "translateDialog.mapFile.label": string;
  "translateDialog.mapFile.aria": string;
  "translateDialog.result": string;
  "translateDialog.close": string;
  "translateDialog.download": string;
  "translateDialog.copy": string;
  "translateDialog.translate": string;
  "translateDialog.copyFailed": string;
  "translateDialog.loadFailed": string;

  // NodeDetailPanel (Phase C5)
  "nodeDetail.close": string;
  "edgeDetail.close": string;
  "edgeDetail.domainEdges.count": (params: { count: number }) => string;
  "edgeDetail.foldedRelations.count": (params: { count: number }) => string;
  "edgeDetail.label.title": string;
  "edgeDetail.links.title": string;
  "focusCanvas.relations": (params: { count: number }) => string;
  "focusCanvas.counts": (params: { incoming: number; outgoing: number }) => string;
  "focusCanvas.back": string;
  "focusCanvas.close": string;
  "focusCanvas.smaller": string;
  "focusCanvas.larger": string;
  "preview.controls": string;
  "focusCanvas.controls": string;
  "focusCanvas.region": string;
  "focusCanvas.drillDown": string;
  "focusCanvas.details": (params: { name: string }) => string;
  "nodeDetail.links.title": string;
  "nodeDetail.openDeployView": string;
  "nodeDetail.jumpToEditor": string;
  "vscodePreview.iconMode.label": string;
  "vscodePreview.iconMode.ariaLabel": string;
  "vscodePreview.jumpHint": string;
  "nodeDetail.annotationDiff.title": string;
  "nodeDetail.resources.title": string;
  "nodeDetail.capabilities.title": string;
  "nodeDetail.migration.title": string;
  "nodeDetail.migration.until": string;
  "nodeDetail.migration.from": string;

  // Empty-state placeholders (rendered inside SVG by core renderers)
  "emptyState.deploy.title": string;
  "emptyState.deploy.hint": string;
  "emptyState.deploy.jobBand": string;
  "emptyState.deploy.unclassified": string;
  "emptyState.org.noTeams": string;
  "emptyState.system.noNodes": string;
  "emptyState.org.placeholder": string;
  "emptyState.system.noDiagram": string;
  "emptyState.teamDependency.none": string;
  "emptyState.teamDependency.unowned": string;
  "emptyState.teamDependency.overlap": string;
  "canvasControl.expand": string;
  "canvasControl.collapse": string;
  "canvasControl.edgeList": string;
  "canvasControl.foldedInside": string;
  "canvasControl.infra": string;
  "canvasControl.external": string;

  // Built-in annotation badge labels (rendered inside SVG by core renderers)
  "badge.deprecated": string;
  "badge.new": string;
  "badge.experimental": string;
  "badge.draft": string;
  "badge.planned": string;
  "badge.migrationTarget": string;

  // ReferencePanel (Phase C5)
  "referencePanel.unsupportedMessage": string;
  "referencePanel.builtin.description": string;
  "referencePanel.samples.description": string;
  "referencePanel.copy.label": string;
  "referencePanel.copy.copied": string;
  "referencePanel.experimental.badge": string;
  "referencePanel.experimental.hint": string;
  "referencePanel.grouping.construct": string;
  "referencePanel.grouping.description": string;
  "referencePanel.grouping.membership": string;
  "referencePanel.grouping.properties": string;
  "referencePanel.icons.heading": string;
  "referencePanel.icons.drawing": string;
  "referencePanel.icons.name": string;
  "referencePanel.icons.example": string;
  "referencePanel.signpost.description": string;
  "referencePanel.signpost.guide.label": string;
  "referencePanel.signpost.guide.ariaLabel": string;
  "referencePanel.signpost.cookbook.label": string;
  "referencePanel.signpost.cookbook.ariaLabel": string;
  "referencePanel.signpost.examples.label": string;
  "referencePanel.signpost.examples.ariaLabel": string;

  // Facet overview panel — derived "who belongs to facet X" (#2177)
  "facetOverview.title": string;
  "facetOverview.close": string;
  "facetOverview.open": string;
  "facetOverview.derivedNote": string;
  "facetOverview.memberCount": (params: { count: number }) => string;
  "facetOverview.noMembers": string;
  "facetOverview.undeclared": string;
  "facetOverview.highlightHint": string;
} & PartTranslations;

/**
 * Params accepted by a translation key, inferred from the value type.
 * `never` for string-valued keys (they take no params).
 */
export type TranslationParams<K extends keyof Translations> = MessageParams<Translations, K>;
