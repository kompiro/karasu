// The deploy blocks of a `KrsFile` as tables: `DeployModel` of `deploy_model.rs` (#4257).
import { tableOf } from "./page.js";

/** What `DeployUnit` has of a unit. */
function unitOf({ kind, id, label, properties }) {
  const { runtime, type, image, schedule, realizes } = properties;
  return {
    ...{ kind, id, label },
    properties: {
      ...{ runtime, type, image, schedule },
      realizes: realizes?.map(({ path }) => ({ path })),
    },
  };
}

/** The tables, and the objects behind their places. */
export function deployModelOf(deploys = []) {
  const units = tableOf();
  const blocks = deploys.map(({ id, label, nodes }) => ({
    ...{ id, label },
    units: nodes.map(units.placeOf),
  }));
  return {
    deploy: { blocks, units: units.rows.map(unitOf) },
    tables: { deploys, units: units.rows },
  };
}

/** What `render_deploy` reads of a slice: its units are places in the table beside it. */
export function deployPageOf(slice) {
  const units = tableOf();
  const containers = slice.containers.map((container) => ({
    ...container,
    units: container.units.map(units.placeOf),
  }));
  const unclassifiedUnits = slice.unclassifiedUnits.map(units.placeOf);
  return {
    slice: { ...slice, containers, unclassifiedUnits },
    deploy: { blocks: [], units: units.rows.map(unitOf) },
  };
}
