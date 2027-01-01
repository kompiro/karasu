---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

The messages for an edge that is not at the scope of its ends (`edge-endpoint-not-at-scope`), or that names nothing (`unresolved-edge-endpoint`, `cross-system-ref-unresolved`), now say that no logical view draws the edge. Before, they said that no view draws it, but the deploy view can, when units of one `deploy` block realize both ends. Which edges are drawn or reported does not change (#4524)
