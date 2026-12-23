import type { Diagnostic, InfraKind, KrsFile, KrsNode, SystemNode } from "../types/ast.js";
import { createEmptyKrsFile } from "../types/ast.js";
import { BlockOwnership } from "./block-ownership.js";
import {
  type CollisionPath,
  CollisionReports,
  nodeCollision,
  systemPath,
  TOP_LEVEL,
} from "./collision-reports.js";
import { type InfraContentField, isInfra } from "./infra-merge.js";
import {
  bringsLists,
  comesWithChild,
  isSameEdge,
  takeAnnotations,
  topLevelHomes,
  touchesChild,
} from "./merge-identity.js";
import { gatherReopened, type PropertyReconciler } from "./property-reconcile.js";
import { TopLevelIndex } from "./top-level-index.js";

/**
 * Puts an imported node where it belongs in a file's merged model, and decides
 * what happens when the model already holds a node with its id (#4048). The
 * import forms decide what arrives and where; the rule for meeting a node that
 * is already there is here, once:
 *
 * - What is already there is found by its id alone. One of another kind is a
 *   collision: siblings have unique ids, whatever their kind.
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

  private readonly collisions: CollisionReports<KrsNode>;

  /** `inherit` carries what the resolver records per node over to a copy of it. */
  constructor(
    private readonly reconciler: PropertyReconciler,
    private readonly report: (diagnostic: Diagnostic) => void,
    inherit: (copy: KrsNode, source: KrsNode) => void,
  ) {
    this.blocks = new BlockOwnership(inherit);
    this.collisions = new CollisionReports(report, (a, b) => this.isPartOf(a, b));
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
    if (this.blocks.isCopyOf(held, source)) return;
    const target = this.blocks.writable(owner, owner.systems, held);
    this.mergeScopedBoundaries(target, source);
    this.reconcileSystem(target, source);
    this.blocks.markMerged(target, source);
    this.landChildren(owner, target, source, systemPath(target));
    this.mergeEdges(target, source);
  }

  /** S3: the `label` / `description` of `target`, a `system` that `source` reopens. */
  private reconcileSystem(target: SystemNode, source: SystemNode): void {
    this.reconciler.reconcileLabel(target, source);
    this.reconciler.reconcileDescription(target, source);
    this.reconciler.unionLists(target, source);
  }

  /** Adds a top-level service / client / domain, or merges it into the node it belongs to. */
  landTopLevel<T extends KrsNode>(owner: KrsFile, list: T[], incoming: T): void {
    const index = this.indexOf(list);
    const position = index.find(incoming);
    if (
      position !== undefined &&
      this.fold(owner, list, list[position], incoming, TOP_LEVEL, position)
    ) {
      index.add(position, incoming);
    } else {
      list.push(incoming);
    }
  }

  /** Adds a top-level `database` / `queue` / `storage`, reopening the same-id one (S4.5). */
  landTopLevelInfra<T extends KrsNode>(owner: KrsFile, list: T[], incoming: T): void {
    const held = list.find((n) => n.id === incoming.id);
    if (held) this.fold(owner, list, held, incoming, TOP_LEVEL);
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
      const held = home.find((n) => n.id === root.id);
      parent = this.enter(owner, home, held, root);
      // The path brings the system's own `label`, `description`, tags,
      // annotations, facets and links too: a new place copies them, and a
      // system already there decides them by S3, as every other form that
      // brings it (#3720).
      if (held && root.kind === "system") {
        this.reconcileSystem(parent as SystemNode, root as SystemNode);
      }
    } else {
      const index = this.indexOf(home);
      const position = index.find(root);
      parent = this.enter(owner, home, position === undefined ? undefined : home[position], root);
      if (position !== undefined) index.add(position, root);
    }
    let path = root.kind === "system" ? systemPath(root) : [...TOP_LEVEL, root.id];
    for (const ancestor of chain.slice(1, -1)) {
      const there = this.heldAt(parent, ancestor);
      if (there && there.kind !== ancestor.kind) {
        this.reportCollision(parent, there, ancestor, path);
        return;
      }
      parent = this.enter(owner, parent.children, there, ancestor);
      path = [...path, ancestor.id];
    }

    if (isInfra(parent)) this.landInfraLeaf(parent, leaf);
    else this.landNamedChild(owner, parent, leaf, path);
  }

  /** `owner` takes in nothing more. Its model is kept, so its indexes have to be let go. */
  finish(owner: KrsFile): void {
    for (const list of topLevelHomes(owner).values()) this.indexes.delete(list);
  }

  /**
   * Puts together the lists of the reopened blocks of `entry`, the file asked
   * for, and what the declarations behind each of its services say of it: its
   * facets, and its `label` and `description` (#3720). Those of its imports stay
   * as they arrived.
   */
  gatherLists(entry: KrsFile): void {
    gatherReopened(entry, this.reconciler, this.blocks);
    for (const system of entry.systems) this.gatherDeclaredIn(entry, system);
    this.gatherDeclaredIn(entry);
  }

  private gatherDeclaredIn(entry: KrsFile, system?: SystemNode): void {
    const services: KrsNode[] = system?.children ?? entry.services;
    let list = services;
    services.forEach((service, i) => {
      if (service.kind !== "service") return;
      const facets = this.blocks.facetsOf(service);
      const texts = this.blocks.textsShown(service);
      const newFacets = facets !== undefined && facets !== service.facets;
      const newLabel = texts !== undefined && texts.label !== service.label;
      const newDescription =
        texts !== undefined && texts.description !== service.properties.description;
      if (!newFacets && !newLabel && !newDescription) return;
      if (system && list === services) {
        list = this.blocks.writable(entry, entry.systems, system).children;
      }
      const own = this.blocks.restatable(entry, list, list[i], i);
      if (newFacets) own.facets = facets;
      if (newLabel) own.label = texts.label;
      if (newDescription) {
        // Its own `properties`: the one it shares is another block's.
        own.properties = { ...own.properties, description: texts.description };
        if (texts.description === undefined) delete own.properties.description;
      }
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
    this.landNamedChild(owner, target, node, systemPath(target));
    for (const edge of sourceSystem.edges) {
      if (!comesWithChild(edge, sourceSystem, node.id, this.reconciler.isExternal)) continue;
      if (!target.edges.some((e) => isSameEdge(e, edge))) target.edges.push(edge);
    }
  }

  /**
   * Whether `owner`'s model has `node`, a child of `system` in a file it imports:
   * a path import of it would add nothing. What collided there counts, the node or
   * a part of it, since an error says that it is left out.
   */
  holds(owner: KrsFile, system: KrsNode, node: KrsNode): boolean {
    const parent = owner.systems.find((s) => s.id === system.id);
    if (!parent) return false;
    const held = this.heldAt(parent, node);
    return held !== undefined && this.settled(parent, held, node);
  }

  /** Whether `node` would change nothing at `held`, the child of `parent` it meets. */
  private settled(parent: KrsNode, held: KrsNode, node: KrsNode): boolean {
    return this.covers(held, node) || this.blocks.hasCollided(parent, node);
  }

  /** Whether `shown`, of the entry, has what `node` brings: its body, or without one all of it. */
  private isPartOf(node: KrsNode, shown: KrsNode): boolean {
    const body = isInfra(node) ? undefined : this.blocks.bodyOf(node);
    return body ? body === this.blocks.bodyOf(shown) : this.covers(shown, node);
  }

  private covers(held: KrsNode, node: KrsNode): boolean {
    if (held === node) return true;
    if (held.kind !== node.kind) return false;
    if (this.blocks.includes(held, node)) return true;
    // Infra of another file is the same infra (S4.5), and its leaves with it.
    if (isInfra(node)) {
      const ids = new Set(held.children.map((c) => c.id));
      if (!node.children.every((c) => ids.has(c.id))) return false;
      if (!this.reconciler.hasAllOf(held, node)) return false;
    } else {
      if (this.blocks.isRestatedBy(held, node)) return false;
      for (const declaration of this.blocks.declarationsOf(node)) {
        if (!this.blocks.standsFor(held, declaration)) return false;
      }
      if (!this.coversChildren(held, node)) return false;
    }
    // A place stands for its declaration without having these.
    return (
      (node.edges === held.edges ||
        node.edges.every((e) => held.edges.some((h) => h === e || isSameEdge(h, e)))) &&
      (node.boundaries ?? []).every((b) => held.boundaries?.includes(b))
    );
  }

  private coversChildren(held: KrsNode, node: KrsNode): boolean {
    if (node.children === held.children) return true;
    let positionOf: ReturnType<BlockOwnership["childFinder"]> | undefined;
    return node.children.every((child, i) => {
      if (held.children[i] === child) return true;
      const position = (positionOf ??= this.blocks.childFinder(held))(child);
      return position !== undefined && this.settled(held, held.children[position], child);
    });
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
   * Puts a top-level `definition` where its service is, the first of these that
   * there are (ADR-412, ADR-927):
   *
   * 1. every system that asks for it: one that declares the service without
   *    content, or has an edge from or to it and no definition written in a system
   * 2. every system that has the service because a path import put it there,
   *    whole or in parts: one that merely collected some is not asking for the rest
   * 3. the systems with a definition of their own. Content collides there, so
   *    the first is enough and the rest are not copied for it; what has none is
   *    merged into each
   * 4. a system with an edge from or to a node of another kind, a collision
   *
   * Being filled does not change which of them a system is, or the next
   * definition would go elsewhere. `false` when there is none.
   */
  landDefinition(owner: KrsFile, definition: KrsNode): boolean {
    const asking: SystemNode[] = [];
    const parts: SystemNode[] = [];
    const defined: SystemNode[] = [];
    const otherKind: SystemNode[] = [];
    for (const system of owner.systems) {
      const held = this.heldAt(system, definition);
      const pointed = () => system.edges.some((e) => touchesChild(e, system, definition.id));
      if (held && held.kind !== definition.kind) {
        if (pointed()) otherKind.push(system);
      } else if (held && this.blocks.namingOf(held)?.inSystem) asking.push(system);
      else if (held && this.blocks.isDefinedInSystem(held)) defined.push(system);
      else if (pointed()) asking.push(system);
      else if (held) parts.push(system);
    }
    const one = this.blocks.bodyOf(definition) ? 1 : undefined;
    const homes =
      [asking, parts, defined.slice(0, one), otherKind.slice(0, 1)].find((g) => g.length > 0) ?? [];
    // Reported once: very many definitions can be left out of very many systems.
    let reported = false;
    for (const home of homes) {
      const system = this.blocks.writable(owner, owner.systems, home);
      const path = systemPath(system);
      const held = this.putNamedChild(owner, system, definition, path);
      if (!held || reported) continue;
      this.reportCollision(system, held, definition, path);
      reported = true;
    }
    return homes.length > 0;
  }

  /** {@link BlockOwnership.declarationKey}, for the checks of the merged model. */
  readonly declarationKey = (node: KrsNode): unknown => this.blocks.declarationKey(node);

  // ─── The rule ─────────────────────────────────────────────────────────────

  /**
   * Merges `incoming`, which arrives whole, into `held`, the entry of `list` it
   * meets. `false`, and nothing written, when the two collide. What collides
   * further down is reported there. `within` is the path of `list`, and `at` the
   * position of `held`, if known.
   */
  private fold<T extends KrsNode>(
    owner: KrsFile,
    list: T[],
    held: T,
    incoming: T,
    within: CollisionPath,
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
    this.landChildren(owner, target, incoming, [...within, target.id]);
    return true;
  }

  /**
   * Gives `target`, what `held` and `incoming` became, the tags and annotations a
   * declaration without content has, whichever side it came on; `held`'s where
   * both have some. Where neither does, `target` keeps those of its body. The
   * `label` and `description` such a declaration writes are kept for
   * {@link gatherDeclared}, which puts them where the definition has none.
   */
  private mergeNaming(target: KrsNode, held: KrsNode, incoming: KrsNode): void {
    this.blocks.addStubTexts(target, incoming);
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
  private landChildren(
    owner: KrsFile,
    target: KrsNode,
    source: KrsNode,
    path: CollisionPath,
  ): void {
    if (source.children.length === 0 || source.children === target.children) return;
    const positionOf = this.blocks.childFinder(target);
    for (const child of source.children) {
      const position = positionOf(child);
      if (position === undefined) target.children.push(child);
      else {
        const held = target.children[position];
        if (this.fold(owner, target.children, held, child, path, position)) continue;
        this.reportCollision(target, held, child, path);
      }
    }
  }

  /** Puts a node an import names under `parent`, which is writable. */
  private landNamedChild(owner: KrsFile, parent: KrsNode, node: KrsNode, path: CollisionPath) {
    const held = this.putNamedChild(owner, parent, node, path);
    if (held) this.reportCollision(parent, held, node, path);
  }

  /** The same, with no report. Returns the node it collides with, if any. */
  private putNamedChild(
    owner: KrsFile,
    parent: KrsNode,
    node: KrsNode,
    path: CollisionPath,
  ): KrsNode | undefined {
    const held = this.heldAt(parent, node);
    if (held) return this.fold(owner, parent.children, held, node, path) ? undefined : held;
    parent.children.push(node);
    return undefined;
  }

  private heldAt(parent: KrsNode, node: KrsNode): KrsNode | undefined {
    const position = this.blocks.positionFor(parent.children, node);
    return position === undefined ? undefined : parent.children[position];
  }

  /**
   * The block a path import goes through, writable: `held`, the one of its kind
   * `list` already has at that id, or a new place. An infra block is a declaration
   * rather than a place (S4.5, #3967): it brings what it says of itself, and
   * meeting another declaration's block is a redeclaration. The declaration's other children and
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
    if (isInfra(source)) {
      if (!this.blocks.shareDeclaration(target, source)) this.reportInfraReopen(source);
      this.reconciler.reconcileInfra(target, source);
    }
    this.blocks.standFor(target, source);
    // What a declaration without content behind `source` writes arrives too (#3720).
    this.blocks.addStubTexts(target, source);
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
   * Merges what `INFRA_MERGE_POLICY` says to. Without a merge for each field of
   * the content, the `Record` does not typecheck.
   */
  private mergeInfraBody(target: KrsNode, source: KrsNode): void {
    this.reconciler.reconcileInfra(target, source);
    const merges: Record<InfraContentField, () => void> = {
      boundaries: () => this.mergeScopedBoundaries(target, source),
      children: () => {
        for (const child of source.children) this.landInfraLeaf(target, child);
      },
      // A `database` body holds edges as well as leaves (`sessions -> users`):
      // merging the tables but dropping the relations between them leaves a
      // block that looks complete and has quietly lost information (#2754).
      edges: () => this.mergeEdges(target, source),
    };
    for (const merge of Object.values(merges)) merge();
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

  /** `path` is that of `parent`. */
  private reportCollision(parent: KrsNode, held: KrsNode, node: KrsNode, path: CollisionPath) {
    if (!this.blocks.isNewCollision(parent, node)) return;
    this.collisions.add([...path, node.id], nodeCollision(parent, node.id), held, node);
  }

  /** Reports the nodes that collided, once `entry`, the file asked for, is merged. */
  reportCollisions(entry: KrsFile): void {
    this.collisions.flush(entry);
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
