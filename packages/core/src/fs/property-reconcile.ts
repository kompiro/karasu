import type { Diagnostic, KrsFile, KrsNode } from "../types/ast.js";
import type { SourceRange } from "../types/tokens.js";
import type { BlockOwnership } from "./block-ownership.js";
import { isInfra } from "./infra-merge.js";
import { resolvePath } from "./path-utils.js";
import { type ListedBlock, ReopenedLists } from "./reopened-lists.js";

type ReconciledProperty = "label" | "description";
type TextBlock = ReconciledBlock & { label?: string; properties: { description?: string } };
type BlockKind = "system" | "deploy" | "organization";

/** A block reconciled across files: `system`, `deploy`, `organization` or infra. */
interface ReconciledBlock {
  id: string;
  loc: SourceRange;
}

interface PropertyOrigin {
  /** Distance of the declaring file from the entry; unknown files sort last. */
  depth: number;
  loc: SourceRange;
}

/**
 * S3 / S4 / S4.5 of the syntax reference: when a `system`, `deploy`,
 * `organization` or infra block is reopened across files, its `label` /
 * `description` come from the file closest to the entry
 * (`ImportResolver.resolve(entryPath)`).
 *
 * The resolver merges bottom-up, so a deeper file's value can reach a block
 * before a closer file's does. Deciding by merge order let a label two levels
 * down beat one a single level down (#3713). Here the distance travels with the
 * value: a value filled in from a deeper file keeps that file's distance, and a
 * conflict is decided by distance, with merge order (the earlier `import`) as
 * the tie-break. One instance per `resolve()`.
 */
export class PropertyReconciler {
  /** The file each reopenable block was parsed from. */
  private blockFile = new WeakMap<object, string>();
  /** Each loaded file's shortest import distance from the entry. */
  private fileDepth = new Map<string, number>();
  /** Where a property's current value came from, once it is not the block's own. */
  private propertyOrigin = new WeakMap<object, Map<ReconciledProperty, PropertyOrigin>>();
  /**
   * Every value a block's property was declared with across the files merged
   * into it, by the closest origin. Kept on the block, not by id: a merge into
   * a block that never reaches the model (the rest of a named-import source)
   * must not decide the warning.
   */
  private conflicts = new WeakMap<object, Map<ReconciledProperty, Map<string, PropertyOrigin>>>();
  private readonly lists = new ReopenedLists((block) => this.blockDepth(block));

  constructor(private readonly report: (diagnostic: Diagnostic) => void) {}

  /** Files every block of `file` that another file can reopen under `filePath`. */
  recordBlocks(file: KrsFile, filePath: string): void {
    const blocks: object[] = [
      ...file.systems,
      ...file.deploys,
      ...file.organizations,
      ...file.databases,
      ...file.queues,
      ...file.storages,
      ...file.systems.flatMap((system) => system.children.filter(isInfra)),
    ];
    for (const block of blocks) this.blockFile.set(block, filePath);
  }

  /** A copy of `source` (a named-import stub) stands for the same declaration. */
  inherit(copy: object, source: object): void {
    const file = this.blockFile.get(source);
    if (file !== undefined) this.blockFile.set(copy, file);
    const origins = this.propertyOrigin.get(source);
    if (origins) this.propertyOrigin.set(copy, new Map(origins));
    const conflicts = this.conflicts.get(source);
    if (conflicts) {
      this.conflicts.set(
        copy,
        new Map([...conflicts].map(([property, values]) => [property, new Map(values)])),
      );
    }
    if (file !== undefined && "properties" in source) {
      this.lists.inherit(copy as ListedBlock, source as ListedBlock);
    }
  }

  /**
   * Breadth-first distance from the entry to every loaded file, over the same
   * edges the merge follows (a directory import reaches each file Pass 1
   * expanded). The shortest path counts: a file reached both directly and
   * through another file is one step away.
   */
  measureFileDepths(
    fileMap: Map<string, KrsFile>,
    entryPath: string,
    dirExpansions: Map<string, string[]>,
  ): void {
    const depth = new Map<string, number>([[entryPath, 0]]);
    const queue = [entryPath];
    for (let i = 0; i < queue.length; i++) {
      const filePath = queue[i];
      const file = fileMap.get(filePath);
      if (!file) continue;
      const next = (depth.get(filePath) ?? 0) + 1;
      for (const nodeImport of file.nodeImports) {
        if (nodeImport.path === "") continue;
        const targets = nodeImport.path.endsWith("/")
          ? (dirExpansions.get(resolvePath(filePath, nodeImport.path)) ?? [])
          : [resolvePath(filePath, nodeImport.path)];
        for (const target of targets) {
          if (depth.has(target) || !fileMap.has(target)) continue;
          depth.set(target, next);
          queue.push(target);
        }
      }
    }
    this.fileDepth = depth;
  }

  reconcileLabel(
    target: ReconciledBlock & { label?: string },
    source: ReconciledBlock & { label?: string },
  ): void {
    this.reconcile(
      target,
      source,
      "label",
      (block) => block.label,
      (block, value) => {
        block.label = value;
      },
    );
  }

  reconcileDescription(
    target: ReconciledBlock & { properties: { description?: string } },
    source: ReconciledBlock & { properties: { description?: string } },
  ): void {
    this.reconcile(
      target,
      source,
      "description",
      (block) => block.properties.description,
      (block, value) => {
        block.properties.description = value;
      },
    );
  }

  /**
   * The tags, annotations, facets and links of a reopened `system` (S3) or infra
   * block (S4.5): see {@link ReopenedLists}.
   */
  unionLists(target: ListedBlock, source: ListedBlock): void {
    this.lists.union(target, source);
  }

  /** The links of a reopened `organization` (S4), the only one of those lists it has. */
  unionLinks(target: ListedBlock, source: ListedBlock): void {
    this.lists.union(target, source);
  }

  /** S4.5: what a reopened infra block says of itself, by the same rules as a `system`'s (#4234). */
  reconcileInfra(target: TextBlock & ListedBlock, source: TextBlock & ListedBlock): void {
    this.reconcileLabel(target, source);
    this.reconcileDescription(target, source);
    this.unionLists(target, source);
  }

  /** Whether {@link gatherLists} would change `block`. */
  lacksEntries(block: ListedBlock): boolean {
    return this.lists.lacksEntries(block);
  }

  /** Once nothing more arrives, on a block whose fields and `properties` may be set. */
  gatherLists(block: ListedBlock): void {
    this.lists.gather(block);
  }

  /** Whether `block` has, or will have once its lists are gathered, the tag `external`. */
  readonly isExternal = (block: ListedBlock): boolean => this.lists.isExternal(block);

  /**
   * Whether reopening `target` with `source` would leave its `label`,
   * `description` and lists as they are, but for the order of the lists.
   */
  hasAllOf(target: TextBlock & ListedBlock, source: TextBlock & ListedBlock): boolean {
    const keeps = (property: ReconciledProperty, mine = "", theirs = "") =>
      theirs.trim() === "" ||
      theirs.trim() === mine.trim() ||
      (mine.trim() !== "" &&
        this.originOf(target, property).depth <= this.originOf(source, property).depth);
    return (
      keeps("label", target.label, source.label) &&
      keeps("description", target.properties.description, source.properties.description) &&
      this.lists.covers(target, source)
    );
  }

  /**
   * - `target` unset → take `source`'s value and its origin
   * - both set and different → the closer origin wins (ties keep `target`, the
   *   one merged first), and the conflict is kept for {@link reportConflicts}
   *
   * Conflicts `source` collected in its own file's merge move to `target` with it.
   */
  private reconcile<B extends ReconciledBlock>(
    target: B,
    source: B,
    property: ReconciledProperty,
    get: (block: B) => string | undefined,
    set: (block: B, value: string | undefined) => void,
  ): void {
    const t = get(target)?.trim() ?? "";
    const s = get(source)?.trim() ?? "";
    if (!s) return;
    for (const [value, origin] of this.conflicts.get(source)?.get(property) ?? []) {
      this.recordConflictValue(target, property, value, origin);
    }
    const sourceOrigin = this.originOf(source, property);
    if (!t) {
      set(target, get(source));
      this.originsOf(target).set(property, sourceOrigin);
      return;
    }
    const targetOrigin = this.originOf(target, property);
    if (t === s) {
      // The same value declared closer: keep the closer origin, or a later,
      // farther conflicting value could beat it.
      if (sourceOrigin.depth < targetOrigin.depth)
        this.originsOf(target).set(property, sourceOrigin);
      return;
    }
    if (sourceOrigin.depth < targetOrigin.depth) {
      set(target, get(source));
      this.originsOf(target).set(property, sourceOrigin);
    }
    // Reported once the whole graph is merged: an intermediate file's verdict
    // can be reversed at the root, and a warning must name the final winner.
    this.recordConflictValue(target, property, t, targetOrigin);
    this.recordConflictValue(target, property, s, sourceOrigin);
  }

  private recordConflictValue(
    block: object,
    property: ReconciledProperty,
    value: string,
    origin: PropertyOrigin,
  ): void {
    let byProperty = this.conflicts.get(block);
    if (!byProperty) {
      byProperty = new Map();
      this.conflicts.set(block, byProperty);
    }
    let values = byProperty.get(property);
    if (!values) {
      values = new Map();
      byProperty.set(property, values);
    }
    const known = values.get(value);
    if (!known || origin.depth < known.depth) values.set(value, origin);
  }

  /**
   * One `system-property-conflict` per value that lost, naming the value the
   * merged model ended with and anchored on the losing declaration (the one to
   * edit). `related` points at the declaration the value in use came from. Reads
   * the blocks `merged` holds, so only merges that reached the model count.
   * Infra is left out: S4.5 keeps its conflicts silent. Call once, after the
   * merge.
   */
  reportConflicts(merged: KrsFile): void {
    type Block = ReconciledBlock & { label?: string; properties?: { description?: string } };
    const blocks: (readonly [BlockKind, Block])[] = [
      ...merged.systems.map((b) => ["system", b] as const),
      ...merged.deploys.map((b) => ["deploy", b] as const),
      ...merged.organizations.map((b) => ["organization", b] as const),
    ];
    for (const [blockKind, block] of blocks) {
      for (const [property, values] of this.conflicts.get(block) ?? []) {
        const chosen =
          (property === "label" ? block.label : block.properties?.description)?.trim() ?? "";
        for (const [ignored, origin] of values) {
          if (ignored === chosen) continue;
          this.report({
            severity: "warning",
            code: "system-property-conflict",
            params: { blockId: block.id, blockKind, property, chosen, ignored },
            loc: origin.loc,
            related: [{ role: "kept", loc: this.originOf(block, property).loc }],
          });
        }
      }
    }
  }

  private originOf(block: ReconciledBlock, property: ReconciledProperty): PropertyOrigin {
    const recorded = this.propertyOrigin.get(block)?.get(property);
    if (recorded) return recorded;
    return { depth: this.blockDepth(block), loc: block.loc };
  }

  /** The distance of the file `block` was declared in; unknown files sort last. */
  private blockDepth(block: object): number {
    const file = this.blockFile.get(block);
    const depth = file !== undefined ? this.fileDepth.get(file) : undefined;
    return depth ?? Number.POSITIVE_INFINITY;
  }

  private originsOf(block: object): Map<ReconciledProperty, PropertyOrigin> {
    let origins = this.propertyOrigin.get(block);
    if (!origins) {
      origins = new Map();
      this.propertyOrigin.set(block, origins);
    }
    return origins;
  }
}

/** Gathers the lists of every reopened `system` and infra block of `entry`, in blocks of its own. */
export function gatherReopened(
  entry: KrsFile,
  reconciler: PropertyReconciler,
  blocks: BlockOwnership,
): void {
  const gather = (list: KrsNode[], block: KrsNode) =>
    reconciler.gatherLists(blocks.writable(entry, list, block));
  const reopened = (list: readonly KrsNode[]) => list.filter((b) => reconciler.lacksEntries(b));
  for (const list of [entry.systems, entry.databases, entry.queues, entry.storages]) {
    for (const block of reopened(list)) gather(list, block);
  }
  for (const system of entry.systems) {
    const infra = reopened(system.children);
    if (infra.length === 0) continue;
    const { children } = blocks.writable(entry, entry.systems, system);
    for (const block of infra) gather(children, block);
  }
}
