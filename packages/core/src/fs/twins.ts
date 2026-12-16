import type { KrsNode } from "../types/ast.js";

/** A declaration whose id its block declares again, with the others at that id. */
export interface Twin {
  readonly siblings: Twins;
}

/**
 * What one block declares at one id, where that is more than one declaration.
 *
 * There can be very many, and each is looked for in the same list. A list only
 * grows, and what replaces a child takes its position, so what was read of the
 * last one stays right.
 */
export class Twins {
  private children: readonly KrsNode[] = [];
  private known = 0;
  private own = new Map<Twin, number>();
  private others = new Map<string, number>();

  /** See `BlockOwnership.positionFor`. `twin` is `node`'s. */
  positionFor(
    twin: Twin,
    children: readonly KrsNode[],
    node: KrsNode,
    twinOf: (node: KrsNode) => Twin | undefined,
  ): number | undefined {
    if (children !== this.children) {
      this.children = children;
      this.known = 0;
      this.own.clear();
      this.others.clear();
    }
    for (; this.known < children.length; this.known++) {
      const child = children[this.known];
      if (child.id !== node.id) continue;
      const other = twinOf(child);
      if (other?.siblings === this) this.own.set(other, this.known);
      else if (!this.others.has(child.kind)) this.others.set(child.kind, this.known);
    }
    const [first] = this.others.values();
    return this.own.get(twin) ?? this.others.get(node.kind) ?? first;
  }
}
