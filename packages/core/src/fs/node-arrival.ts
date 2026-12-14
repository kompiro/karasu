import type { Diagnostic, InfraKind, KrsFile, KrsNode, SystemNode } from "../types/ast.js";
import { createEmptyKrsFile, INFRA_KIND_SET } from "../types/ast.js";
import { BlockOwnership } from "./block-ownership.js";
import { INFRA_UNION_FIELDS, type InfraUnionField, unionFacets } from "./infra-merge.js";
import { comesWithChild, isSameEdge, topLevelHomes, touchesChild } from "./merge-identity.js";
import type { PropertyReconciler } from "./property-reconcile.js";
import { TopLevelIndex } from "./top-level-index.js";

/**
 * Puts an imported node where it belongs in a file's merged model, and decides
 * what happens when the model already holds a node with its id (#4048). The
 * import forms decide what arrives and where; the rule for meeting a node that
 * is already there is here, once:
 *
 * - A node a path import goes *through* is a place: it is entered, and only the
 *   node the path names is added under it.
 * - A node that arrives whole meets the body already there. No body: it is
 *   filled. The same declaration's: what either side lacks is added. Another
 *   declaration's: a collision, reported there, and the first one stays.
 * - A `service` declared without content is no body (ADR-412): whichever side it
 *   is on, the two become one, and it keeps its tags and annotations.
 * - What arrives under a node that is already there meets its siblings by the
 *   same rule, so one child that collides does not keep the others out.
 *
 * A `system` (S3) and an infra block (S4.5) merge with another declaration
 * instead of colliding. Top-level services, clients and domains of different
 * declarations stand side by side.
 *
 * Writes only into blocks `owner`'s merge made — see {@link BlockOwnership}.
 * One instance per `resolve()`.
 */
export class NodeArrival {
  private readonly blocks: BlockOwnership;
  /** Of the files being merged: {@link finish} drops a file's. */
  private indexes = new WeakMap<readonly KrsNode[], TopLevelIndex>();
  /** {@link servicesNamed}, by the file that is done and the id. */
  private named = new WeakMap<KrsFile, Map<string, KrsNode[]>>();

  /** `inherit` carries what the resolver records per node over to a copy of it. */
  constructor(
    private readonly reconciler: PropertyReconciler,
    private readonly report: (diagnostic: Diagnostic) => void,
    inherit: (copy: KrsNode, source: KrsNode) => void,
  ) {
    this.blocks = new BlockOwnership(inherit);
  }

  /** {@link BlockOwnership.recordDeclarations}, of every file that was loaded. */
  recordDeclarations(files: Iterable<KrsFile>): void {
    for (const file of files) this.blocks.recordDeclarations(file);
  }

  // ─── Top level ────────────────────────────────────────────────────────────

  /**
   * Adds an imported `system` to `owner`, reopening the same-id one it already
   * holds. Both import forms go through here (#3801): a block pushed beside the
   * one already held would be drawn twice.
   */
  landSystem(owner: KrsFile, source: SystemNode): void {
    const held = owner.systems.find((s) => s.id === source.id);
    if (!held) {
      owner.systems.push(source);
      return;
    }
    // Only the same object is skipped. A copy of `source` can lack a child of it:
    // a definition can replace the body of a service (#4044), and the two collide.
    if (held === source) return;
    const target = this.blocks.writable(owner, owner.systems, held);
    this.mergeScopedBoundaries(target, source);
    this.reconciler.reconcileLabel(target, source);
    this.reconciler.reconcileDescription(target, source);
    this.landChildren(owner, target, source);
    this.mergeEdges(target, source);
  }

  /** Adds a top-level service / client / domain, or merges it into the node it belongs to. */
  landTopLevel<T extends KrsNode>(owner: KrsFile, list: T[], incoming: T): void {
    const index = this.indexOf(list);
    const position = index.find(incoming);
    if (position !== undefined && this.fold(owner, list, list[position], incoming, position)) {
      index.add(position, incoming);
    } else {
      list.push(incoming);
    }
  }

  /** Adds a top-level `database` / `queue` / `storage`, reopening the same-id one (S4.5). */
  landTopLevelInfra<T extends KrsNode>(owner: KrsFile, list: T[], incoming: T): void {
    const held = list.find((n) => n.id === incoming.id);
    if (held) this.fold(owner, list, held, incoming);
    else list.push(incoming);
  }

  /**
   * Puts the node a path import names, with its subtree, under the chain of
   * ancestors `[root, …]` that leads to it, making the ones that are missing.
   */
  landChain(owner: KrsFile, chain: KrsNode[]): void {
    const root = chain[0];
    const leaf = chain[chain.length - 1];
    const home = topLevelHomes(owner).get(root.kind);
    if (home === undefined) return;

    let parent: KrsNode;
    if (root.kind === "system" || isInfra(root)) {
      parent = this.enter(
        owner,
        home,
        home.find((n) => n.id === root.id),
        root,
      );
    } else {
      const index = this.indexOf(home);
      const position = index.find(root);
      parent = this.enter(owner, home, position === undefined ? undefined : home[position], root);
      if (position !== undefined) index.add(position, root);
    }
    for (const ancestor of chain.slice(1, -1)) {
      const there = parent.children.find((c) => c.id === ancestor.id);
      parent = this.enter(owner, parent.children, there, ancestor);
    }

    if (isInfra(parent)) this.landInfraLeaf(parent, leaf);
    else this.landNamedChild(owner, parent, leaf);
  }

  /** `owner` takes in nothing more. Its model is kept, so its indexes have to be let go. */
  finish(owner: KrsFile): void {
    for (const list of topLevelHomes(owner).values()) this.indexes.delete(list);
  }

  /**
   * Puts together the facets of the services of `entry`, the file that was asked
   * for. The results of the files it imports keep what each block arrived with.
   */
  gatherFacets(entry: KrsFile): void {
    for (const system of entry.systems) this.gatherFacetsIn(entry, system);
    this.gatherFacetsIn(entry);
  }

  private gatherFacetsIn(entry: KrsFile, system?: SystemNode): void {
    const services: KrsNode[] = system?.children ?? entry.services;
    const gathered = services.map((s) => s.kind === "service" && this.blocks.facetsOf(s));
    let list = services;
    gathered.forEach((facets, i) => {
      if (!facets || facets === services[i].facets) return;
      if (system && list === services) {
        list = this.blocks.writable(entry, entry.systems, system).children;
      }
      this.blocks.restatable(entry, list, list[i], i).facets = facets;
    });
  }

  private indexOf(list: readonly KrsNode[]): TopLevelIndex {
    const index = this.indexes.get(list) ?? new TopLevelIndex(this.blocks, list);
    this.indexes.set(list, index);
    return index;
  }

  // ─── Under a system ───────────────────────────────────────────────────────

  /** Adds a child named by its bare id, with the edges its own system gives it. */
  landInSystem(owner: KrsFile, held: SystemNode, sourceSystem: KrsNode, node: KrsNode): void {
    const target = this.blocks.writable(owner, owner.systems, held);
    this.landNamedChild(owner, target, node);
    for (const edge of sourceSystem.edges) {
      if (!comesWithChild(edge, sourceSystem, node.id)) continue;
      if (!target.edges.some((e) => isSameEdge(e, edge))) target.edges.push(edge);
    }
  }

  /**
   * The top-level services an import that names `id` takes from `source`. Those
   * without content say one thing together and arrive as one: each would be
   * merged into every system that has the service, for every file that names it.
   */
  servicesNamed(source: KrsFile, id: string): KrsNode[] {
    const known = this.named.get(source) ?? new Map<string, KrsNode[]>();
    this.named.set(source, known);
    let services = known.get(id);
    if (!services) {
      services = source.services.filter((s) => s.id === id);
      const repeated = new Set(
        services.filter((s) => !this.blocks.bodyOf(s) && s.children.length === 0),
      );
      if (repeated.size > 1) services = this.joined(services, repeated);
      known.set(id, services);
    }
    return services;
  }

  private joined(services: KrsNode[], repeated: ReadonlySet<KrsNode>): KrsNode[] {
    const [first, ...others] = repeated;
    // An owner of its own, so that nothing is written into the file's services.
    const one = this.blocks.restatable(createEmptyKrsFile(), [first], first);
    for (const other of others) this.mergeNaming(one, one, other);
    return services.flatMap((s) => (s === first ? [one] : repeated.has(s) ? [] : [s]));
  }

  /**
   * Puts a top-level `definition` into every system that declares the service
   * without content or has an edge from or to it (ADR-412). Where none does, into those
   * where only parts of one arrived: a system that merely collected some is not
   * asking for the rest. One with content of its own has it replaced either way
   * (#4044). `false` when no system has any of them.
   */
  landDefinition(owner: KrsFile, definition: KrsNode): boolean {
    const { id } = definition;
    const asking: SystemNode[] = [];
    const places: SystemNode[] = [];
    const defined: SystemNode[] = [];
    for (const system of owner.systems) {
      const service = findService(system, id);
      if (
        (service && this.blocks.namingOf(service)?.inSystem) ||
        system.edges.some((e) => touchesChild(e, system, id))
      ) {
        asking.push(system);
      } else if (service) {
        (this.blocks.bodyOf(service) ? defined : places).push(system);
      }
    }
    const homes = [...(asking.length > 0 ? asking : places), ...defined];
    for (const held of homes) {
      const system = this.blocks.writable(owner, owner.systems, held);
      const service = findService(system, id);
      if (!service) system.children.push(definition);
      else if (!this.fold(owner, system.children, service, definition)) {
        this.replaceBody(owner, system.children, service, definition);
      }
    }
    return homes.length > 0;
  }

  /**
   * A definition takes the place of another body, and of what a path import added
   * to it, without a word (#4044). Tags and annotations stay where there are any.
   */
  private replaceBody(owner: KrsFile, list: KrsNode[], held: KrsNode, definition: KrsNode): void {
    const completed = this.blocks.replaceBody(owner, list, held, definition);
    this.mergeNaming(completed, held, definition);
    if (held.tags.length > 0) completed.tags = held.tags;
    if (held.annotations.length > 0) takeAnnotations(completed, held);
  }

  /** {@link BlockOwnership.declarationKey}, for the checks of the merged model. */
  readonly declarationKey = (node: KrsNode): unknown => this.blocks.declarationKey(node);

  // ─── The rule ─────────────────────────────────────────────────────────────

  /**
   * Merges `incoming`, which arrives whole, into `held`, the entry of `list` it
   * meets. `false`, and nothing written, when the two collide. What collides
   * further down is reported there. `at` is the position of `held`, if known.
   */
  private fold<T extends KrsNode>(
    owner: KrsFile,
    list: T[],
    held: T,
    incoming: T,
    at?: number,
  ): boolean {
    if (held === incoming) return true;
    if (held.kind === incoming.kind && this.blocks.saysNothingNew(held, incoming)) return true;
    const bare = held.kind === incoming.kind && this.blocks.isBareDeclaration(incoming);
    if (!bare && this.blocks.includes(held, incoming)) return true;
    if (held.kind !== incoming.kind) return false;
    if (this.blocks.isCopyOf(incoming, held)) {
      list[at ?? list.indexOf(held)] = incoming;
      return true;
    }
    if (isInfra(incoming)) {
      this.reopenInfra(owner, list, held, incoming);
      return true;
    }
    const meeting = this.blocks.compare(held, incoming);
    if (meeting === "collide") return false;
    let target: T;
    if (meeting === "fill") target = this.blocks.fill(owner, list, held, incoming, at);
    else if (bringsLists(held, incoming)) target = this.blocks.writable(owner, list, held, at);
    else target = this.blocks.restatable(owner, list, held, at);
    if (meeting === "same") {
      this.mergeScopedBoundaries(target, incoming);
      this.mergeEdges(target, incoming);
    }
    this.mergeNaming(target, held, incoming);
    this.blocks.standFor(target, incoming);
    this.blocks.markMerged(target, incoming);
    this.landChildren(owner, target, incoming);
    return true;
  }

  /**
   * Gives `target`, what `held` and `incoming` became, the tags and annotations a
   * declaration without content has, whichever side it came on; `held`'s where
   * both have some. Where neither does, `target` keeps those of its body.
   */
  private mergeNaming(target: KrsNode, held: KrsNode, incoming: KrsNode): void {
    const mine = this.blocks.namingOf(held);
    const theirs = this.blocks.namingOf(incoming);
    if (!mine && !theirs) return;
    if (mine?.tags) target.tags = held.tags;
    else if (theirs?.tags) target.tags = incoming.tags;
    if (mine?.annotations) takeAnnotations(target, held);
    else if (theirs?.annotations) takeAnnotations(target, incoming);
    if (theirs) this.blocks.addNaming(target, theirs);
  }

  /** Puts every child of `source` under `target`, which is writable where it lacks one. */
  private landChildren(owner: KrsFile, target: KrsNode, source: KrsNode): void {
    if (source.children.length === 0 || source.children === target.children) return;
    const positionOf = this.blocks.childFinder(target);
    for (const child of source.children) {
      const position = positionOf(child);
      if (position === undefined) target.children.push(child);
      else if (!this.fold(owner, target.children, target.children[position], child, position)) {
        this.reportCollision(target, child);
      }
    }
  }

  /**
   * Puts a node an import names under `parent`, which is writable. Another
   * declaration of it is left out without a word, and one of another kind is put
   * beside it (both #4044); two versions of one service are reported.
   */
  private landNamedChild(owner: KrsFile, parent: KrsNode, node: KrsNode): void {
    if (parent.children.includes(node)) return;
    const body = this.blocks.bodyOf(node);
    const held =
      (body && parent.children.find((c) => this.blocks.bodyOf(c) === body)) ??
      parent.children.find((c) => c.id === node.id && c.kind === node.kind);
    if (!held) {
      parent.children.push(node);
      return;
    }
    if (isInfra(node) && !this.blocks.shareDeclaration(held, node)) return;
    if (this.fold(owner, parent.children, held, node)) return;
    if (this.blocks.sameLineage(held, node)) this.reportCollision(parent, node);
  }

  /**
   * The block a path import goes through, writable: `held`, the one `list`
   * already has at that id, or a new place. An infra block is a declaration
   * rather than a place (S4.5, #3967): it brings its facets, and meeting another
   * declaration's block is a redeclaration. The declaration's other children and
   * its edges, which the path does not name, stay out; its boundaries come with
   * a new place only (#4070).
   */
  private enter(
    owner: KrsFile,
    list: KrsNode[],
    held: KrsNode | undefined,
    source: KrsNode,
  ): KrsNode {
    if (!held) {
      // The arrays a reopen unions into and the `properties` a reconciliation
      // sets are copied, or either would land in the declaration.
      const place = {
        ...source,
        properties: { ...source.properties },
        children: [],
        edges: [],
        ...(source.boundaries ? { boundaries: [...source.boundaries] } : {}),
        ...(source.facets ? { facets: [...source.facets] } : {}),
      } as KrsNode;
      this.blocks.recordPlace(owner, place, source);
      list.push(place);
      return place;
    }
    const target = this.blocks.writable(owner, list, held);
    // Entered whatever its kind is (#4044), but it does not become `source`'s.
    if (target.kind !== source.kind) return target;
    if (isInfra(source)) {
      if (!this.blocks.shareDeclaration(target, source)) this.reportInfraReopen(source);
      unionFacets(target, source);
    }
    this.blocks.standFor(target, source);
    return target;
  }

  // ─── Infra (S4.5) ─────────────────────────────────────────────────────────

  private reopenInfra<T extends KrsNode>(
    owner: KrsFile,
    list: T[],
    held: T,
    incoming: T & { kind: InfraKind },
  ): void {
    if (!this.blocks.shareDeclaration(held, incoming)) this.reportInfraReopen(incoming);
    const target = this.blocks.writable(owner, list, held);
    this.mergeInfraBody(target, incoming);
    this.blocks.standFor(target, incoming);
    this.blocks.markMerged(target, incoming);
  }

  /**
   * Applies the `union` fields of `INFRA_MERGE_POLICY` (`infra-merge.ts`); the
   * `Record` below does not typecheck while one of them has no merge.
   */
  private mergeInfraBody(target: KrsNode, source: KrsNode): void {
    const unions: Record<InfraUnionField, () => void> = {
      boundaries: () => this.mergeScopedBoundaries(target, source),
      children: () => {
        for (const child of source.children) this.landInfraLeaf(target, child);
      },
      facets: () => unionFacets(target, source),
      // A `database` body holds edges as well as leaves (`sessions -> users`):
      // merging the tables but dropping the relations between them leaves a
      // block that looks complete and has quietly lost information (#2754).
      edges: () => this.mergeEdges(target, source),
    };
    for (const field of INFRA_UNION_FIELDS) unions[field]();
  }

  /**
   * Leaves merge by `(id, kind)`: the same instance (a DAG re-arrival) dedups
   * silently, and another declaration of a leaf is dropped with an info (#1391),
   * once per merging file however many of its imports bring it.
   */
  private landInfraLeaf(infra: KrsNode, leaf: KrsNode): void {
    if (infra.children.includes(leaf)) return;
    if (!infra.children.some((c) => c.id === leaf.id && c.kind === leaf.kind)) {
      infra.children.push(leaf);
      return;
    }
    if (!isInfra(infra)) return;
    if (leaf.kind !== "table" && leaf.kind !== "queue-item" && leaf.kind !== "bucket") return;
    if (!this.blocks.isNewCollision(infra, leaf)) return;
    this.report({
      severity: "info",
      code: "infra-leaf-redeclared-silently",
      params: {
        leafId: leaf.id,
        leafKind: leaf.kind,
        infraId: infra.id,
        infraKind: infra.kind,
      },
      loc: leaf.loc,
    });
  }

  // ─── What both declarations contribute ────────────────────────────────────

  /** Union of the edges, by {@link isSameEdge}: the target's instance of a duplicate is kept. */
  private mergeEdges(target: KrsNode, source: KrsNode): void {
    if (source.edges === target.edges) return;
    for (const edge of source.edges) {
      if (!target.edges.some((e) => isSameEdge(e, edge))) target.edges.push(edge);
    }
  }

  /**
   * Carry a reopened node's scoped `boundary` blocks (#2036) into the node that
   * survives the merge.
   *
   * A `system` (and a same-id infra block) may be reopened in another file, and
   * only the merged node is ever drawn — so a boundary declared on the incoming
   * copy is lost unless it is moved across. It parsed, it resolved a label, and
   * it framed nothing: the accepted-but-inert state TPL-1503 forbids (#2246).
   *
   * Same-id blocks are kept rather than deduped here. Two files declaring the
   * same boundary id in one scope is a duplicate only the merged model can see,
   * and `buildScopedBoundaryMembership` is what reports it (`duplicate-boundary-id`)
   * when the resolver rebuilds membership — dropping one here would silence it.
   */
  private mergeScopedBoundaries(target: KrsNode, source: KrsNode): void {
    if (source.boundaries === undefined || source.boundaries.length === 0) return;
    if (source.boundaries === target.boundaries) return;
    const carried = (target.boundaries ??= []);
    for (const boundary of source.boundaries) {
      // Identity dedup only: the same block re-arriving through a DAG path.
      if (!carried.includes(boundary)) carried.push(boundary);
    }
  }

  // ─── Diagnostics ──────────────────────────────────────────────────────────

  private reportCollision(parent: KrsNode, node: KrsNode): void {
    if (!this.blocks.isNewCollision(parent, node)) return;
    this.report(
      parent.kind === "system"
        ? {
            severity: "error",
            code: "duplicate-node-in-system",
            params: { nodeId: node.id, systemId: parent.id },
          }
        : {
            severity: "error",
            code: "duplicate-node-id-parent",
            params: { nodeId: node.id },
            loc: node.loc,
          },
    );
  }

  /**
   * An info, not a warning: karasu shows shared infra and does not prescribe
   * against it (S4.5).
   */
  private reportInfraReopen(node: KrsNode & { kind: InfraKind }): void {
    this.report({
      severity: "info",
      code: "infra-redeclared-across-files",
      params: { blockId: node.id, blockKind: node.kind },
    });
  }
}

function findService(system: SystemNode, id: string): KrsNode | undefined {
  return system.children.find((c) => c.id === id && c.kind === "service");
}

/**
 * Whether `incoming` can have something to put into the lists of `held`, whose
 * body is the same or which has the only one. Copies of one definition share its
 * lists until something is added to them, and comparing those says nothing.
 */
function bringsLists(held: KrsNode, incoming: KrsNode): boolean {
  return (
    (incoming.children.length > 0 && incoming.children !== held.children) ||
    (incoming.edges.length > 0 && incoming.edges !== held.edges) ||
    ((incoming.boundaries?.length ?? 0) > 0 && incoming.boundaries !== held.boundaries)
  );
}

/** An annotation's parameters say nothing without it, so the two move together. */
function takeAnnotations(target: KrsNode, source: KrsNode): void {
  target.annotations = source.annotations;
  target.annotationParams = source.annotationParams;
}

function isInfra<T extends KrsNode>(node: T): node is T & { kind: InfraKind } {
  return INFRA_KIND_SET.has(node.kind);
}
