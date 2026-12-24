// Turns the JSON of a `.krs` parse back into a `ParseResult`. The Maps and Sets
// are at known fields: a generic reviver costs more than the parse.

const setsOf = (entries) => new Map(entries.map(([key, values]) => [key, new Set(values)]));

export function restoreKrsFile({ value, indexes, diagnostics }, parseUrlScheme) {
  value.ownerIndex = new Map(indexes.ownerIndex);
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
  for (const { code, params } of diagnostics) {
    // The scheme is read where the URL was judged, on the host.
    if (code === "link-url-scheme-not-allowed") params.scheme = parseUrlScheme(params.url) ?? "";
  }
  return { value, diagnostics };
}
