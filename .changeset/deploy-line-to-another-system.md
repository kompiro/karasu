---
"@karasu-tools/core": patch
"karasu": patch
---

The deploy view draws an edge to a service of another system (`-> X.Stock`), as the system view does. Before, both containers were there and the line between them was missing, with no diagnostic. An edge in the block of a system that starts at a node of another one (`edge-endpoint-not-at-scope`) is left out of the deploy view, as of the system view (#4512)
