---
"@karasu-tools/core": patch
"karasu": patch
---

The deploy view draws an edge to a service of another system (`-> X.Stock`), as the system view does. Before, both containers were there and the line between them was missing, with no diagnostic. An edge in the block of a system that starts at no child of it (`edge-endpoint-not-at-scope`) no longer takes a node of the same id elsewhere, so the deploy view leaves it out as the system view does (#4512)
