import type { DeployBlock, Diagnostic, KrsFile, OrganizationBlock } from "../types/ast.js";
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
  /** The units and teams already reported as colliding in each block. */
  private collisions = new WeakMap<object, WeakSet<object>>();

  constructor(
    private readonly reconciler: PropertyReconciler,
    private readonly report: (diagnostic: Diagnostic) => void,
  ) {}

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
    for (const team of source.teams) {
      if (target.teams.includes(team)) continue;
      if (target.teams.some((t) => t.id === team.id)) {
        if (!this.isNewCollision(target, team)) continue;
        // The one left out is the one to change, and may be in another file
        // (as `duplicate-node-in-system`, ADR-4048).
        this.report({
          severity: "error",
          code: "duplicate-team-in-organization",
          params: { teamId: team.id, orgId: target.id },
          loc: team.loc,
        });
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

  /**
   * Whether `declaration` colliding in `block` is news, so a unit or team that
   * reaches one file's merge through two imports is reported once, as
   * `BlockOwnership.isNewCollision` does for a system's nodes. `block` is the
   * merging file's own block: another file's merge reports its own collision.
   */
  private isNewCollision(block: object, declaration: object): boolean {
    const known = this.collisions.get(block) ?? new WeakSet<object>();
    if (known.has(declaration)) return false;
    this.collisions.set(block, known.add(declaration));
    return true;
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
   * The report points at the unit left out, which may be in another file, as
   * the parser's points at the repeat (#4183).
   */
  private mergeDeployUnits(target: DeployBlock, units: readonly DeployUnit[]): void {
    const seenInSource = new Set<string>();
    for (const unit of units) {
      if (seenInSource.has(unit.id)) continue;
      seenInSource.add(unit.id);
      if (target.nodes.includes(unit)) continue;
      if (target.nodes.some((n) => n.id === unit.id)) {
        if (!this.isNewCollision(target, unit)) continue;
        this.report({
          severity: "error",
          code: "duplicate-node-in-deploy",
          params: { nodeId: unit.id, deployId: target.id },
          loc: unit.loc,
        });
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
