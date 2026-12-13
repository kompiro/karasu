import type { KrsNode } from "../types/ast.js";
import { type BlockOwnership, isBodiless } from "./block-ownership.js";

/**
 * Finds the node of one top-level list that an imported node belongs to (#4048).
 *
 * Top-level nodes of different declarations may stand side by side under one
 * id, so the id does not decide: a declaration both stand for does. A service
 * declared without content says nothing about which definition it is, so
 * sharing only that counts while one of the two has nothing else.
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
  /** Per position, whether a declaration with content is behind the node. Never turns back. */
  private hasContent: boolean[] = [];
  /** The positions by id of the nodes without one, when last looked at. */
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
    for (const position of this.withoutContent(root.id)) return position;
    return undefined;
  }

  /** The node at `position` has come to stand for what `node` stands for. */
  add(position: number, node: KrsNode): void {
    for (const declaration of this.blocks.declarationsOf(node)) {
      const at = this.positionsOf.get(declaration);
      if (at === undefined) this.positionsOf.set(declaration, position);
      else if (typeof at !== "number") at.add(position);
      else if (at !== position) this.positionsOf.set(declaration, new Set([at, position]));
      if (!isBodiless(declaration)) this.hasContent[position] = true;
    }
  }

  private find(node: KrsNode, accepts: (held: KrsNode) => boolean): number | undefined {
    this.readNew();
    const content: KrsNode[] = [];
    let named = false;
    for (const declaration of this.blocks.declarationsOf(node)) {
      if (isBodiless(declaration)) named = true;
      else content.push(declaration);
    }
    const body = this.blocks.bodyOf(node);
    if (body !== undefined) {
      for (const position of this.positions(body)) {
        const held = this.list[position];
        if (this.blocks.bodyOf(held) !== body) continue;
        if (content.length === 0 || !this.hasContent[position]) return position;
        if (content.some((declaration) => this.blocks.standsFor(held, declaration))) {
          return position;
        }
      }
    }
    for (const position of this.sharing(node, content, named)) {
      if (accepts(this.list[position])) return position;
    }
    return undefined;
  }

  /** `named`: `node` stands for a service declared without content too, so it can share one. */
  private *sharing(node: KrsNode, content: readonly KrsNode[], named: boolean): Generator<number> {
    if (content.length === 0) {
      for (const declaration of this.blocks.declarationsOf(node))
        yield* this.positions(declaration);
      return;
    }
    for (const declaration of content) yield* this.positions(declaration);
    if (!named) return;
    for (const position of this.withoutContent(node.id)) {
      if (this.blocks.shareDeclaration(this.list[position], node)) yield position;
    }
  }

  private positions(declaration: KrsNode): Iterable<number> {
    const at = this.positionsOf.get(declaration) ?? [];
    return typeof at === "number" ? [at] : at;
  }

  private *withoutContent(id: string): Generator<number> {
    const positions = this.bodiless.get(id);
    for (const position of positions ?? []) {
      if (this.hasContent[position]) positions?.delete(position);
      else yield position;
    }
  }

  private readNew(): void {
    for (; this.known < this.list.length; this.known++) {
      const { id } = this.list[this.known];
      this.hasContent.push(false);
      this.add(this.known, this.list[this.known]);
      if (this.hasContent[this.known]) continue;
      const positions = this.bodiless.get(id);
      if (positions) positions.add(this.known);
      else this.bodiless.set(id, new Set([this.known]));
    }
  }
}
