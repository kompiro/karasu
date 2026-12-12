import type { KrsFile, KrsNode } from "../types/ast.js";
import { copyForReopen } from "./merge-identity.js";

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
 * reach a third file. {@link standsFor} and {@link sameBlock} are how a merge
 * tells that from two declarations sharing an id. One instance per `resolve()`.
 */
export class BlockOwnership {
  private ownerOf = new WeakMap<KrsNode, KrsFile>();
  private copyOf = new WeakMap<KrsNode, KrsNode>();
  /** The declarations each path-import stub, and each block a path import reopened, stands for. */
  private origins = new WeakMap<KrsNode, Set<KrsNode>>();

  /** `onCopy` carries what the resolver records per node over to the copy. */
  constructor(private readonly onCopy: (copy: KrsNode, source: KrsNode) => void) {}

  /** `stub` was made by `owner`'s merge to stand for `declaration`. */
  recordStub(owner: KrsFile, stub: KrsNode, declaration: KrsNode): void {
    this.ownerOf.set(stub, owner);
    this.addOrigin(stub, declaration);
  }

  /** `node` takes the place of `source` and holds everything it held. */
  recordCopy(node: KrsNode, source: KrsNode): void {
    this.copyOf.set(node, source);
    for (const origin of this.origins.get(source) ?? []) this.addOrigin(node, origin);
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
    this.recordCopy(copy, block);
    this.onCopy(copy, block);
    list[list.indexOf(block)] = copy;
    return copy;
  }

  /** Whether `node` is `block` itself or a copy of it (of a copy…), so it holds all `block` does. */
  standsFor(node: KrsNode, block: KrsNode): boolean {
    for (let n: KrsNode | undefined = node; n !== undefined; n = this.copyOf.get(n)) {
      if (n === block) return true;
    }
    return false;
  }

  /**
   * Whether `incoming` is the block `held` already is, made by another file: a
   * copy of the same block, a stub of the same declaration, or a stub of a
   * declaration `held` has whole. Each may hold something the other does not.
   *
   * The reverse, `held` a stub and `incoming` the declaration it stands for, is
   * not counted: that arrival is a collision today (#3846).
   */
  sameBlock(held: KrsNode, incoming: KrsNode): boolean {
    if (this.root(held) === this.root(incoming)) return true;
    for (const origin of this.origins.get(incoming) ?? []) {
      if (this.hasOrigin(held, origin) || this.standsFor(held, origin)) return true;
    }
    return false;
  }

  private root(node: KrsNode): KrsNode {
    let n = node;
    for (let next = this.copyOf.get(n); next !== undefined; next = this.copyOf.get(n)) n = next;
    return n;
  }
}
