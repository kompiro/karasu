import type { Diagnostic, ImportEntry, KrsFile, KrsNode, SystemNode } from "../types/ast.js";
import { needsQuotes } from "../formatter/quote-id.js";
import { nodePathKey } from "../parser/node-path.js";
import type { DeployOrgMerge } from "./deploy-org-merge.js";
import type { NodeArrival } from "./node-arrival.js";

interface Pending {
  importedFile: KrsFile;
  entry: ImportEntry;
  /** The path as the `import` line writes it. */
  path: string;
  /** Whether a `system` or a deploy unit of that id landed when the line was read. */
  landed: boolean;
}

/** The children of `system` that have an id: one block can declare it twice. */
interface Holder {
  system: SystemNode;
  nodes: KrsNode[];
}

/**
 * The bare-id entries (`import { Foo }`) of one file's imports.
 *
 * Where such an entry puts a node depends on the systems the file has, and on
 * what they declare and point at. So a node that goes into a `system`, or can,
 * waits until every other import of the file is merged: placed when its line is
 * read, the order of the lines would decide where it goes (#4047). A whole
 * `system` and a deploy unit need no place that is there already, and land at
 * their line.
 */
export class BareIdImports {
  private pending: Pending[] = [];
  /** {@link holdersOf}, by the imported file and the id: an id can be named very many times. */
  private holders = new WeakMap<KrsFile, Map<string, Holder[]>>();

  constructor(
    private readonly mergedFile: KrsFile,
    private readonly arrival: NodeArrival,
    private readonly deployOrg: DeployOrgMerge,
    private readonly report: (diagnostic: Diagnostic) => void,
  ) {}

  /** Takes in one entry, in the order of the lines. */
  read(importedFile: KrsFile, entry: ImportEntry, path: string): void {
    const id = entry.path[0];
    let landed = false;
    for (const system of importedFile.systems) {
      if (system.id !== id) continue;
      this.arrival.landSystem(this.mergedFile, system);
      landed = true;
    }
    for (const deploy of importedFile.deploys) {
      const units = deploy.nodes.filter((n) => n.id === id);
      if (units.length === 0) continue;
      this.deployOrg.landDeployUnits(this.mergedFile, deploy, units);
      landed = true;
    }
    const waits =
      this.holdersOf(importedFile, id).length > 0 ||
      this.arrival.servicesNamed(importedFile, id).length > 0;
    if (waits) this.pending.push({ importedFile, entry, path, landed });
    if (landed || waits) return;
    this.report({
      severity: "error",
      code: "import-id-not-found",
      params: { id, path },
      // The entry's range, not the statement's: `import { A, B }` where only
      // `B` is missing must underline `B` (#2582 review).
      loc: entry.loc,
    });
  }

  /**
   * Places what waited, once every other import of the file is merged: first the
   * nodes that go into the `system` of their own file, then the top-level
   * services. Such a node can be, or point at, the service a definition is for,
   * so in one pass the lines would still decide where the definition goes.
   */
  place(): void {
    const inSystem = this.pending.map((p) => this.placeInSystems(p));
    for (const [i, { importedFile, entry, path, landed }] of this.pending.entries()) {
      const asService = this.placeServices(importedFile, entry.path[0]);
      if (!landed && !inSystem[i] && !asService) this.reportNotPlaced(importedFile, entry, path);
    }
  }

  /** `false` where the file has no system of the id the node's own system has. */
  private placeInSystems({ importedFile, entry }: Pending): boolean {
    let placed = false;
    for (const { system, nodes } of this.holdersOf(importedFile, entry.path[0])) {
      for (const node of nodes) {
        // Looked up for each: landing can put a copy in the place of the block.
        const held = this.mergedFile.systems.find((s) => s.id === system.id);
        if (!held) break;
        this.arrival.landInSystem(this.mergedFile, held, system, node);
        placed = true;
      }
    }
    return placed;
  }

  /** `false` where the imported file has no top-level service of that id. */
  private placeServices(importedFile: KrsFile, id: string): boolean {
    const services = this.arrival.servicesNamed(importedFile, id);
    for (const service of services) {
      // A top-level service where no system has a place for it.
      if (!this.arrival.landDefinition(this.mergedFile, service)) {
        this.arrival.landTopLevel(this.mergedFile, this.mergedFile.services, service);
      }
    }
    return services.length > 0;
  }

  private reportNotPlaced(importedFile: KrsFile, entry: ImportEntry, path: string): void {
    const id = entry.path[0];
    const systems = this.holdersOf(importedFile, id).map((h) => h.system);
    // An entry is made of bare ids, so none is given for an id that needs quotes.
    const { id: systemId } = systems.find((s) => !needsQuotes(s.id)) ?? systems[0];
    const target = needsQuotes(systemId) ? undefined : nodePathKey([systemId, id]);
    this.report({
      severity: "warning",
      code: "import-target-not-placed",
      params: { id, path, systemId, ...(target !== undefined ? { target } : {}) },
      loc: entry.loc,
    });
  }

  /** The systems of `importedFile` with a child of that id. */
  private holdersOf(importedFile: KrsFile, id: string): Holder[] {
    const known = this.holders.get(importedFile) ?? new Map<string, Holder[]>();
    this.holders.set(importedFile, known);
    let holders = known.get(id);
    if (!holders) {
      holders = importedFile.systems
        .map((system) => ({ system, nodes: system.children.filter((c) => c.id === id) }))
        .filter(({ nodes }) => nodes.length > 0);
      known.set(id, holders);
    }
    return holders;
  }
}
