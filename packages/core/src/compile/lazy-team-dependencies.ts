import type { KrsFile } from "../types/ast.js";
import {
  extractTeamDependencies,
  type TeamDependencyReport,
} from "../view/team-dependency-extract.js";

/**
 * Attach `teamDependencies` to `result` as an accessor that derives on first
 * read and caches after.
 *
 * Defined **on the result object**, never spread onto it: object spread reads
 * every own enumerable property, so `{ ...carrier }` invokes the getter and
 * copies a plain value — the derivation would run on every org compile and the
 * laziness would be silently undone. `enumerable` and `configurable` keep the
 * shape a plain reader expects; a later spread or `JSON.stringify` of the
 * result does materialize it, which is the honest behaviour for a field the
 * type says is always there.
 */
export function withLazyTeamDependencies<T extends object>(
  result: T,
  krsFile: KrsFile,
): T & { teamDependencies: TeamDependencyReport } {
  let cached: TeamDependencyReport | undefined;
  return Object.defineProperty(result, "teamDependencies", {
    get: () => (cached ??= extractTeamDependencies(krsFile)),
    enumerable: true,
    configurable: true,
  }) as T & { teamDependencies: TeamDependencyReport };
}
