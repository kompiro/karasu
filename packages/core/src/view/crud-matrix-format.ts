import {
  type CrudMatrix,
  type CrudTally,
  CRUD_VERB_ORDER,
  cellKey,
  formatCell,
} from "./crud-matrix-extract.js";

export interface CrudMatrixFormatOptions {
  showTotals?: boolean;
}

const DEFAULT_FORMAT_OPTS: Required<CrudMatrixFormatOptions> = { showTotals: true };

function tallyHeader(): string[] {
  return CRUD_VERB_ORDER.map((v) => `Σ${v.charAt(0).toUpperCase()}`);
}

function tallyRow(t: CrudTally): string[] {
  return [String(t.create), String(t.read), String(t.update), String(t.delete)];
}

function emptyTallyRow(): string[] {
  return ["", "", "", ""];
}

function unknownVerbsFootnote(matrix: CrudMatrix): string[] {
  const set = new Set<string>();
  for (const cell of matrix.cells.values()) {
    for (const v of cell.unknownVerbs) set.add(v);
  }
  if (set.size === 0) return [];
  return [`unrecognized verbs (?): ${Array.from(set).sort().join(", ")}`];
}

function omittedFootnote(matrix: CrudMatrix): string[] {
  const lines: string[] = [];
  if (matrix.omitted.rows > 0) lines.push(`omitted ${matrix.omitted.rows} empty row(s)`);
  if (matrix.omitted.columns > 0) lines.push(`omitted ${matrix.omitted.columns} empty column(s)`);
  return lines;
}

export function formatMatrixAsMarkdown(
  matrix: CrudMatrix,
  options: CrudMatrixFormatOptions = {},
): string {
  const opts = { ...DEFAULT_FORMAT_OPTS, ...options };
  if (matrix.rows.length === 0 && matrix.columns.length === 0) {
    return "_(empty matrix)_\n";
  }

  const headerCells = [
    "service",
    "domain",
    "usecase \\ resource",
    ...matrix.columns.map((c) => labelWithFlags(c)),
  ];
  if (opts.showTotals) headerCells.push(...tallyHeader());
  const headerSep = headerCells.map(() => "---");

  const lines: string[] = [];
  lines.push(markdownRow(headerCells));
  lines.push(markdownRow(headerSep));

  for (const row of matrix.rows) {
    const cells: string[] = [row.serviceLabel ?? "", row.domainLabel ?? "", row.label];
    for (const col of matrix.columns) {
      const cell = matrix.cells.get(cellKey(row.rowKey, col.resourceId));
      cells.push(formatCell(cell));
    }
    if (opts.showTotals) {
      const t = matrix.rowTotals.get(row.rowKey);
      cells.push(...(t ? tallyRow(t) : emptyTallyRow()));
    }
    lines.push(markdownRow(cells));
  }

  if (opts.showTotals && matrix.columns.length > 0) {
    for (const verb of CRUD_VERB_ORDER) {
      const cells: string[] = ["", "", `Σ${verb.charAt(0).toUpperCase()}`];
      for (const col of matrix.columns) {
        const t = matrix.columnTotals.get(col.resourceId);
        cells.push(t ? String(t[verb]) : "");
      }
      cells.push(...emptyTallyRow());
      lines.push(markdownRow(cells));
    }
  }

  const footnotes = [...omittedFootnote(matrix), ...unknownVerbsFootnote(matrix)];
  if (footnotes.length > 0) {
    lines.push("");
    for (const f of footnotes) lines.push(`> ${f}`);
  }

  return lines.join("\n") + "\n";
}

export function formatMatrixAsCsv(
  matrix: CrudMatrix,
  options: CrudMatrixFormatOptions = {},
): string {
  const opts = { ...DEFAULT_FORMAT_OPTS, ...options };
  const lines: string[] = [];
  const header = ["service", "domain", "usecase", ...matrix.columns.map((c) => labelWithFlags(c))];
  if (opts.showTotals) header.push(...tallyHeader());
  if (matrix.cells.size > 0) header.push("unknown_verbs");
  lines.push(header.map(csvEscape).join(","));

  for (const row of matrix.rows) {
    const cells: string[] = [row.serviceLabel ?? "", row.domainLabel ?? "", row.label];
    const unknownInRow = new Set<string>();
    for (const col of matrix.columns) {
      const cell = matrix.cells.get(cellKey(row.rowKey, col.resourceId));
      cells.push(formatCell(cell));
      if (cell) for (const v of cell.unknownVerbs) unknownInRow.add(v);
    }
    if (opts.showTotals) {
      const t = matrix.rowTotals.get(row.rowKey);
      cells.push(...(t ? tallyRow(t) : emptyTallyRow()));
    }
    if (matrix.cells.size > 0) cells.push(Array.from(unknownInRow).sort().join("|"));
    lines.push(cells.map(csvEscape).join(","));
  }

  if (opts.showTotals && matrix.columns.length > 0) {
    for (const verb of CRUD_VERB_ORDER) {
      const cells: string[] = ["", "", `Σ${verb.charAt(0).toUpperCase()}`];
      for (const col of matrix.columns) {
        const t = matrix.columnTotals.get(col.resourceId);
        cells.push(t ? String(t[verb]) : "");
      }
      cells.push(...emptyTallyRow());
      if (matrix.cells.size > 0) cells.push("");
      lines.push(cells.map(csvEscape).join(","));
    }
  }

  return lines.join("\n") + "\n";
}

/** One table row. */
function markdownRow(cells: readonly string[]): string {
  return `| ${cells.map(markdownCell).join(" | ")} |`;
}

/** A line break in a label would end the row, and a `|` its cell. */
function markdownCell(text: string): string {
  return text.replace(/\r\n?|\n/g, " ").replace(/\|/g, "\\|");
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function labelWithFlags(col: { label: string; external: boolean }): string {
  return col.external ? `${col.label} [external]` : col.label;
}
