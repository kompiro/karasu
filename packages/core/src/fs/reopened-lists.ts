import type { KrsNode, LinkEntry } from "../types/ast.js";
import type { InfraContentField, InfraMergedField } from "./infra-merge.js";

/** A block with lists that S3 / S4 / S4.5 union. An `organization` has only `links`. */
export type ListedBlock = { properties: { links: LinkEntry[] } } & Partial<
  Pick<KrsNode, "tags" | "annotations" | "annotationParams" | "facets">
>;

interface List<T> {
  read: (block: ListedBlock) => readonly T[];
  /** Entries with one key are the same entry. */
  key: (entry: T) => string;
  write: (block: ListedBlock, entries: T[]) => void;
}
const list = <T>(
  read: List<T>["read"],
  key: List<T>["key"],
  write: List<T>["write"],
): List<unknown> => ({ read, key, write }) as List<unknown>;
const itself = (value: string): string => value;

/**
 * Every unioned list. It does not typecheck while one that `INFRA_MERGE_POLICY`
 * merges is missing.
 */
const LISTS = {
  tags: list(
    (b) => b.tags ?? [],
    itself,
    (b, tags) => {
      b.tags = tags;
    },
  ),
  annotations: list(
    (b) => b.annotations ?? [],
    itself,
    (b, annotations) => {
      b.annotations = annotations;
    },
  ),
  // One entry per annotation, so its parameters are one declaration's.
  annotationParams: list(
    (b) => Object.entries(b.annotationParams ?? {}),
    ([name]) => name,
    (b, params) => {
      b.annotationParams = Object.fromEntries(params);
    },
  ),
  facets: list(
    (b) => b.facets ?? [],
    itself,
    (b, facets) => {
      b.facets = facets;
    },
  ),
  links: list(
    (b) => b.properties.links,
    (link) => JSON.stringify([link.url, link.label ?? null]),
    (b, links) => {
      b.properties.links = links;
    },
  ),
} satisfies Record<
  Exclude<InfraMergedField, InfraContentField | "label" | "description">,
  List<unknown>
>;
const ALL_LISTS: readonly List<unknown>[] = Object.values(LISTS);

/** Which declarations a block's lists come from: one, or those of two blocks, in merge order. */
type Origin = { of: ListedBlock } | { parts: readonly [Origin, Origin] };

/** What the declarations behind an origin say together. */
interface Statement {
  /** Closest to the entry first, then as merged. */
  declarations: ReadonlySet<ListedBlock>;
  /** By key, each entry of a list with the distance of the closest declaration that has it. */
  entries: (of: List<unknown>) => ReadonlyMap<string, { entry: unknown; depth: number }>;
}

/**
 * S3 / S4 / S4.5: the tags, annotations (with their parameters), facets and links
 * of a reopened block are the union of every declaration's, with no diagnostic
 * (#3809, #4234). Entries are ordered by the distance of the closest declaration
 * that has them, then by merge order, and within a declaration as written, so the
 * result does not depend on which file the bottom-up merge reached first.
 *
 * A merge only notes which declarations came together. The lists are put together
 * by {@link gather}, once nothing more arrives, and only for the model that is
 * shown: put together in every merge, a long list behind many files would be read
 * and copied for each of them. Until then a merged block has the lists it was
 * made with, so {@link has} and {@link covers} answer for what it will have.
 */
export class ReopenedLists {
  private origins = new WeakMap<ListedBlock, Origin>();
  private statements = new WeakMap<Origin, Statement>();

  /** `depthOf` is the distance from the entry of the file a declaration is in. */
  constructor(private readonly depthOf: (declaration: object) => number) {}

  /** `copy` stands for the same declarations as `source`. */
  inherit(copy: ListedBlock, source: ListedBlock): void {
    this.origins.set(copy, this.originOf(source));
  }

  union(target: ListedBlock, source: ListedBlock): void {
    const [mine, theirs] = [this.originOf(target), this.originOf(source)];
    if (mine !== theirs) this.origins.set(target, { parts: [mine, theirs] });
  }

  private isReopened(block: ListedBlock): boolean {
    return "parts" in this.originOf(block);
  }

  /**
   * Whether {@link gather} is needed for `block`, which is copied for it. Annotation
   * parameters always count as new.
   */
  lacksEntries(block: ListedBlock): boolean {
    if (!this.isReopened(block)) return false;
    const { entries } = this.statementOf(block);
    return ALL_LISTS.some((of) => {
      const [has, all] = [of.read(block), [...entries(of).values()]];
      return has.length !== all.length || has.some((entry, i) => entry !== all[i].entry);
    });
  }

  /** Gives `block`, whose fields and `properties` may be set, the lists of all its declarations. */
  gather(block: ListedBlock): void {
    const { entries } = this.statementOf(block);
    for (const of of ALL_LISTS) {
      const all = entries(of);
      if (all.size > 0) {
        of.write(
          block,
          [...all.values()].map(({ entry }) => entry),
        );
      }
    }
  }

  hasTag(block: ListedBlock, tag: string): boolean {
    if (!this.isReopened(block)) return LISTS.tags.read(block).includes(tag);
    return this.statementOf(block).entries(LISTS.tags).has(tag);
  }

  /**
   * Whether merging `source` into `target` would add nothing: no entry, and no
   * other parameters of an annotation, from a closer declaration.
   */
  covers(target: ListedBlock, source: ListedBlock): boolean {
    const held = this.statementOf(target);
    const names = new Set<string>();
    // The closest first, so the first parameters of an annotation are `source`'s.
    for (const declaration of this.statementOf(source).declarations) {
      if (held.declarations.has(declaration)) continue;
      for (const of of ALL_LISTS) {
        const entries = of.read(declaration);
        if (entries.length === 0) continue;
        const mine = held.entries(of);
        for (const entry of entries) {
          const key = of.key(entry);
          const known = mine.get(key);
          if (!known) return false;
          if (of !== LISTS.annotationParams || names.has(key)) continue;
          names.add(key);
          const closer = this.depthOf(declaration) < known.depth;
          if (closer && JSON.stringify(known.entry) !== JSON.stringify(entry)) return false;
        }
      }
    }
    return true;
  }

  private originOf(block: ListedBlock): Origin {
    const known = this.origins.get(block);
    if (known) return known;
    const origin = { of: block };
    this.origins.set(block, origin);
    return origin;
  }

  private statementOf(block: ListedBlock): Statement {
    const origin = this.originOf(block);
    const known = this.statements.get(origin);
    if (known) return known;
    const declarations = new Set(
      [...declarationsBehind(origin)]
        .map((declaration) => ({ declaration, depth: this.depthOf(declaration) }))
        // Not a difference: an unknown file's distance is infinite.
        .sort((a, b) => (a.depth === b.depth ? 0 : a.depth < b.depth ? -1 : 1))
        .map(({ declaration }) => declaration),
    );
    const read = new Map<List<unknown>, Map<string, { entry: unknown; depth: number }>>();
    const entries = (of: List<unknown>) => {
      let all = read.get(of);
      if (!all) {
        read.set(of, (all = new Map()));
        for (const declaration of declarations) {
          const depth = this.depthOf(declaration);
          for (const entry of of.read(declaration)) {
            const key = of.key(entry);
            if (!all.has(key)) all.set(key, { entry, depth });
          }
        }
      }
      return all;
    };
    const statement = { declarations, entries };
    this.statements.set(origin, statement);
    return statement;
  }
}

/** Each once, as merged. Not recursive: very many files can reopen one block. */
function* declarationsBehind(origin: Origin): Iterable<ListedBlock> {
  const seen = new Set<Origin>();
  const stack = [origin];
  for (let next = stack.pop(); next; next = stack.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    if ("of" in next) yield next.of;
    else stack.push(next.parts[1], next.parts[0]);
  }
}
