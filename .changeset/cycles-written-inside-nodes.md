---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

A dependency cycle between the children of one node, such as the services of a system, is found whether its edges are written beside those children or inside them. When each edge was inside its own node (`service A { -> B }` and `service B { -> A }`), there was no warning and no red edge. The domains of one service, whose edges are always written that way, now get a `cyclic-dependency` warning too; their edges are not drawn in red. Neither are the edges of a cycle between the tables of a database or the buckets of a storage, which were (#4404).
