import { parse as parseYaml } from "yaml";
import { YAML_OPTIONS } from "./yaml-options.js";
import { canonicalReference } from "./identifier.js";
import type { OnTranslateWarning } from "./warnings.js";

/**
 * Parses `karasu.map.yaml` content into a map from deploy unit name →
 * service name(s). Returns an empty map when the content is missing or not a
 * YAML object. Locating and reading the file is the host's responsibility —
 * this function only parses already-read text so it stays browser-portable.
 */
export function parseMapFile(content: string | undefined): Map<string, string[]> {
  const result = new Map<string, string[]>();
  if (!content) return result;
  const doc = parseYaml(content, YAML_OPTIONS) as Record<string, unknown>;
  if (!doc || typeof doc !== "object") return result;
  for (const [key, value] of Object.entries(doc)) {
    if (typeof value === "string") {
      result.set(key, splitRealizes(value));
    } else if (Array.isArray(value)) {
      result.set(
        key,
        value.filter((v): v is string => typeof v === "string"),
      );
    }
  }
  return result;
}

/**
 * Splits a comma-separated realizes string into an array.
 * "OrderService,InventoryService" → ["OrderService", "InventoryService"]
 */
export function splitRealizes(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Converts a kebab-case name to PascalCase.
 * "order-service" → "OrderService"
 * "my-api-server" → "MyApiServer"
 */
export function kebabToPascal(name: string): string {
  return name
    .split("-")
    .filter(Boolean)
    .map((seg) => seg.charAt(0).toUpperCase() + seg.slice(1))
    .join("");
}

type RealizesResult = { resolved: true; services: string[] } | { resolved: false };

/**
 * Resolves realizes for a deploy unit using the 3-stage strategy:
 * 1. Explicit label annotation (`karasu/realizes`)
 * 2. karasu.map.yaml lookup
 * 3. Naming convention heuristic (kebab-case → PascalCase)
 *
 * Returns resolved=false if none of the strategies produce a result.
 */
export function resolveRealizes(
  unitName: string,
  labelAnnotation: string | undefined,
  mapFile: Map<string, string[]>,
): RealizesResult {
  // Stage 1: explicit label
  if (labelAnnotation) {
    const services = splitRealizes(labelAnnotation);
    if (services.length > 0) return { resolved: true, services };
  }

  // Stage 2: karasu.map.yaml
  const mapped = mapFile.get(unitName);
  if (mapped && mapped.length > 0) return { resolved: true, services: mapped };

  // Stage 3: naming heuristic (only apply when name contains a hyphen). The
  // guess is made a reference here, so realizesLines does not report a name
  // the user never wrote (`2fa-svc` → `_2faSvc`, `web-}` → `Web`).
  if (unitName.includes("-")) {
    const guess = canonicalReference(kebabToPascal(unitName));
    if (guess !== undefined) return { resolved: true, services: [guess.ref] };
  }

  return { resolved: false };
}

/**
 * The resolved targets as `.krs` references. A target comes from a label, the
 * map file or the unit name, none of which karasu controls, so each goes
 * through canonicalReference (#3790): a target that is already a reference is
 * kept as written, one that is not (`Foo }`) is canonicalized with a warning,
 * since it may no longer name the node meant, and one with nothing usable is
 * dropped with a warning. Targets that end up the same are emitted once.
 */
function realizesTargets(
  unitName: string,
  services: readonly string[],
  onWarning?: OnTranslateWarning,
): string[] {
  const targets: string[] = [];
  for (const raw of services) {
    const canonical = canonicalReference(raw);
    if (canonical === undefined) {
      onWarning?.({ code: "realizes-target-ignored", params: { unitName, target: raw } });
      continue;
    }
    const target = canonical.ref;
    if (!canonical.exact) {
      onWarning?.({
        code: "realizes-target-rewritten",
        params: { unitName, target: raw, emitted: target },
      });
    }
    if (!targets.includes(target)) targets.push(target);
  }
  return targets;
}

/**
 * Emits `realizes` lines for a resolved result, or a TODO comment.
 * Reports a warning through `onWarning` when unresolved — the CLI routes it to
 * stderr, the App surfaces it in the UI.
 */
export function realizesLines(
  unitName: string,
  result: RealizesResult,
  onWarning?: OnTranslateWarning,
): string[] {
  if (result.resolved) {
    const targets = realizesTargets(unitName, result.services, onWarning);
    if (targets.length > 0) return targets.map((s) => `    realizes ${s}`);
  }
  onWarning?.({ code: "realizes-unresolved", params: { unitName } });
  return [
    `    // TODO: realizes ? — could not resolve from naming convention`,
    `    // Add karasu/realizes label or karasu.map.yaml entry`,
  ];
}
