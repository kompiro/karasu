import { canonicalId, finishId, pascalWords, reserveId } from "./identifier.js";

/**
 * The ids derived from each table name, allocated once per translation so a
 * table gets the same words in every id that names it: its `table`
 * (`OrdersTable`), its conceptual `entity` (`Orders`, the PascalCase table
 * name with no pluralization so the SQL origin stays traceable, ADR-644
 * case D) and its binding `usecase` (`ManageOrders`). The table and entity
 * ids differ, so an entity and its physical table never collide.
 *
 * Two tables whose names canonicalize alike (`order_items` and `orderItems`)
 * are different tables, so the later one gets a numeric suffix and a warning:
 * otherwise both would be declared under one parent, which the parser rejects
 * (KRS016).
 */
export class TableIds {
  private readonly wordsByName = new Map<string, string>();
  private readonly used = new Set<string>();

  constructor(
    tables: readonly { name: string }[],
    private readonly onWarning?: (message: string) => void,
  ) {
    for (const t of tables) this.words(t.name);
  }

  /** Keyed lowercased, as parseTables keys tables. */
  private words(tableName: string): string {
    const key = tableName.toLowerCase();
    let words = this.wordsByName.get(key);
    if (words === undefined) {
      words = reserveId(pascalWords(tableName) || "Unnamed", this.used, (from, to) =>
        this.onWarning?.(`Two tables map to the id "${from}"; renamed one to "${to}".`),
      );
      this.wordsByName.set(key, words);
    }
    return words;
  }

  table(tableName: string): string {
    return finishId(`${this.words(tableName)}Table`) ?? "Table";
  }

  entity(tableName: string): string {
    return finishId(this.words(tableName)) ?? "Entity";
  }

  usecase(tableName: string): string {
    return finishId(`Manage${this.words(tableName)}`) ?? "Manage";
  }
}

export function deriveDbName(inputName: string | undefined): string {
  return canonicalId(inputName) ?? "Database";
}
