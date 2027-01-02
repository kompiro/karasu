import type { Translations } from "./types.js";
import { partsEn } from "./catalog-parts.js";

/**
 * English translation map.
 *
 * Must be COMPLETE — the `Translations` type is the source of truth,
 * and the English map is the fallback for any key missing in other
 * locale maps. TypeScript will error if a new key is added to
 * `Translations` without a corresponding entry here.
 */
export const en: Translations = {
  "languageSelector.label": "Language",
  "languageSelector.english": "English",
  "languageSelector.japanese": "Japanese",

  // Theme selector
  "theme.label": "Theme",
  "theme.system": "System",
  "theme.light": "Light",
  "theme.dark": "Dark",

  // Gallery viewer (#2997): the theme and language switches on its preview toolbar.
  "viewer.theme.toLight.ariaLabel": "Switch to the light theme",
  "viewer.theme.toDark.ariaLabel": "Switch to the dark theme",
  "viewer.locale.toEnglish.ariaLabel": "Switch to English",
  "viewer.locale.toJapanese.ariaLabel": "Switch to Japanese",

  // Settings pane — display. Icon mode moved here from the drill-path row to
  // take it out of the main flow (#2376).
  "settings.display.title": "🖼 Display",
  "settings.displayMode.label": "Node display",
  "settings.displayMode.shape": "Shape cards (default)",
  "settings.displayMode.icon": "Icon cards",
  "settings.displayMode.hint":
    "Shape cards size themselves to their content. Icon cards draw every node at a fixed size with its kind's icon, so the layout stays dense and stable however long the text is.",

  // ProjectMode bootstrap error screen (#1530)
  "projectInit.error.title": "Failed to load your projects.",
  "projectInit.error.hint":
    "This can happen if browser storage (OPFS) is unavailable — e.g. in private browsing or when storage is full. Check your browser settings and reload.",

  // Project selector
  "projectSelector.dropdown.ariaLabel": "Project",
  "projectSelector.namePlaceholder": "Project name",
  "projectSelector.new.title": "New project",
  "projectSelector.new.button": "+ New",
  "projectSelector.rename.title": "Rename project",
  "projectSelector.rename.button": "✎ Rename",
  "projectSelector.delete.title": "Delete project",
  "projectSelector.delete.button": "✕ Delete",
  "projectSelector.delete.confirm": ({ name }) => `Delete "${name}"?`,
  "projectSelector.export.title": "Export as ZIP",
  "projectSelector.export.button": "↓ Export",
  "projectSelector.import.title": "Import from ZIP",
  "projectSelector.import.button": "↑ Import",
  "projectSelector.translate.title": "Translate an infra config to .krs",
  "projectSelector.translate.button": "⇄ Translate",
  "projectSelector.ok": "OK",
  "projectSelector.cancel": "Cancel",
  "project.error.create": ({ detail }) => `⚠ Failed to create project: ${detail}`,
  "project.error.rename": ({ detail }) => `⚠ Failed to rename project: ${detail}`,
  "project.error.delete": ({ detail }) => `⚠ Failed to delete project: ${detail}`,
  "project.error.export": ({ detail }) => `⚠ Failed to export project: ${detail}`,
  "project.error.import": ({ detail }) => `⚠ Import failed: ${detail}`,
  "project.error.openExample": ({ detail }) => `⚠ Could not open the example: ${detail}`,
  ...partsEn,
  "project.error.list": ({ detail }) => `⚠ Failed to read the project list: ${detail}`,
  "project.error.save": ({ file, detail }) => `⚠ Failed to save ${file}: ${detail}`,
  "project.error.snapshot": ({ detail }) => `⚠ Failed to capture snapshot: ${detail}`,
  "project.error.dismiss": "✕ Dismiss",
  "serve.error.fileNotFound": ({ file }) => `File not found: ${file}`,
  "serve.error.loadFailed": "Could not load files from karasu serve",

  // Translate dialog
  "translateDialog.title": "⇄ Translate infra config to .krs",
  "translateDialog.description":
    "Convert a Docker Compose, Kubernetes, OpenAPI, or DB schema file into a .krs scaffold.",
  "translateDialog.format.label": "Input format",
  "translateDialog.format.compose": "Docker Compose",
  "translateDialog.format.k8s": "Kubernetes manifest",
  "translateDialog.format.openapi": "OpenAPI spec",
  "translateDialog.format.db": "DB schema (SQL)",
  "translateDialog.format.wrangler": "Cloudflare wrangler.toml",
  "translateDialog.loadHint": "Paste the source below, or load a file:",
  "translateDialog.loadFile": "📂 Load file…",
  "translateDialog.loadFile.aria": "Load a file",
  "translateDialog.sourceContent": "Source content",
  "translateDialog.advanced": "Advanced options",
  "translateDialog.sourceName.label":
    "Source name (used to derive the deploy / service / database name)",
  "translateDialog.sourceName.aria": "Source name",
  "translateDialog.service.label": "Service name (overrides info.title)",
  "translateDialog.service.aria": "Service name",
  "translateDialog.database": "Database name",
  "translateDialog.granularity.label": "Granularity",
  "translateDialog.granularity.resourceDefault": "resource (default)",
  "translateDialog.granularity.operation": "operation",
  "translateDialog.granularity.aggregateDefault": "aggregate (default)",
  "translateDialog.granularity.table": "table",
  "translateDialog.emitBindings": "Emit usecase → resource bindings",
  "translateDialog.emitCrudDecoration": "Decorate operations with <verb>:<crud>",
  "translateDialog.system.label": "Wrap in system block (optional)",
  "translateDialog.system.aria": "System name",
  "translateDialog.mapFile.label": "karasu.map.yaml content (optional — resolves `realizes`)",
  "translateDialog.mapFile.aria": "karasu.map.yaml content",
  "translateDialog.result": "Generated .krs",
  "translateDialog.close": "Close",
  "translateDialog.download": "↓ Download .krs",
  "translateDialog.copy": "⧉ Copy .krs",
  "translateDialog.translate": "⇄ Translate",
  "translateDialog.copyFailed":
    "Couldn't copy to the clipboard. Select the text and copy it manually.",
  "translateDialog.loadFailed": "Couldn't read the selected file.",

  // NodeDetailPanel
  "nodeDetail.close": "Close",
  "edgeDetail.close": "Close",
  "edgeDetail.domainEdges.count": ({ count }) =>
    count === 1 ? "1 domain edge" : `${count} domain edges`,
  "edgeDetail.foldedRelations.count": ({ count }) =>
    count === 1 ? "1 relation" : `${count} relations`,
  "edgeDetail.label.title": "🏷 Label",
  "edgeDetail.links.title": "🔗 Links",
  // Focus canvas (#3031)
  "focusCanvas.relations": ({ count }) => `⇄ Relations ${count}`,
  "focusCanvas.counts": ({ incoming, outgoing }) => `${incoming} in · ${outgoing} out`,
  "focusCanvas.back": "← Back",
  "focusCanvas.close": "✕ Close",
  "focusCanvas.smaller": "− Smaller",
  "focusCanvas.larger": "＋ Larger",
  "preview.controls": "Diagram. Arrow keys move between its buttons.",
  "focusCanvas.controls": "Nodes and edges. Arrow keys move between them.",
  "focusCanvas.region": "Focus canvas",
  "focusCanvas.drillDown": "↓ Drill down",
  "focusCanvas.details": ({ name }) => `Details of ${name}`,
  "nodeDetail.links.title": "🔗 Links",
  "nodeDetail.openDeployView": "🚀 View in Deploy diagram →",
  "nodeDetail.jumpToEditor": "↗ Jump to editor",
  // VS Code preview toolbar (#3312): the controls the extension adds to the
  // shared viewer's toolbar.
  "vscodePreview.iconMode.label": "◇ Icon Mode",
  "vscodePreview.iconMode.ariaLabel": "Toggle icon cards",
  "vscodePreview.jumpHint": "ⓘ for details · Cmd/Ctrl+Click to jump",
  "nodeDetail.annotationDiff.title": "⇄ Annotation diff",
  "nodeDetail.resources.title": "📦 Storage resources",
  "nodeDetail.capabilities.title": "🔐 Capabilities",
  "nodeDetail.migration.title": "🕒 Migration intent",
  "nodeDetail.migration.until": "until",
  "nodeDetail.migration.from": "from",

  // Empty-state placeholders (rendered inside SVG by core renderers)
  "emptyState.deploy.title": "No deploy block defined",
  "emptyState.deploy.hint": "Add a deploy block to your .krs file",
  "emptyState.deploy.jobBand": "Scheduled jobs",
  "emptyState.deploy.unclassified": "Unclassified",
  "emptyState.org.noTeams": "No teams defined",
  "emptyState.system.noNodes": "No nodes to render",
  "emptyState.org.placeholder": "No org diagram",
  "emptyState.system.noDiagram": "No diagram",
  "emptyState.teamDependency.none": "No team dependencies derived",
  "emptyState.teamDependency.unowned": "{count} endpoint(s) owned by no team",
  "emptyState.teamDependency.overlap": "{count} node(s) owned across a containment boundary",
  "canvasControl.expand": "Expand {name}",
  "canvasControl.collapse": "Collapse {name}",
  "canvasControl.edgeList": "Relations from {from} to {to}: {label}",
  "canvasControl.foldedInside": "Relations inside: {count}",
  "canvasControl.infra": "infrastructure",
  "canvasControl.external": "external systems",

  // Built-in annotation badge labels (must match reference-data en labels)
  "badge.deprecated": "Deprecated",
  "badge.new": "NEW",
  "badge.experimental": "Experimental",
  "badge.draft": "Draft",
  "badge.planned": "Planned",
  "badge.migrationTarget": "Migration target",

  // ReferencePanel
  "referencePanel.unsupportedMessage": "Tags & Annotations are not available for this diagram.",
  "referencePanel.builtin.description":
    "Built-in default theme — applies to all diagram types (lowest cascade priority)",
  "referencePanel.samples.description": "Complete example — system + deploy + org",
  "referencePanel.copy.label": "Copy",
  "referencePanel.copy.copied": "Copied!",
  "referencePanel.experimental.badge": "experimental",
  "referencePanel.experimental.hint":
    "Backward compatibility is not yet promised for this notation. It stays experimental until real-usage evidence carries it through the promotion gate.",
  "referencePanel.grouping.construct": "Construct",
  "referencePanel.grouping.description": "Description",
  "referencePanel.grouping.membership": "Membership",
  "referencePanel.grouping.properties": "Properties",
  "referencePanel.icons.heading": "Built-in icons",
  "referencePanel.icons.drawing": "Icon",
  "referencePanel.icons.name": "Icon name",
  "referencePanel.icons.example": "Written as",
  "referencePanel.signpost.description":
    "These tables say what you can write. The guides say when to reach for each form, and the gallery shows how it renders.",
  "referencePanel.signpost.guide.label": "Guides ↗",
  "referencePanel.signpost.guide.ariaLabel": "Open the guides in a new tab",
  "referencePanel.signpost.cookbook.label": "Notation cookbook ↗",
  "referencePanel.signpost.cookbook.ariaLabel": "Open the notation cookbook in a new tab",
  "referencePanel.signpost.examples.label": "Examples gallery ↗",
  "referencePanel.signpost.examples.ariaLabel": "Open the examples gallery in a new tab",

  // Facet overview panel (#2177)
  "facetOverview.title": "Facet membership",
  "facetOverview.close": "Close the facet overview",
  "facetOverview.open": "Membership overview",
  "facetOverview.derivedNote":
    "Derived from the model on every compile. Membership is written on the elements themselves — this list is never authored, so it cannot fall out of date.",
  "facetOverview.memberCount": ({ count }) => (count === 1 ? "1 element" : `${count} elements`),
  "facetOverview.noMembers": "No element declares this facet.",
  "facetOverview.undeclared": "Referenced but never declared.",
  "facetOverview.highlightHint": "Highlight this facet in the diagram",
};
