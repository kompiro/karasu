import type { KrsNode } from "../types/ast.js";
import type { BlockOwnership } from "./block-ownership.js";

/**
 * Finds the node of one top-level list that an imported node belongs to (#4048).
 *
 * Top-level nodes of different declarations may stand side by side under one
 * id, so the id does not decide: a declaration both stand for does. A service
 * declared without content says nothing about which definition it is, so one
 * that only such declarations have reached takes the first that comes, and such
 * a declaration goes into the first service of its id.
 *
 * The list only grows, and a node keeps its position when a copy replaces it,
 * so the positions recorded here stay right; what is at one is read when it is
 * asked for. Looking through the list instead costs its length for every
 * arrival, which adds up where many files re-export many nodes of one id.
 */
export class TopLevelIndex {
  private known = 0;
  /** A bare number for the one position most declarations have: a `Set` each adds up. */
  private positionsOf = new Map<KrsNode, number | Set<number>>();
  private first = new Map<string, number>();
  /** The positions by id of the nodes without content, when last looked at. */
  private withoutContent = new Map<string, Set<number>>();

  constructor(
    private readonly blocks: BlockOwnership,
    private readonly list: readonly KrsNode[],
  ) {}

  /**
   * The position of the node that `node`, arriving whole or as the root a path
   * goes through, merges into: the one with the body of the same declaration, or
   * else one that stands for a declaration of `node`'s and has no other body, or
   * else a service nothing with content has reached.
   */
  find(node: KrsNode): number | undefined {
    this.readNew();
    const body = this.blocks.bodyOf(node);
    if (body) {
      for (const position of this.positions(body)) {
        if (this.blocks.bodyOf(this.list[position]) === body) return position;
      }
    }
    let content = false;
    for (const declaration of this.blocks.declarationsOf(node)) {
      content = true;
      for (const position of this.positions(declaration)) {
        if (this.blocks.compare(this.list[position], node) !== "collide") return position;
      }
    }
    return content ? this.firstWithoutContent(node.id) : this.first.get(node.id);
  }

  /** The node at `position` has come to stand for what `node` stands for. */
  add(position: number, node: KrsNode): void {
    for (const declaration of this.blocks.declarationsOf(node)) {
      const at = this.positionsOf.get(declaration);
      if (at === undefined) this.positionsOf.set(declaration, position);
      else if (typeof at !== "number") at.add(position);
      else if (at !== position) this.positionsOf.set(declaration, new Set([at, position]));
    }
  }

  private positions(declaration: KrsNode): Iterable<number> {
    const at = this.positionsOf.get(declaration) ?? [];
    return typeof at === "number" ? [at] : at;
  }

  private firstWithoutContent(id: string): number | undefined {
    const positions = this.withoutContent.get(id);
    for (const position of positions ?? []) {
      if (!this.hasContent(this.list[position])) return position;
      positions?.delete(position);
    }
    return undefined;
  }

  private hasContent(node: KrsNode): boolean {
    for (const _ of this.blocks.declarationsOf(node)) return true;
    return false;
  }

  private readNew(): void {
    for (; this.known < this.list.length; this.known++) {
      const node = this.list[this.known];
      this.add(this.known, node);
      if (!this.first.has(node.id)) this.first.set(node.id, this.known);
      if (this.hasContent(node)) continue;
      const positions = this.withoutContent.get(node.id);
      if (positions) positions.add(this.known);
      else this.withoutContent.set(node.id, new Set([this.known]));
    }
  }
}
