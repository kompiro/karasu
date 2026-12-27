import type { DiagnosticRenderers, WarningRenderers } from "../translator.js";

/**
 * Messages about the names a model may use: tags, annotations and their
 * parameters, facets, and the names a `legend` or a style selector refers to.
 */

export type VocabularyTranslations = {
  "warning.tagNotBuiltin.message": (params: { nodeId: string; tag: string }) => string;
  "warning.tagNotBuiltin.migrationNote": string;
  "warning.tagNotApplicable.message": (params: {
    nodeId: string;
    tag: string;
    nodeKind: string;
    appliesTo: string;
  }) => string;
  "warning.tagNotApplicable.applicabilityNote": string;
  "warning.annotationNotBuiltin.message": (params: {
    nodeId: string;
    annotation: string;
  }) => string;
  "warning.annotationNotBuiltin.migrationNote": string;
  "warning.styleTagSelectorNotBuiltin.message": (params: {
    tag: string;
    selector: string;
  }) => string;
  "warning.styleAnnotationSelectorNotBuiltin.message": (params: {
    annotation: string;
    selector: string;
  }) => string;
  "warning.styleSelectorNotBuiltin.migrationNote": string;
  "warning.facetNotDeclared.message": (params: { subject: string; facetId: string }) => string;
  "warning.facetNotDeclared.declarationNote": string;
  "warning.legendRefUnresolved.message": (params: {
    target: string;
    legendTitle?: string;
  }) => string;
  "diagnostic.annotationPossibleTypo.message": (params: {
    annotation: string;
    suggestion: string;
  }) => string;
  "diagnostic.annotationParamUnsupported.message": (params: {
    annotation: string;
    key: string;
  }) => string;
  "diagnostic.annotationParamValueUnreadable.message": (params: {
    annotation: string;
    key: string;
  }) => string;
  "diagnostic.annotationParamConflict.message": (params: {
    annotation: string;
    key: string;
    existing: string;
    value: string;
  }) => string;
  "diagnostic.duplicateAnnotation.message": (params: { annotation: string }) => string;
  "diagnostic.duplicateFacetId.message": (params: { facetId: string }) => string;
};

export const vocabularyEn: VocabularyTranslations = {
  "warning.tagNotBuiltin.message": ({ nodeId, tag }) =>
    `"[${tag}]" on ${nodeId} is not in the tool vocabulary, so it has no effect. The file still parses.`,
  "warning.tagNotBuiltin.migrationNote":
    "For membership or model-specific labeling, migrate to the facet construct (#2065). For a missing archetype, request a builtin tag addition instead.",
  "warning.tagNotApplicable.message": ({ nodeId, tag, nodeKind, appliesTo }) =>
    `"[${tag}]" on ${nodeId} has no effect: the tag applies to ${appliesTo}, but ${nodeId} is a ${nodeKind}.`,
  "warning.tagNotApplicable.applicabilityNote":
    "A builtin tag only carries meaning on the kinds listed in its applicability. Remove it, or move it to a node of an applicable kind.",
  "warning.annotationNotBuiltin.message": ({ nodeId, annotation }) =>
    `"@${annotation}" on ${nodeId} is not in the tool vocabulary, so it has no effect. The file still parses.`,
  "warning.annotationNotBuiltin.migrationNote":
    "For membership or model-specific labeling, migrate to the facet construct (#2065). For a missing lifecycle state, request a builtin annotation addition instead.",
  "warning.styleTagSelectorNotBuiltin.message": ({ tag, selector }) =>
    `The selector "${selector}" targets "[${tag}]", which is not in the tool vocabulary, so the rule matches nothing.`,
  "warning.styleAnnotationSelectorNotBuiltin.message": ({ annotation, selector }) =>
    `The selector "${selector}" targets "@${annotation}", which is not in the tool vocabulary, so the rule matches nothing.`,
  "warning.styleSelectorNotBuiltin.migrationNote":
    'Migrate in three steps: declare the concern — facet <id> { label "..." } — add "facets <id>" to the elements, then rewrite the selector as [facets=<id>]. Specificity is unchanged, so nothing else in the cascade moves.',
  "warning.facetNotDeclared.message": ({ subject, facetId }) =>
    `"facets ${facetId}" on ${subject} names no declared facet`,
  "warning.facetNotDeclared.declarationNote":
    'Declare it at the top level — facet <id> { label "..." } — or fix the spelling to match an existing declaration.',
  "warning.legendRefUnresolved.message": ({ target, legendTitle }) =>
    legendTitle
      ? `legend "${legendTitle}": ref ${target} does not match any node or style rule`
      : `legend ref ${target} does not match any node or style rule`,
  "diagnostic.annotationPossibleTypo.message": ({ annotation, suggestion }) =>
    `"@${annotation}" is a misspelling of the builtin "@${suggestion}", so it is not applied. Write "@${suggestion}"`,
  "diagnostic.annotationParamUnsupported.message": ({ annotation, key }) =>
    `"@${annotation}" does not support the "${key}" parameter; it is ignored`,
  "diagnostic.annotationParamValueUnreadable.message": ({ annotation, key }) =>
    `The value of "${key}" on "@${annotation}" cannot be read; write it as a quoted string, e.g. ${key}: "..."`,
  "diagnostic.annotationParamConflict.message": ({ annotation, key, existing, value }) =>
    `"@${annotation}" gives "${key}" two different values ("${existing}" and "${value}"); an element holds one, so "${value}" is ignored`,
  "diagnostic.duplicateAnnotation.message": ({ annotation }) =>
    `"@${annotation}" is written more than once on the same element; the repeat has no effect`,
  "diagnostic.duplicateFacetId.message": ({ facetId }) =>
    `Facet "${facetId}" is already declared; the first declaration is the one references resolve to`,
};

export const vocabularyJa: VocabularyTranslations = {
  "warning.tagNotBuiltin.message": ({ nodeId, tag }) =>
    `${nodeId} の "[${tag}]" はツール語彙にないため効果がありません。ファイルのパースは通ります。`,
  "warning.tagNotBuiltin.migrationNote":
    "所属やモデル固有のラベリングは facet 構文（#2065）へ移行してください。新しいアーキタイプが必要な場合は組み込みタグの追加要望を出してください。",
  "warning.tagNotApplicable.message": ({ nodeId, tag, nodeKind, appliesTo }) =>
    `${nodeId} の "[${tag}]" は効果がありません: このタグは ${appliesTo} に適用されますが、${nodeId} は ${nodeKind} です。`,
  "warning.tagNotApplicable.applicabilityNote":
    "組み込みタグは適用範囲に挙げられた kind の上でのみ意味を持ちます。タグを外すか、適用範囲に含まれる kind のノードへ移してください。",
  "warning.annotationNotBuiltin.message": ({ nodeId, annotation }) =>
    `${nodeId} の "@${annotation}" はツール語彙にないため効果がありません。ファイルのパースは通ります。`,
  "warning.annotationNotBuiltin.migrationNote":
    "所属やモデル固有のラベリングは facet 構文（#2065）へ移行してください。新しい lifecycle 状態が必要な場合は組み込みアノテーションの追加要望を出してください。",
  "warning.styleTagSelectorNotBuiltin.message": ({ tag, selector }) =>
    `セレクタ "${selector}" が指す "[${tag}]" はツール語彙にないため、このルールはどの要素にも一致しません。`,
  "warning.styleAnnotationSelectorNotBuiltin.message": ({ annotation, selector }) =>
    `セレクタ "${selector}" が指す "@${annotation}" はツール語彙にないため、このルールはどの要素にも一致しません。`,
  "warning.styleSelectorNotBuiltin.migrationNote":
    '移行は 3 手順です: 関心事を宣言し（facet <id> { label "..." }）、対象要素に "facets <id>" を書き、セレクタを [facets=<id>] に書き換えます。specificity は同じなので、カスケードの他の部分は動きません。',
  "warning.facetNotDeclared.message": ({ subject, facetId }) =>
    `${subject} の "facets ${facetId}" は宣言済みの facet を指していません`,
  "warning.facetNotDeclared.declarationNote":
    'top-level に facet <id> { label "..." } を宣言するか、既存の宣言に合わせて綴りを修正してください。',
  "warning.legendRefUnresolved.message": ({ target, legendTitle }) =>
    legendTitle
      ? `legend "${legendTitle}": ref ${target} はどのノード・スタイル規則にも一致しません`
      : `legend ref ${target} はどのノード・スタイル規則にも一致しません`,
  "diagnostic.annotationPossibleTypo.message": ({ annotation, suggestion }) =>
    `"@${annotation}" は組み込みの "@${suggestion}" の綴り誤りとみなされ、適用されません。"@${suggestion}" と書いてください`,
  "diagnostic.annotationParamUnsupported.message": ({ annotation, key }) =>
    `"@${annotation}" は "${key}" パラメータをサポートしていません。無視されます`,
  "diagnostic.annotationParamValueUnreadable.message": ({ annotation, key }) =>
    `"@${annotation}" の "${key}" の値を読み取れません。引用符で囲んだ文字列で書いてください（例: ${key}: "..."）`,
  "diagnostic.annotationParamConflict.message": ({ annotation, key, existing, value }) =>
    `"@${annotation}" の "${key}" に異なる 2 つの値（"${existing}" と "${value}"）が指定されています。1 つの要素が持てる値は 1 つなので、"${value}" は無視されます`,
  "diagnostic.duplicateAnnotation.message": ({ annotation }) =>
    `"@${annotation}" が同じ要素に複数回書かれています。2 回目以降は効果を持ちません`,
  "diagnostic.duplicateFacetId.message": ({ facetId }) =>
    `facet "${facetId}" は既に宣言されています。参照が解決するのは最初の宣言です`,
};

export const vocabularyWarnings = {
  "tag-not-builtin": (params, t) => ({
    message: t("warning.tagNotBuiltin.message", {
      nodeId: params.nodeId,
      tag: params.tag,
    }),
    details: [t("warning.tagNotBuiltin.migrationNote")],
  }),
  "tag-not-applicable": (params, t) => ({
    message: t("warning.tagNotApplicable.message", {
      nodeId: params.nodeId,
      tag: params.tag,
      nodeKind: params.nodeKind,
      appliesTo: params.appliesTo.join(", "),
    }),
    details: [t("warning.tagNotApplicable.applicabilityNote")],
  }),
  "annotation-not-builtin": (params, t) => ({
    message: t("warning.annotationNotBuiltin.message", {
      nodeId: params.nodeId,
      annotation: params.annotation,
    }),
    details: [t("warning.annotationNotBuiltin.migrationNote")],
  }),
  "style-tag-selector-not-builtin": (params, t) => ({
    message: t("warning.styleTagSelectorNotBuiltin.message", {
      tag: params.tag,
      selector: params.selector,
    }),
    details: [t("warning.styleSelectorNotBuiltin.migrationNote")],
  }),
  "style-annotation-selector-not-builtin": (params, t) => ({
    message: t("warning.styleAnnotationSelectorNotBuiltin.message", {
      annotation: params.annotation,
      selector: params.selector,
    }),
    details: [t("warning.styleSelectorNotBuiltin.migrationNote")],
  }),
  "facet-not-declared": (params, t) => ({
    message: t("warning.facetNotDeclared.message", {
      subject: params.subject,
      facetId: params.facetId,
    }),
    details: [t("warning.facetNotDeclared.declarationNote")],
  }),
  "legend-ref-unresolved": (params, t) => ({
    message: t("warning.legendRefUnresolved.message", {
      target: params.target,
      legendTitle: params.legendTitle,
    }),
    details: [],
  }),
} satisfies WarningRenderers<VocabularyTranslations>;

export const vocabularyDiagnostics = {
  "annotation-possible-typo": (params, t) => t("diagnostic.annotationPossibleTypo.message", params),
  "annotation-param-unsupported": (params, t) =>
    t("diagnostic.annotationParamUnsupported.message", params),
  "annotation-param-value-unreadable": (params, t) =>
    t("diagnostic.annotationParamValueUnreadable.message", params),
  "annotation-param-conflict": (params, t) =>
    t("diagnostic.annotationParamConflict.message", params),
  "duplicate-annotation": (params, t) => t("diagnostic.duplicateAnnotation.message", params),
  "duplicate-facet-id": (params, t) => t("diagnostic.duplicateFacetId.message", params),
} satisfies DiagnosticRenderers<VocabularyTranslations>;
