// The calls of the renderers beside the system view as plain values (#4257).
import { copy, isObject, ownStyles, type Json } from "./render-call.ts";
import type { CoreParts } from "./units.ts";

/** The options without the sink, and with what a legend reads only when there is one. */
function ownOptions(options: Json | undefined): Json | undefined {
  if (options === undefined) return undefined;
  const { diagnosticSink: _, styleSheets, legendUsage, ...rest } = options;
  const legends = (rest.legends as unknown[] | undefined)?.length
    ? { styleSheets, legendUsage }
    : {};
  return { ...rest, ...legends };
}

export function captureDeploy(args: unknown[]): { args: unknown[] } {
  const [slice, styles, display, options] = args as [
    unknown,
    Json,
    unknown,
    Json | undefined,
  ];
  return {
    args: [slice, ownStyles(styles, slice), display, ownOptions(options)],
  };
}

/** A test's own call of `layoutDeploy()`, as the call of `renderDeploy()` that lays out the same. */
export function captureDeployLayout(
  args: unknown[],
  core: CoreParts,
): { args: unknown[] } | undefined {
  const [slice, labels] = args as [unknown, Json | undefined];
  // `renderDeploy()` itself is calling, and is written down already: it names both captions always.
  if (labels && "jobBand" in labels && labels.jobBand === undefined)
    return undefined;
  const emptyLabels = labels && {
    deployJobBand: labels.jobBand,
    deployUnclassified: labels.unclassified,
  };
  return captureDeploy([
    slice,
    core.blankStyles,
    undefined,
    emptyLabels && { emptyLabels },
  ]);
}

/** The organization view looks up a team's path and diff state by the team object itself. */
export function captureOrg(args: unknown[]): { args: unknown[] } {
  const [slice, styles, display, links, options] = args as [
    Json,
    Json,
    unknown,
    unknown,
    Json | undefined,
  ];
  const same = new Map<unknown, number>();
  for (const byTeam of [slice.teamPaths, options?.teamDiffState]) {
    if (!(byTeam instanceof Map)) continue;
    for (const team of byTeam.keys())
      if (isObject(team) && !same.has(team)) same.set(team, same.size);
  }
  return {
    args: [
      copy(slice, same),
      ownStyles(styles, slice),
      display,
      links,
      copy(ownOptions(options), same),
    ],
  };
}

export function captureOrgTree(args: unknown[]): { args: unknown[] } {
  const [organizations, expanded, options] = args as [
    unknown,
    unknown,
    Json | undefined,
  ];
  const styles = options?.styles as Json | undefined;
  return {
    args: [
      organizations,
      expanded,
      options && {
        ...options,
        ...(styles && { styles: ownStyles(styles, organizations) }),
      },
    ],
  };
}
