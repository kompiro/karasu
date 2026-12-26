import { nodePathRefId, parseNodePathRefId } from "../parser/node-path.js";
import type { KrsNode, SystemNode, ResourceNode, ClientResourceKind } from "../types/ast.js";
import { type InfraKind } from "../types/ast.js";
import {
  isWriteOperation,
  isRecognizedResourceOperation,
  type ResourceOperation,
} from "../spec/operations.js";
import {
  clientStorageLabel,
  indexPhysicalTargets,
  infraLeafKey,
  type PhysicalTargetIndex,
} from "../spec/infra-index.js";

export type { InfraKind };

export type CrudVerb = "create" | "read" | "update" | "delete";

const CRUD_VERBS: readonly CrudVerb[] = ["create", "read", "update", "delete"];

export interface CrudMatrixRow {
  /**
   * What tells this row from every other: the usecase's full path in the
   * `nodePathRefId` text form. `cells` (through {@link cellKey}) and `rowTotals`
   * are keyed by it, not by `usecaseId`, which only has to be unique within its
   * parent (KRS016): two domains may both hold a `usecase Create` (#4300).
   */
  rowKey: string;
  usecaseId: string;
  label: string;
  serviceId: string | undefined;
  serviceLabel: string | undefined;
  /**
   * The domain holding the usecase. Every output prints `serviceLabel` and
   * `domainLabel` in columns of their own, left of the usecase, so rows whose
   * `label` is the same can be told apart when either of those differs.
   */
  domainId: string | undefined;
  domainLabel: string | undefined;
}

export interface CrudMatrixColumn {
  resourceId: string;
  label: string;
  infraKind: InfraKind | undefined;
  external: boolean;
  /**
   * The client whose storage this column is (#3794). Set, with `storageKind`,
   * only when one declaration answers the column's `<ClientId>.<Id>` key;
   * `infraKind` is then undefined.
   */
  clientId?: string;
  storageKind?: ClientResourceKind;
}

export interface CrudMatrixCell {
  recognized: ReadonlySet<CrudVerb>;
  hasUnknown: boolean;
  unknownVerbs: readonly string[];
  declared: boolean;
  isWrite: boolean;
}

export interface CrudTally {
  create: number;
  read: number;
  update: number;
  delete: number;
}

export interface CrudMatrixOptions {
  serviceFilter?: readonly string[];
  infraFilter?: readonly InfraKind[];
  externalOnly?: boolean;
  excludeExternal?: boolean;
  writesOnly?: boolean;
  /** When true, drop rows / columns whose every cell is empty. Default false. */
  omitEmpty?: boolean;
}

export interface CrudMatrix {
  rows: CrudMatrixRow[];
  columns: CrudMatrixColumn[];
  cells: Map<string, CrudMatrixCell>;
  rowTotals: Map<string, CrudTally>;
  columnTotals: Map<string, CrudTally>;
  omitted: { rows: number; columns: number };
}

/**
 * Key of one cell in {@link CrudMatrix.cells}, from a row's `rowKey` and a
 * column's `resourceId`. A JSON array and not a separator join: a quoted id may
 * hold any separator, and two cells would then share a key (TPL-1352).
 */
export function cellKey(rowKey: string, columnId: string): string {
  return JSON.stringify([rowKey, columnId]);
}

function emptyTally(): CrudTally {
  return { create: 0, read: 0, update: 0, delete: 0 };
}

function tallyAdd(into: CrudTally, verbs: ReadonlySet<CrudVerb>): void {
  for (const v of verbs) into[v] += 1;
}

interface UsecaseRecord {
  rowKey: string;
  usecase: KrsNode;
  service: KrsNode | undefined;
  domain: KrsNode | undefined;
  resources: ResourceNode[];
}

function collectUsecases(systems: readonly SystemNode[]): UsecaseRecord[] {
  const out: UsecaseRecord[] = [];
  function walk(
    node: KrsNode,
    service: KrsNode | undefined,
    domain: KrsNode | undefined,
    parentPath: readonly string[],
  ): void {
    const path = [...parentPath, node.id];
    const nextService = node.kind === "service" ? node : service;
    const nextDomain = node.kind === "domain" ? node : domain;
    if (node.kind === "usecase") {
      const resources = node.children.filter((c): c is ResourceNode => c.kind === "resource");
      out.push({
        rowKey: nodePathRefId(path),
        usecase: node,
        service: nextService,
        domain: nextDomain,
        resources,
      });
      return;
    }
    for (const child of node.children) walk(child, nextService, nextDomain, path);
  }
  for (const sys of systems) {
    for (const child of sys.children) walk(child, undefined, undefined, [sys.id]);
  }
  return out;
}

interface ColumnSeed {
  resourceId: string;
  label: string;
  infraKind?: InfraKind;
  clientId?: string;
  storageKind?: ClientResourceKind;
}

/**
 * One matrix column per declared infra leaf and per client storage with an id
 * (#3794), flattened to `<parent>.<child>` keys.
 *
 * Derived from the shared target index rather than a local walk: the reference
 * check and the coverage report answer questions about the same "what can a
 * reference name" set, and hand-written copies of that walk is how they end up
 * disagreeing (TPL-1720). A key two same-id clients both declare is still one
 * column (references reach it by that key), with no client or kind of its own.
 */
function buildColumnSeeds(targets: PhysicalTargetIndex): Map<string, ColumnSeed> {
  const map = new Map<string, ColumnSeed>();
  for (const block of targets.infra.values()) {
    for (const leafId of block.leafIds) {
      const id = infraLeafKey(block.infraId, leafId);
      map.set(id, {
        resourceId: id,
        label: block.leafLabels.get(leafId) ?? leafId,
        infraKind: block.kind,
      });
    }
  }
  for (const client of targets.clients.values()) {
    for (const [storageId, candidates] of client.storages) {
      const id = infraLeafKey(client.clientId, storageId);
      const only = candidates.length === 1 ? candidates[0] : undefined;
      map.set(id, {
        resourceId: id,
        label: only ? clientStorageLabel(only) : id,
        ...(only ? { clientId: only.clientId, storageKind: only.storageKind } : {}),
      });
    }
  }
  return map;
}

interface VerbBuckets {
  recognized: Set<CrudVerb>;
  unknown: string[];
}

function classifyVerbs(operations: readonly ResourceOperation[] | undefined): VerbBuckets {
  const recognized = new Set<CrudVerb>();
  const unknown: string[] = [];
  if (!operations) return { recognized, unknown };
  for (const op of operations) {
    if (op.decoratedAs && op.decoratedAs.length > 0) {
      // Decoration wins: contribute the mapped CRUD verbs, no `?` suffix.
      for (const v of op.decoratedAs) recognized.add(v);
      continue;
    }
    if (isRecognizedResourceOperation(op.verb)) {
      recognized.add(op.verb);
    } else {
      unknown.push(op.verb);
    }
  }
  return { recognized, unknown };
}

export function extractCrudMatrix(
  systems: readonly SystemNode[],
  options: CrudMatrixOptions = {},
  /**
   * Model-wide `<Parent>.<Child>` targets (#3794): pass the compile result's
   * `physicalTargets` so top-level clients reach the matrix. Defaults to an
   * index of `systems`.
   */
  targets: PhysicalTargetIndex = indexPhysicalTargets(systems),
): CrudMatrix {
  const records = collectUsecases(systems);
  const infraIndex = buildColumnSeeds(targets);

  // Determine column set: all infra sub-resources and identified client
  // storages, plus any usecase-referenced resources that resolve to neither
  // (e.g. inline external resources).
  const columnMap = new Map<string, CrudMatrixColumn>();
  for (const seed of infraIndex.values()) {
    columnMap.set(seed.resourceId, {
      resourceId: seed.resourceId,
      label: seed.label,
      infraKind: seed.infraKind,
      external: false,
      ...(seed.clientId !== undefined ? { clientId: seed.clientId } : {}),
      ...(seed.storageKind !== undefined ? { storageKind: seed.storageKind } : {}),
    });
  }
  for (const rec of records) {
    for (const res of rec.resources) {
      const seed = infraIndex.get(res.id);
      const external = res.tags.includes("external");
      const existing = columnMap.get(res.id);
      if (existing) {
        if (external && !existing.external) {
          columnMap.set(res.id, { ...existing, external: true });
        }
      } else {
        columnMap.set(res.id, {
          resourceId: res.id,
          label: seed?.label ?? res.label ?? res.id,
          infraKind: seed?.infraKind,
          external,
        });
      }
    }
  }

  // Apply column-side filters.
  const columnFiltered = Array.from(columnMap.values()).filter((col) => {
    if (options.externalOnly && !col.external) return false;
    if (options.excludeExternal && col.external) return false;
    if (options.infraFilter && options.infraFilter.length > 0) {
      if (!col.infraKind || !options.infraFilter.includes(col.infraKind)) return false;
    }
    return true;
  });
  const allowedColumnIds = new Set(columnFiltered.map((c) => c.resourceId));

  // Build cells from records.
  const cells = new Map<string, CrudMatrixCell>();
  const rowMap = new Map<string, CrudMatrixRow>();
  for (const rec of records) {
    const serviceId = rec.service?.id;
    if (
      options.serviceFilter &&
      options.serviceFilter.length > 0 &&
      (!serviceId || !options.serviceFilter.includes(serviceId))
    ) {
      continue;
    }

    rowMap.set(rec.rowKey, {
      rowKey: rec.rowKey,
      usecaseId: rec.usecase.id,
      label: rec.usecase.label ?? rec.usecase.id,
      serviceId,
      serviceLabel: rec.service?.label ?? rec.service?.id,
      domainId: rec.domain?.id,
      domainLabel: rec.domain?.label ?? rec.domain?.id,
    });

    for (const res of rec.resources) {
      if (!allowedColumnIds.has(res.id)) continue;
      const { recognized, unknown } = classifyVerbs(res.properties.operations);
      const declared = (res.properties.operations?.length ?? 0) > 0;
      const isWrite = isWriteOperation(res.properties.operations);

      const key = cellKey(rec.rowKey, res.id);
      const prior = cells.get(key);
      if (prior) {
        cells.set(key, {
          recognized: new Set([...prior.recognized, ...recognized]),
          hasUnknown: prior.hasUnknown || unknown.length > 0,
          unknownVerbs: dedup([...prior.unknownVerbs, ...unknown]),
          declared: prior.declared || declared,
          isWrite: prior.isWrite || isWrite,
        });
      } else {
        cells.set(key, {
          recognized,
          hasUnknown: unknown.length > 0,
          unknownVerbs: dedup(unknown),
          declared,
          isWrite,
        });
      }
    }
  }

  // writesOnly: drop rows whose only cells are read-only, drop columns receiving no writes.
  if (options.writesOnly) {
    for (const [key, cell] of cells) {
      if (!cell.isWrite) cells.delete(key);
    }
  }

  let rows = Array.from(rowMap.values()).sort(compareRows);
  let columns = columnFiltered.sort(compareColumns);

  // writesOnly: prune rows/columns left with no cells
  if (options.writesOnly) {
    rows = rows.filter((r) => columns.some((c) => cells.has(cellKey(r.rowKey, c.resourceId))));
    columns = columns.filter((c) => rows.some((r) => cells.has(cellKey(r.rowKey, c.resourceId))));
  }

  const rowTotals = new Map<string, CrudTally>();
  const columnTotals = new Map<string, CrudTally>();
  for (const r of rows) rowTotals.set(r.rowKey, emptyTally());
  for (const c of columns) columnTotals.set(c.resourceId, emptyTally());

  for (const r of rows) {
    for (const c of columns) {
      const cell = cells.get(cellKey(r.rowKey, c.resourceId));
      if (!cell) continue;
      tallyAdd(rowTotals.get(r.rowKey)!, cell.recognized);
      tallyAdd(columnTotals.get(c.resourceId)!, cell.recognized);
    }
  }

  let omitted = { rows: 0, columns: 0 };
  if (options.omitEmpty) {
    const hasAnyCell = (rowKey: string, colId: string): boolean =>
      cells.has(cellKey(rowKey, colId));
    const keptRows = rows.filter((r) => columns.some((c) => hasAnyCell(r.rowKey, c.resourceId)));
    const keptCols = columns.filter((c) => rows.some((r) => hasAnyCell(r.rowKey, c.resourceId)));
    omitted = { rows: rows.length - keptRows.length, columns: columns.length - keptCols.length };
    rows = keptRows;
    columns = keptCols;
  }

  return { rows, columns, cells, rowTotals, columnTotals, omitted };
}

function dedup(arr: readonly string[]): string[] {
  return Array.from(new Set(arr));
}

/**
 * Rows sort by the labels of the service, the domain and the usecase, in the order
 * of their columns. Where two services or two domains have one label, their paths
 * keep the rows of each together.
 */
function compareRows(a: CrudMatrixRow, b: CrudMatrixRow): number {
  const [pathA, pathB] = [a, b].map((row) => parseNodePathRefId(row.rowKey).slice(0, -1));
  // A service is the second segment, below its system. A domain may have none.
  const serviceOf = (row: CrudMatrixRow, path: string[]): string =>
    row.serviceId === undefined ? "" : nodePathRefId(path.slice(0, 2));
  return (
    (a.serviceLabel ?? a.serviceId ?? "").localeCompare(b.serviceLabel ?? b.serviceId ?? "") ||
    compareIdentity(serviceOf(a, pathA), serviceOf(b, pathB)) ||
    (a.domainLabel ?? a.domainId ?? "").localeCompare(b.domainLabel ?? b.domainId ?? "") ||
    compareIdentity(nodePathRefId(pathA), nodePathRefId(pathB)) ||
    a.label.localeCompare(b.label)
  );
}

/** By code unit: `localeCompare` answers 0 for some strings that differ. */
function compareIdentity(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

const INFRA_ORDER: Record<InfraKind, number> = { database: 0, queue: 1, storage: 2 };

function compareColumns(a: CrudMatrixColumn, b: CrudMatrixColumn): number {
  const oa = a.infraKind ? INFRA_ORDER[a.infraKind] : 99;
  const ob = b.infraKind ? INFRA_ORDER[b.infraKind] : 99;
  if (oa !== ob) return oa - ob;
  return a.label.localeCompare(b.label);
}

/**
 * Render a single cell to the canonical short string used by md / svg / panel.
 * Returns "" for empty (no relation), "?" for related-but-undeclared, otherwise
 * concatenated capital initials in CRUD order with "?" suffix when unknown
 * verbs are present.
 */
export function formatCell(cell: CrudMatrixCell | undefined): string {
  if (!cell) return "";
  if (!cell.declared && cell.recognized.size === 0 && !cell.hasUnknown) return "?";
  let out = "";
  for (const v of CRUD_VERBS) {
    if (cell.recognized.has(v)) out += v.charAt(0).toUpperCase();
  }
  if (cell.hasUnknown) out += "?";
  return out;
}

export const CRUD_VERB_ORDER = CRUD_VERBS;
