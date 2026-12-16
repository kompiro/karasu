import type { Diagnostic, ImportEntry, KrsFile, KrsNode } from "../types/ast.js";
import { needsQuotes } from "../formatter/quote-id.js";
import { nodePathKey } from "../parser/node-path.js";
import type { NodeArrival } from "./node-arrival.js";

/**
 * The bare-id entries of one file's imports that had no place for their node
 * when their line was read (#4047).
 */
export class UnplacedImports {
  private entries: { importedFile: KrsFile; entry: ImportEntry; path: string }[] = [];

  add(importedFile: KrsFile, entry: ImportEntry, path: string): void {
    this.entries.push({ importedFile, entry, path });
  }

  /**
   * One warning for each entry whose node is not in `mergedFile`. Asked once
   * every line is read: a later one can bring the node with its system, and then
   * nothing is missing.
   */
  diagnostics(mergedFile: KrsFile, arrival: NodeArrival): Diagnostic[] {
    // An id can be named very many times, and what it names can be large. One node
    // can be in several systems, so the answer is kept for each.
    const known = new Map<string, Map<KrsNode, boolean>>();
    const arrived = (system: KrsNode, node: KrsNode): boolean => {
      const inSystem = known.get(system.id) ?? new Map<KrsNode, boolean>();
      known.set(system.id, inSystem);
      const there = inSystem.get(node) ?? arrival.holds(mergedFile, system, node);
      inSystem.set(node, there);
      return there;
    };
    const diagnostics: Diagnostic[] = [];
    for (const { importedFile, entry, path } of this.entries) {
      const id = entry.path[0];
      const systems = importedFile.systems.filter((s) => s.children.some((c) => c.id === id));
      if (systems.some((s) => s.children.some((c) => c.id === id && arrived(s, c)))) continue;
      // An entry is made of bare ids, so a system whose id needs quotes has no path.
      const { id: systemId } = systems.find((s) => !needsQuotes(s.id)) ?? systems[0];
      const target = needsQuotes(systemId) ? undefined : nodePathKey([systemId, id]);
      diagnostics.push({
        severity: "warning",
        code: "import-target-not-placed",
        params: { id, path, systemId, ...(target !== undefined ? { target } : {}) },
        loc: entry.loc,
      });
    }
    return diagnostics;
  }
}
