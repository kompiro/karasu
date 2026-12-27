// Checks about the sheets themselves, compared with each other.

import type { StyleSheet } from "../types/style.js";
import type { Warning } from "../types/warnings.js";
import { selectorUsesToolVocabularyOnly } from "../builtins/tool-vocabulary.js";
import { formatSelector } from "../style/serialize.js";

/** Style sheets that disagree. */
export function styleWarnings(sheets: StyleSheet[], systemSheetCount: number): Warning[] {
  return [...detectStyleConflicts(sheets, systemSheetCount)];
}

function detectStyleConflicts(sheets: StyleSheet[], systemSheetCount = 1): Warning[] {
  // Skip system sheets (built-in + any injected theme sheets) — they are designed to be overridden.
  // Only detect conflicts among user sheets (index systemSheetCount+).
  const userSheets = sheets.slice(systemSheetCount);
  if (userSheets.length <= 1) return [];
  const warnings: Warning[] = [];

  // Group rules by serialized selector, tracking which user sheet they came from
  const selectorToSheets = new Map<string, Set<number>>();

  for (let i = 0; i < userSheets.length; i++) {
    for (const rule of userSheets[i].rules) {
      // A rule outside the tool vocabulary matches nothing (#2677), so two sheets
      // that both declare it do not conflict over anything. It is already
      // reported by `style-*-selector-not-builtin`.
      if (!selectorUsesToolVocabularyOnly(rule.selector)) continue;
      // The Tidy formatter's spelling, not a second one written here: the two
      // had drifted, and this side put the id before the kind (`team#Platform`
      // read as `#Platformteam`) and dropped `edge#<id>` / `boundary#<id>`
      // entirely, fusing rules that named *different* boundaries into one
      // `boundary` key and reporting a conflict that did not exist (TPL-2234).
      const key = formatSelector(rule.selector);
      if (!selectorToSheets.has(key)) {
        selectorToSheets.set(key, new Set());
      }
      selectorToSheets.get(key)!.add(i);
    }
  }

  for (const [selector, sheetIndices] of selectorToSheets) {
    if (sheetIndices.size > 1) {
      warnings.push({
        kind: "style-conflict",
        params: { selector, sheetIndices: Array.from(sheetIndices) },
      });
    }
  }

  return warnings;
}
