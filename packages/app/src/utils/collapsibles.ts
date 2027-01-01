import type { CategoryId } from "@karasu-tools/core";

/** Reverse `svg-builder`'s `escapeXml` — the only 4 entities it emits, `&amp;` last. */
function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

/**
 * Both collapse axes' ids in one pass over the rendered SVG:
 *  - team/group boundary frames (`data-collapse-group`, #1858) — decoded from
 *    the renderer's XML escaping (`svg-builder.ts` `escapeXml`) so a special-char
 *    id (e.g. `R&D`) matches the real id the core / DOM-based per-group toggle
 *    use, not its escaped `R&amp;D` form;
 *  - external/infra category bands (`data-collapse-category`, #1821) — only the
 *    two known category ids, which never carry XML-special characters.
 *
 * Both are complete in either direction (a collapsed frame/band keeps its
 * attribute so its `⊕` expand control still works) and axis-agnostic — read
 * from what is actually drawn, so the bulk toggle needs no change when another
 * Group-by axis lands (the `boundary` axis did, and this needed none). See
 * ADR-2120 (`docs/adr/2120-group-by-bulk-collapse.md`).
 *
 * `serviceIds` are every in-place-expandable service (`data-expand-node`,
 * #1921/#1923) — the renderer emits it only in the ungrouped top view, in every
 * system frame (both on a collapsed `⊕` box and an expanded `⊖` frame), so this is
 * the full set the bulk "Expand all" acts on and is naturally empty under Group by
 * and on drill-down pages. See ADR-1955 (#1955) and ADR-4096.
 */
export function extractCollapsibles(svg: string): {
  groupIds: string[];
  categoryIds: CategoryId[];
  serviceIds: string[];
} {
  const groupIds = new Set<string>();
  const categoryIds = new Set<CategoryId>();
  const serviceIds = new Set<string>();
  for (const m of svg.matchAll(/data-collapse-(group|category)="([^"]+)"/g)) {
    if (m[1] === "group") groupIds.add(decodeXmlEntities(m[2]));
    else if (m[2] === "external" || m[2] === "infra") categoryIds.add(m[2]);
  }
  for (const m of svg.matchAll(/data-expand-node="([^"]+)"/g)) {
    serviceIds.add(decodeXmlEntities(m[1]));
  }
  return { groupIds: [...groupIds], categoryIds: [...categoryIds], serviceIds: [...serviceIds] };
}
