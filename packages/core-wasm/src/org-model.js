// The organizations of a `KrsFile` as tables: `OrgModel` of `org_model.rs` (#4257).
import { tableOf } from "./page.js";

/** What `OrgNode` has of a team or a member, but for what is in it. */
export function orgNodeOf({ kind, id, label, annotations, properties }) {
  const { owns, description, slack, github } = properties;
  return { kind, id, label, annotations, owns, description, slack, github };
}

/** The tables, and the objects behind their places. */
export function orgModelOf(organizations = []) {
  const nodes = tableOf();
  const open = organizations.flatMap(({ teams }) => teams).reverse();
  while (open.length > 0) {
    const node = open.pop();
    if (nodes.has(node)) continue;
    nodes.placeOf(node);
    const children = node.children ?? [];
    for (let at = children.length - 1; at >= 0; at--) open.push(children[at]);
  }
  return {
    org: {
      organizations: organizations.map(({ id, label, teams }) => ({
        ...{ id, label },
        teams: teams.map(nodes.placeOf),
      })),
      nodes: nodes.rows.map((node) => ({
        ...orgNodeOf(node),
        children: node.children?.map(nodes.placeOf),
      })),
    },
    tables: { organizations, orgNodes: nodes.rows },
  };
}
