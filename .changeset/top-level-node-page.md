---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

The page of a `service`, `domain` or `database` declared outside any `system` now draws what the same page inside a system draws: the frames of its boundaries and teams, the rings of its facets, and the owner team in the details of a card (#4357, #4377). A compare returns a removed card to its frame and its facets there too, and the drill-down SVG and Show All Layers draw the same. The cards of such a page carry `data-node-path="Web.A"`, as the paths elsewhere are written, instead of `__unassigned__.Web.A`.

A top-level node that has the id of a `system` (`service Web` beside `system Web`) no longer shares its path with that system. Each page shows its own facets, frames and styles, and a click on the card of the service opens the service. The page stays open when an edit, or a compare, brings in a system of its id. Its path alone keeps the prefix (`__unassigned__.Web`), and ids that both declare now draw `node-id-multiple-locations`, as they do elsewhere.
