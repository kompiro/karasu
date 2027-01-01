import type { WarningKind } from "@karasu-tools/core";

/**
 * How each resolver warning behaves in the LSP's single-document context, where
 * `analyze()` runs on one `.krs` file with no stylesheet and no imports
 * (TPL-1522). The app and the CLI run it over the import-merged model with the
 * project's sheets, so any kind whose input differs between the two can report
 * differently. This table is the ledger of that split.
 *
 * It is a `Record` over `WarningKind` whose entries require both axes and a
 * reason, so a new kind fails typecheck until its side on each axis is written
 * down. Which side is right stays a judgment; the table forces the judgment to
 * be recorded. `single-document-context.test.ts` holds the `suppressed`,
 * `fires-on-imported-target` and `declines-with-imports` entries to fixtures.
 *
 * `sheets` — what the missing stylesheets do to the kind:
 * - `independent`: the kind reads no stylesheet.
 * - `dependent`: it reports on a sheet's content, so it cannot fire here.
 * - `suppressed`: a sheet can silence it, so here it fires unsuppressed.
 *   `annotation-possible-typo` was the first such kind (#1522) and left this
 *   table when it became a parser error in `.krs language v2.0` (#2677).
 * - `not-analyzed`: `analyze()` never emits it; it comes from validating or
 *   resolving a sheet, outside this loop.
 *
 * `imports` — what the missing imports do to the kind:
 * - `local`: it reads only what the document itself declares.
 * - `under-reports`: it needs several declarations to meet, so with some of
 *   them in another file it stays silent. It can miss, never false-positive.
 * - `fires-on-imported-target`: it reports a reference whose target may be
 *   declared in an imported file, so here it fires on a target that exists.
 *   Unless `singleDocument` is `suppressed`, that false positive reaches the
 *   editor today.
 * - `declines-with-imports`: it reports a reference whose target may be
 *   declared in an imported file, so it does not decide while the document has
 *   imports (`analyze()` declines it, #3726, ADR-2410). A document with no
 *   imports reports a target that names nothing, as the app and the CLI do.
 *
 * `singleDocument: "suppressed"` drops the kind in the LSP. `computeDiagnostics`
 * filters on it.
 */
export interface SingleDocumentSide {
  sheets: "independent" | "dependent" | "suppressed" | "not-analyzed";
  imports: "local" | "under-reports" | "fires-on-imported-target" | "declines-with-imports";
  singleDocument?: "suppressed";
  why: string;
}

const LOCAL = (why: string): SingleDocumentSide => ({
  sheets: "independent",
  imports: "local",
  why,
});

const UNDER = (why: string): SingleDocumentSide => ({
  sheets: "independent",
  imports: "under-reports",
  why,
});

/** Silent while the document has imports, since the target may be declared there. */
const DECLINES = (why: string): SingleDocumentSide => ({
  sheets: "independent",
  imports: "declines-with-imports",
  why: `${why} The target may be declared in an imported file, so a document with imports does not decide it.`,
});

/**
 * Fires in the LSP even when the target sits in an imported file. ADR-2173 keeps
 * facet-not-declared firing there on purpose and names unresolved-handles as
 * making the same trade; #3726 kept both.
 */
const KEPT_BY_ADR_2173 = (why: string): SingleDocumentSide => ({
  sheets: "independent",
  imports: "fires-on-imported-target",
  why:
    `${why} It fires even when the target is declared in an imported file, accepting that ` +
    "false positive to keep a typo flagged in the editor, where it is made (ADR-2173, kept by #3726).",
});

const UNASSIGNED = LOCAL(
  "Reports a node that sits at the top level, in no system. It reads no owns line, so the " +
    "merged model reports the same node.",
);

const STYLE_VALUE: SingleDocumentSide = {
  sheets: "not-analyzed",
  imports: "local",
  why: "Reported on the .krs.style document by validateStyleValues, as a parser-shaped diagnostic.",
};

const SHEET_CONTENT: SingleDocumentSide = {
  sheets: "dependent",
  imports: "local",
  why:
    "Reports on the content of a stylesheet. The document being edited is a .krs file, so " +
    "there is nothing to say about it; the app and the CLI, which hold the sheets, show it.",
};

export const SINGLE_DOCUMENT_CONTEXT: Record<WarningKind, SingleDocumentSide> = {
  "domain-dispersal": UNDER(
    "Fires only when every service carrying the domain is in this document.",
  ),
  "shared-infra-fan-in": UNDER(
    "Fires only when the store and two or more referencing services are in this one document.",
  ),
  "cross-domain-store-access": UNDER(
    "Needs the usecase, the leaf and the entity mapping that gives the leaf an owner to meet.",
  ),
  "style-conflict": {
    sheets: "dependent",
    imports: "local",
    why: "Compares rules across the author's sheets, which the LSP does not have.",
  },
  "missing-runtime": LOCAL("Looks at a deploy node's own properties."),
  "missing-realizes": LOCAL("Looks at a deploy node's own properties."),
  "unresolved-realizes": DECLINES("Reports a realizes target that resolves to no node."),
  "invalid-owns": UNDER(
    "Since #2410 it names a kind only for an id that resolves in the model it was handed, so a " +
      "target in another file resolves to nothing here. The existence check " +
      "(owns-target-not-found) is a parser diagnostic that declines while the file has imports " +
      "(reference-validation.ts, #2082).",
  ),
  "unassigned-domain": UNASSIGNED,
  "unassigned-service": UNASSIGNED,
  "unassigned-client": UNASSIGNED,
  "unresolved-handles": KEPT_BY_ADR_2173("Reports a handles domain no edge target exposes."),
  "unassigned-database": UNASSIGNED,
  "unassigned-queue": UNASSIGNED,
  "unassigned-storage": UNASSIGNED,
  "unassigned-resource": DECLINES("Reports a bare resource id that resolves to no entity."),
  "cross-system-ref-implicit-external": UNDER(
    "Fires only when the target system resolves within this document.",
  ),
  "cross-system-ref-unresolved": {
    sheets: "independent",
    imports: "fires-on-imported-target",
    singleDocument: "suppressed",
    why:
      "The dotted half of unresolved-edge-endpoint, dropped for the same reason: a path into an " +
      "imported file resolves once the files are merged, and every block's edges are checked " +
      "(#3655, #3726).",
  },
  "unresolved-edge-endpoint": {
    sheets: "independent",
    imports: "fires-on-imported-target",
    singleDocument: "suppressed",
    why:
      "It means the id exists nowhere in the merged model (spec S6). With imports unresolved, a " +
      "routine cross-file edge (the system-reopen pattern) would false-positive, so the LSP " +
      "drops it.",
  },
  "edge-endpoint-not-at-scope": UNDER(
    "Fires only for an endpoint that resolves in this document (#2075). One in another file " +
      "falls through to unresolved-edge-endpoint and is dropped with it.",
  ),
  "edge-target-ambiguous": UNDER("Needs every candidate for the endpoint in this document."),
  "cyclic-dependency": UNDER(
    "Needs every edge of the cycle in this document. An imported file may hold the edge between " +
      "two services that replaces those of their domains, so a document with imports does not " +
      "count the latter (#4417). A document that others import still counts them, so opened alone it " +
      "can warn where the project does not.",
  ),
  "delivers-target-not-client": DECLINES(
    "Reports a delivers target that is not a client in the model it was handed.",
  ),
  "client-capability-duplicate": LOCAL("Compares a client's own capability lines."),
  "client-resource-duplicate-id": LOCAL("Compares the ids of a client's own storage lines."),
  "tag-not-builtin": LOCAL("Checks a tag written on a node against the builtin list."),
  "tag-not-applicable": LOCAL("Checks a tag against the kind of the node it is written on."),
  "annotation-not-builtin": LOCAL("Checks an annotation against the builtin list."),
  "style-tag-selector-not-builtin": SHEET_CONTENT,
  "style-annotation-selector-not-builtin": SHEET_CONTENT,
  "facet-not-declared": KEPT_BY_ADR_2173(
    "Reports a facets reference that names no declared facet block.",
  ),
  "entity-anchor-collision": UNDER("Needs both colliding entities in this document."),
  "legend-ref-unresolved": {
    sheets: "suppressed",
    imports: "declines-with-imports",
    why:
      "A ref resolves when a node uses its target or a style rule selects it. With no sheet, a " +
      "ref only a stylesheet selects (ref @planned) fires here though the app is silent, and " +
      "that reaches the editor today. A target may be used only in an imported file, so a " +
      "document with imports does not decide it.",
  },
  "style-column-ignored-non-system-view": {
    sheets: "not-analyzed",
    imports: "local",
    why:
      "The style resolver reports it while drawing a deploy or org view. The LSP draws nothing, " +
      "so it is the app's and the CLI's to show.",
  },
  "style-invalid-enum-value": STYLE_VALUE,
  "style-invalid-hex-color": STYLE_VALUE,
  "style-missing-length-unit": STYLE_VALUE,
  "style-invalid-length-unit": STYLE_VALUE,
  "style-out-of-range": STYLE_VALUE,
  "style-unknown-property": STYLE_VALUE,
  "style-unknown-icon": STYLE_VALUE,
  "style-shape-file-not-found": {
    sheets: "not-analyzed",
    imports: "local",
    why:
      "Needs the SVG files a sheet names. The LSP reads none and checks the spelling of the " +
      "path only, so it is the app's and the CLI's to show.",
  },
  "style-shape-file-unusable": STYLE_VALUE,
};
