/** The function that compares two models, by the `diagramType` the unit is given. */
export const DIFFS = {
  system: "compileSystemDiff",
  deploy: "compileDeployDiff",
  org: "compileOrgDiff",
  all: "buildAllViewsSvgDiffProject",
} as const;
