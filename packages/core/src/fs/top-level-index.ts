import type { KrsNode } from "../types/ast.js";
import { type BlockOwnership, isBodiless } from "./block-ownership.js";

/**
 * Finds the node of one top-level list that an imported node belongs to (#4048).
 *
 * Top-level nodes of different declarations may stand side by side under one
 * id, so the id does not decide: a declaration both stand for does. The list
 * only grows, and a node keeps its position when a copy replaces it, so the
 * positions recorded here stay right; what is at one is read when it is asked
 * for. Looking through the list instead costs its length for every arrival,
 * which adds up where many files re-export many nodes of one id.
 */
export class TopLevelIndex {
  private known = 0;
  private positionsOf = new Map<KrsNode, Set<number>>();
  /** The services by id that were only declared without content when last looked at. */
  private bodiless = new Map<string, Set<number>>();

  constructor(
    private readonly blocks: BlockOwnership,
    private readonly list: readonly KrsNode[],
  ) {}

  /**
   * The position of the node `incoming`, arriving whole, can merge into: one
   * with the body of the same declaration, or else one it does not collide with.
   */
  findWhole(incoming: KrsNode): number | undefined {
    return this.find(
      incoming,
      (held) => held.kind === incoming.kind && this.blocks.compare(held, incoming) !== "collide",
    );
  }

  /**
   * The position of the node a path that goes through `root` enters. A service
   * that only declarations without content have reached is entered by its id,
   * whoever declared it.
   */
  findPlace(root: KrsNode): number | undefined {
    const shared = this.find(root, () => true);
    if (shared !== undefined || root.kind !== "service") return shared;
    const candidates = this.bodiless.get(root.id) ?? [];
    for (const position of candidates) {
      if (this.isUntouched(this.list[position])) return position;
      this.bodiless.get(root.id)?.delete(position);
    }
    return undefined;
  }

  /** The node at `position` has come to stand for what `node` stands for. */
  add(position: number, node: KrsNode): void {
    for (const declaration of this.blocks.declarationsOf(node)) {
      const positions = this.positionsOf.get(declaration);
      if (positions) positions.add(position);
      else this.positionsOf.set(declaration, new Set([position]));
    }
  }

  private find(node: KrsNode, accepts: (held: KrsNode) => boolean): number | undefined {
    this.readNew();
    const body = this.blocks.bodyOf(node);
    let accepted: number | undefined;
    for (const position of this.sharing(node)) {
      const held = this.list[position];
      if (body !== undefined && this.blocks.bodyOf(held) === body) return position;
      if (accepted === undefined && accepts(held)) accepted = position;
    }
    return accepted;
  }

  /**
   * The positions that share a declaration with `node`. A service declared
   * without content says nothing about which definition it is, so sharing only
   * that counts while one of the two has nothing else.
   */
  private *sharing(node: KrsNode): Generator<number> {
    for (const declaration of this.blocks.declarationsOf(node)) {
      if (!isBodiless(declaration)) yield* this.positionsOf.get(declaration) ?? [];
    }
    const untouched = this.isUntouched(node);
    for (const declaration of this.blocks.declarationsOf(node)) {
      if (!isBodiless(declaration)) continue;
      for (const position of this.positionsOf.get(declaration) ?? []) {
        if (untouched || this.isUntouched(this.list[position])) yield position;
      }
    }
  }

  /** Whether only services declared without content are behind `node`. */
  private isUntouched(node: KrsNode): boolean {
    for (const declaration of this.blocks.declarationsOf(node)) {
      if (!isBodiless(declaration)) return false;
    }
    return true;
  }

  private readNew(): void {
    for (; this.known < this.list.length; this.known++) {
      const node = this.list[this.known];
      this.add(this.known, node);
      if (!this.isUntouched(node)) continue;
      const positions = this.bodiless.get(node.id);
      if (positions) positions.add(this.known);
      else this.bodiless.set(node.id, new Set([this.known]));
    }
  }
}
