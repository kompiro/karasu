---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

The page of a `service`, `domain` or `database` declared outside any `system` now draws what the same page inside a system draws: the frames of its boundaries and teams, the rings of its facets, and the owner team in the details of a card (#4357, #4377). A compare returns a removed card to its frame and its facets there too, and the drill-down SVG and Show All Layers draw the same. The cards of such a page carry `data-node-path="Web.A"`, as the paths elsewhere are written, instead of `__unassigned__.Web.A`.
