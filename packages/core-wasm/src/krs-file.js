// A whole `KrsFile` for the Rust: `KrsFile` of `krs_file.rs` (#4257).
import { deployModelOf } from "./deploy-model.js";
import { modelOf } from "./model.js";
import { orgModelOf } from "./org-model.js";

/** What `FacetBlock` has of a facet. */
const facetOf = ({ id, label, properties: { description, links } }) => ({
  ...{ id, label, description },
  links: links.map((link) => ({ url: link.url, label: link.label })),
});

/** The entries of a map in its order, with a map or a set in it as a list, too. */
const entriesOf = (map) =>
  map &&
  [...map].map(([key, value]) => [
    key,
    value instanceof Map || value instanceof Set ? [...value] : value,
  ]);

/** What `FileIndexes` has: what the parser and the imports worked out of the file. */
function indexesOf(file) {
  const { ownerTeamKeys, boundaryMembership, scopedBoundaryMembership } = file;
  const { facetIndex, facetIndexByPath, nodePathIndex, nodePathRanking } = file;
  const maps = {
    ...{ ownerTeamKeys, boundaryMembership, scopedBoundaryMembership },
    ...{ facetIndex, facetIndexByPath, nodePathIndex, nodePathRanking },
  };
  return Object.fromEntries(Object.entries(maps).map(([name, map]) => [name, entriesOf(map)]));
}

/** The file, and the tables of the objects behind its places. */
export function krsFileOf(file) {
  const { model, lists, boundaries, tables } = modelOf(file);
  const { deploy, tables: deployTables } = deployModelOf(file.deploys);
  const { org, tables: orgTables } = orgModelOf(file.organizations);
  return {
    file: {
      ...{ model, lists, boundaries, deploy, org },
      facets: file.facets?.map(facetOf),
      legends: file.legends?.map(({ scope, title, entries }) => ({ scope, title, entries })),
      indexes: indexesOf(file),
    },
    tables: { ...tables, ...deployTables, ...orgTables },
  };
}
