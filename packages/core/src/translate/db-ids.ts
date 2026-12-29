import { canonicalId, finishId, pascalWords, reserveId, reserveIds } from "./identifier.js";
import type { OnTranslateWarning } from "./warnings.js";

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
  /** Keyed lowercased, as parseTables keys tables. */
  private readonly wordsByName = new Map<string, string>();
  private readonly used = new Set<string>();
  private readonly onRename: (from: string, to: string) => void;

  constructor(tables: readonly { name: string }[], onWarning?: OnTranslateWarning) {
    this.onRename = (id, renamedTo) =>
      onWarning?.({ code: "table-id-renamed", params: { id, renamedTo } });
    // All tables at once, so which table is renamed does not depend on order.
    const names = [...new Map(tables.map((t) => [t.name.toLowerCase(), t.name])).values()];
    const words = reserveIds(names.map(wordsOf), this.used, this.onRename);
    names.forEach((name, i) => this.wordsByName.set(name.toLowerCase(), words[i]));
  }

  /**
   * db.ts asks only for declared tables (an FK to a table outside the schema
   * is dropped before), so every name is in the map; one that is not would be
   * reserved on first use rather than fail.
   */
  private words(tableName: string): string {
    const key = tableName.toLowerCase();
    let words = this.wordsByName.get(key);
    if (words === undefined) {
      words = reserveId(wordsOf(tableName), this.used, this.onRename);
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

function wordsOf(tableName: string): string {
  return pascalWords(tableName) || "Unnamed";
}

export function deriveDbName(inputName: string | undefined): string {
  return canonicalId(inputName) ?? "Database";
}

/**
 * The id of the provisional `domain` that holds the entities. It is the
 * database's, except inside a `system` (`--system`): there the two are
 * siblings, which cannot share an id (KRS016, #4432).
 */
export function entityDomainId(dbName: string, system: string | undefined): string {
  return system === undefined ? dbName : `${dbName}Domain`;
}
