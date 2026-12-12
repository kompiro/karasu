import type { KrsFile, KrsNode } from "../types/ast.js";
import { INFRA_KIND_SET } from "../types/ast.js";
import { copyForReopen } from "./merge-identity.js";

/**
 * The position of each child of `parent` by id, the first one where an id
 * repeats. Ids are unique among siblings whatever their kind.
 */
export function childPositions(parent: KrsNode): Map<string, number> {
  const positions = new Map<string, number>();
  parent.children.forEach((child, i) => {
    if (!positions.has(child.id)) positions.set(child.id, i);
  });
  return positions;
}

/**
 * Which merged file each block belongs to, so a merge writes only into blocks
 * it made (#3847).
 *
 * Every file's merge result is cached and shared by all its importers, and an
 * imported block lands as the same object. Writing a reopen into it would
 * change what every other import of that file sees, so a merge asks for the
 * {@link writable} form first: the block itself when this merge made it (a
 * chain stub or an earlier copy), otherwise a copy put in its place.
 *
 * Two files can therefore hold different objects for one block, and both can
 * reach a third file. {@link standsFor} and {@link canFold} are how a merge
 * tells that from two declarations sharing an id. One instance per `resolve()`.
 */
export class BlockOwnership {
  private ownerOf = new WeakMap<KrsNode, KrsFile>();
  private copyOf = new WeakMap<KrsNode, KrsNode>();
  /** A completed service: the one first completed, never an earlier completion of it. */
  private completes = new WeakMap<KrsNode, KrsNode>();
  private completedBy = new WeakMap<KrsNode, KrsNode>();
  /** The completed nodes whose service had a body, which the definition replaced. */
  private replacedBody = new WeakSet<KrsNode>();
  /** The declarations each path-import stub, and each block a path import reopened, stands for. */
  private origins = new WeakMap<KrsNode, Set<KrsNode>>();
  /** The declarations already reported as colliding with each block. */
  private collisions = new WeakMap<KrsNode, WeakSet<KrsNode>>();

  /** `onCopy` carries what the resolver records per node over to the copy. */
  constructor(private readonly onCopy: (copy: KrsNode, source: KrsNode) => void) {}

  /**
   * `stub` was made by `owner`'s merge to stand for `declaration`, and for what
   * `declaration` stands for itself when another file made it (a re-export).
   */
  recordStub(owner: KrsFile, stub: KrsNode, declaration: KrsNode): void {
    this.ownerOf.set(stub, owner);
    for (let n: KrsNode | undefined = declaration; n !== undefined; n = this.copyOf.get(n)) {
      this.addOrigin(stub, n);
      for (const origin of this.origins.get(n) ?? []) this.addOrigin(stub, origin);
    }
  }

  /**
   * `completed` is `held`, a service in a system, with its body from
   * `definition`. It stands for the service first completed only when that had
   * no body to replace. (Its label and properties give way to the definition's,
   * as within one file.)
   *
   * Nothing links to the completion it replaces: one import statement can name
   * a service any number of times, and a chain would keep every one of them.
   */
  recordCompletion(completed: KrsNode, held: KrsNode, definition: KrsNode): void {
    const first = this.completes.get(this.root(held)) ?? held;
    this.completes.set(completed, first);
    this.completedBy.set(completed, definition);
    if (first.children.length > 0 || first.edges.length > 0 || first.boundaries?.length) {
      this.replacedBody.add(completed);
    }
  }

  /** Whether `held` already has its body from `definition`, or from another copy of it. */
  hasBodyOf(held: KrsNode, definition: KrsNode): boolean {
    const root = this.root(held);
    return this.root(this.completedBy.get(root) ?? root) === this.root(definition);
  }

  /** `declaration` was merged into `block` by a path import. */
  addOrigin(block: KrsNode, declaration: KrsNode): void {
    const origins = this.origins.get(block);
    if (origins) origins.add(declaration);
    else this.origins.set(block, new Set([declaration]));
  }

  hasOrigin(block: KrsNode, declaration: KrsNode): boolean {
    return this.origins.get(block)?.has(declaration) ?? false;
  }

  /** `block`, an entry of `list`, as a block `owner`'s merge may write into. */
  writable<T extends KrsNode>(owner: KrsFile, list: T[], block: T): T {
    if (this.ownerOf.get(block) === owner) return block;
    const copy = copyForReopen(block);
    this.ownerOf.set(copy, owner);
    this.copyOf.set(copy, block);
    for (const origin of this.origins.get(block) ?? []) this.addOrigin(copy, origin);
    this.onCopy(copy, block);
    list[list.indexOf(block)] = copy;
    return copy;
  }

  /**
   * Whether `node` is `block` itself, a copy of it (of a copy…), or the
   * completed form of the service it names, so no part of `block`'s body is
   * missing. A block is never written into once copied: only its owner writes,
   * and that file's merge is finished before another file can hold the block.
   */
  standsFor(node: KrsNode, block: KrsNode): boolean {
    let n: KrsNode | undefined = node;
    while (n !== undefined) {
      if (n === block) return true;
      n = this.copyOf.get(n) ?? (this.replacedBody.has(n) ? undefined : this.completes.get(n));
    }
    return false;
  }

  /**
   * Whether the two are versions of one block, whatever was added or replaced
   * since: copies of it, stubs of one declaration, or completions of one service.
   */
  sameLineage(held: KrsNode, incoming: KrsNode): boolean {
    return this.lineageRoot(held) === this.lineageRoot(incoming) || this.sameBlock(held, incoming);
  }

  private lineageRoot(node: KrsNode): KrsNode {
    let n = node;
    for (let from = this.from(n); from !== undefined; from = this.from(n)) n = from;
    return n;
  }

  private from(node: KrsNode): KrsNode | undefined {
    return this.copyOf.get(node) ?? this.completes.get(node);
  }

  /**
   * Whether `incoming` can be merged into `held` as the same block, all of it:
   * where two descendants with one id are not the same block, something would be
   * dropped, so the blocks collide instead. An infra block's leaves are the
   * exception: S4.5's merge reports a colliding leaf itself.
   */
  canFold(held: KrsNode, incoming: KrsNode): boolean {
    if (this.standsFor(held, incoming) || this.standsFor(incoming, held)) return true;
    if (held.kind !== incoming.kind || !this.sameBlock(held, incoming)) return false;
    if (INFRA_KIND_SET.has(held.kind)) return true;
    const at = childPositions(held);
    return incoming.children.every((child) => {
      const position = at.get(child.id);
      return position === undefined || this.canFold(held.children[position], child);
    });
  }

  /**
   * Whether `incoming` is the block `held` already is, made by another file: a
   * copy of the same block, a stub of the same declaration, a stub of a
   * declaration `held` has whole, or the same service completed by a copy of the
   * same definition. Each may hold something the other does not.
   *
   * The reverse, `held` a stub and `incoming` the declaration it stands for, is
   * not counted: that arrival is a collision today (#3846).
   */
  private sameBlock(held: KrsNode, incoming: KrsNode): boolean {
    const [a, b] = [this.root(held), this.root(incoming)];
    if (a === b) return true;
    const [byA, byB] = [this.completedBy.get(a), this.completedBy.get(b)];
    if (byA && byB && this.root(byA) === this.root(byB)) {
      return this.lineageRoot(a) === this.lineageRoot(b);
    }
    for (const origin of this.origins.get(incoming) ?? []) {
      if (this.hasOrigin(held, origin) || this.standsFor(held, origin)) return true;
    }
    return false;
  }

  /** Whether `incoming` colliding with `held` is news, so a repeated import reports it once. */
  isNewCollision(held: KrsNode, incoming: KrsNode): boolean {
    const root = this.root(held);
    const known = this.collisions.get(root) ?? new WeakSet<KrsNode>();
    if (known.has(incoming)) return false;
    this.collisions.set(root, known.add(incoming));
    return true;
  }

  /** Whether both are one node or copies of it. */
  sameRoot(a: KrsNode, b: KrsNode): boolean {
    return this.root(a) === this.root(b);
  }

  private root(node: KrsNode): KrsNode {
    let n = node;
    for (let next = this.copyOf.get(n); next !== undefined; next = this.copyOf.get(n)) n = next;
    return n;
  }
}
