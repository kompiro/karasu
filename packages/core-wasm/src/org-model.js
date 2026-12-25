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

/**
 * What `render_org_view` reads of a slice: `OrgViewSlice` of `org_view_extract.rs`, and
 * the teams and members of this one page. What is in a card is only counted. Beside it
 * the cards: a diff is known by the object of a team, as two may have one id.
 */
export function orgPageOf({ teams, focusedTeam, focusedPath, teamPaths }) {
  const nodes = tableOf();
  const cards = (focusedTeam?.children ?? teams).map((node) => ({
    node,
    place: nodes.placeOf(node),
    path: node.kind === "team" ? teamPaths?.get(node) : focusedPath?.concat(node.id),
  }));
  const slice = {
    teams: teams.map(nodes.placeOf),
    focusedTeam: focusedTeam ? nodes.placeOf(focusedTeam) : undefined,
    focusedPath,
    teamPaths: cards.flatMap(({ node, place, path }) =>
      node.kind === "team" && path ? [[place, path]] : [],
    ),
  };
  const rows = [...nodes.rows].map((node) => ({
    ...orgNodeOf(node),
    children: node.children?.map(nodes.placeOf),
  }));
  const inCards = nodes.rows.slice(rows.length).map(({ kind, id }) => ({ kind, id }));
  return { page: { org: { organizations: [], nodes: [...rows, ...inCards] }, slice }, cards };
}
