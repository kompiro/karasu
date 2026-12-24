// Turns the JSON of a parse back into a `ParseResult`. What JSON cannot hold is
// at known fields: a generic reviver costs more than the parse.

const setsOf = (entries) => new Map(entries.map(([key, values]) => [key, new Set(values)]));

export function restoreKrsFile({ value, indexes, diagnostics }, parseUrlScheme) {
  value.ownerIndex = new Map(indexes.ownerIndex);
  value.ownerTeamKeys = new Map(indexes.ownerTeamKeys);
  value.boundaryMembership = new Map(indexes.boundaryMembership);
  value.scopedBoundaryMembership = new Map(
    indexes.scopedBoundaryMembership.map(([scope, members]) => [scope, new Map(members)]),
  );
  value.facetIndex = setsOf(indexes.facetIndex);
  value.facetIndexByPath = setsOf(indexes.facetIndexByPath);
  // The path a bare id leads to is the first ranked one, and the same array.
  value.nodePathIndex = new Map(indexes.nodePathRanking.map(([id, [first]]) => [id, first]));
  value.nodePathRanking = new Map(indexes.nodePathRanking);
  // Filled by the import resolver.
  value.nodeFileIndex = new Map();
  value.nodeFileIndexByPath = new Map();
  value.orgFileIndexByPath = new Map();
  for (const { code, params } of diagnostics) {
    // The scheme is read where the URL was judged, on the host.
    if (code === "link-url-scheme-not-allowed") params.scheme = parseUrlScheme(params.url) ?? "";
  }
  return { value, diagnostics };
}

/** What `StyleParser` calls a sheet that was given no id. */
const ANONYMOUS_SHEET_ID = "<anonymous>";

export function restoreStyleSheet(
  { ruleSets, trailingTrivia, diagnostics },
  sheetId = ANONYMOUS_SHEET_ID,
) {
  const rules = [];
  for (const set of ruleSets) {
    for (const node of Object.values(set.valueNodes)) restoreInfinity(node);
    const last = set.selectors.length - 1;
    set.selectors.forEach((selector, at) => {
      rules.push({
        selector,
        properties: { ...set.properties },
        specificity: set.specificities[at],
        sourceIndex: rules.length,
        loc: set.loc,
        declarationLocs: { ...set.declarationLocs },
        sheetId,
        leadingTrivia: at === 0 ? set.leadingTrivia : [],
        trailingTrivia: at === last ? set.trailingTrivia : [],
        declarationTrivia: at === 0 ? set.declarationTrivia : {},
        valueNodes: { ...set.valueNodes },
      });
    });
  }
  return { value: { rules, sheetId, trailingTrivia }, diagnostics };
}

/** A number past the range of a double arrives as `null`. */
function restoreInfinity(node) {
  if (node.value === null) node.value = node.raw.startsWith("-") ? -Infinity : Infinity;
  else node.items?.forEach(restoreInfinity);
}
