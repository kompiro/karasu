---
"@karasu-tools/core": patch
"karasu": patch
---

The draw.io export places a nested container inside its parent: it is stored relative to the parent's origin, where it used to open shifted right and down together with its cards (#3884). Every page and every cell also has an id of its own now. Two Japanese ids of the same length, such as `編集` and `公開`, or a service named after its system, used to share one, so an edge could attach to the wrong card. Edges that end on a container, which is every edge of the deploy page and the callers of a drill-down, are exported too; they used to be left out.
