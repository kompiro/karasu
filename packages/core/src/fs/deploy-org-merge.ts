import type { DeployBlock, Diagnostic, KrsFile, OrganizationBlock } from "../types/ast.js";
import { CollisionReports } from "./collision-reports.js";
import type { PropertyReconciler } from "./property-reconcile.js";

type DeployUnit = DeployBlock["nodes"][number];

/**
 * Merges imported `deploy` and `organization` blocks into a file's merged model,
 * reopening the same-id block it already holds (S3).
 *
 * Writes only into blocks `owner`'s merge made (#3847, TPL-3847). A block that
 * landed through an import is the imported file's cached resolution, shared by
 * every file that imports it, and a file's own block is as parsed. Before the
 * first write, a copy with lists of its own takes its place in `owner`, and
 * keeps the declaration's provenance (`PropertyReconciler.inherit`).
 *
 * A copy holds everything its source does, so the source arriving again adds
 * nothing. Two files' copies of one block meet as one: their units and teams
 * are the same objects, never copied, and identity dedups them.
 *
 * One instance per `resolve()`.
 */
export class DeployOrgMerge {
  private ownerOf = new WeakMap<object, KrsFile>();
  private copyOf = new WeakMap<object, object>();
  private readonly collisions: CollisionReports<DeployUnit | OrganizationBlock["teams"][number]>;

  constructor(
    private readonly reconciler: PropertyReconciler,
    report: (diagnostic: Diagnostic) => void,
  ) {
    this.collisions = new CollisionReports(report);
  }

  /**
   * Once `entry`, the file asked for, is merged: puts together the links of its
   * reopened organizations, and reports the units and teams that collided.
   */
  complete(entry: KrsFile): void {
    for (const org of entry.organizations.filter((o) => this.reconciler.lacksEntries(o))) {
      const own = this.writable(entry, entry.organizations, org, copyOrganization);
      this.reconciler.gatherLists(own);
    }
    this.collisions.flush(entry);
  }

  /** A whole-file import of `source`. */
  landDeploy(owner: KrsFile, source: DeployBlock): void {
    const held = owner.deploys.find((d) => d.id === source.id);
    if (!held) {
      owner.deploys.push(source);
      return;
    }
    if (this.isCopyOf(held, source)) return;
    const target = this.writable(owner, owner.deploys, held, copyDeploy);
    this.reconciler.reconcileLabel(target, source);
    this.mergeDeployUnits(target, source.nodes);
  }

  /** A named import of `units`, of `source`. */
  landDeployUnits(owner: KrsFile, source: DeployBlock, units: readonly DeployUnit[]): void {
    const held = owner.deploys.find((d) => d.id === source.id);
    let target: DeployBlock;
    if (held) {
      target = this.writable(owner, owner.deploys, held, copyDeploy);
      // The units bring their deploy's `label`, as a whole-file import does (S4, #3720).
      this.reconciler.reconcileLabel(target, source);
    } else {
      target = { ...source, nodes: [] };
      this.reconciler.inherit(target, source);
      this.ownerOf.set(target, owner);
      owner.deploys.push(target);
    }
    this.mergeDeployUnits(target, units);
  }

  /** A whole-file import of `source`. */
  landOrganization(owner: KrsFile, source: OrganizationBlock): void {
    const held = owner.organizations.find((o) => o.id === source.id);
    if (!held) {
      owner.organizations.push(source);
      return;
    }
    if (this.isCopyOf(held, source)) return;
    const target = this.writable(owner, owner.organizations, held, copyOrganization);
    this.reconciler.reconcileLabel(target, source);
    this.reconciler.reconcileDescription(target, source);
    this.reconciler.unionLinks(target, source);
    for (const team of source.teams) {
      if (target.teams.includes(team)) continue;
      const kept = target.teams.find((t) => t.id === team.id);
      if (kept) {
        this.collisions.add(
          ["organization", target.id, team.id],
          {
            severity: "error",
            code: "duplicate-team-in-organization",
            params: { teamId: team.id, orgId: target.id },
          },
          kept,
          team,
        );
      } else {
        target.teams.push(team);
      }
    }
  }

  /** `block`, an entry of `list`, as a block `owner`'s merge may write into. */
  private writable<T extends object>(owner: KrsFile, list: T[], block: T, copy: (b: T) => T): T {
    if (this.ownerOf.get(block) === owner) return block;
    const own = copy(block);
    this.reconciler.inherit(own, block);
    this.ownerOf.set(own, owner);
    this.copyOf.set(own, block);
    list[list.indexOf(block)] = own;
    return own;
  }

  /** Whether `block` is `other` or a copy of it (of a copy…). */
  private isCopyOf(block: object, other: object): boolean {
    for (let b: object | undefined = block; b !== undefined; b = this.copyOf.get(b)) {
      if (b === other) return true;
    }
    return false;
  }

  /**
   * Merges one source block's units into `target`, reporting only the
   * collisions **the merge itself creates**.
   *
   * An id repeated inside one source block was already reported when that file
   * was parsed (`collectDeployNodeIds`), so pushing both copies here would say
   * it twice for one mistake. Folding the source-local repeat first leaves each
   * collision reported by exactly one layer: the parser owns what one file can
   * see, the merge owns what only the merged model can.
   *
   * **Both import forms go through here** (#2713): one rule with two
   * implementations is what drifted (TPL-1720). The `includes` check is not the
   * id conflict: it catches the *identical object* arriving twice, which
   * `import { app, app }` does, and which would otherwise be reported as a
   * conflict with itself.
   *
   * Where the report points, and that other files' merges do not repeat it, is
   * {@link CollisionReports}' to decide (#4183).
   */
  private mergeDeployUnits(target: DeployBlock, units: readonly DeployUnit[]): void {
    const seenInSource = new Set<string>();
    for (const unit of units) {
      if (seenInSource.has(unit.id)) continue;
      seenInSource.add(unit.id);
      if (target.nodes.includes(unit)) continue;
      const held = target.nodes.find((n) => n.id === unit.id);
      if (held) {
        this.collisions.add(
          ["deploy", target.id, unit.id],
          {
            severity: "error",
            code: "duplicate-node-in-deploy",
            params: { nodeId: unit.id, deployId: target.id },
          },
          held,
          unit,
        );
      } else {
        target.nodes.push(unit);
      }
    }
  }
}

function copyDeploy(block: DeployBlock): DeployBlock {
  return { ...block, nodes: [...block.nodes] };
}

function copyOrganization(block: OrganizationBlock): OrganizationBlock {
  return { ...block, properties: { ...block.properties }, teams: [...block.teams] };
}
