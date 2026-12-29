---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

A dependency cycle inside a system is found wherever its edges are written. When each edge was inside its own node (`service A { -> B }` and `service B { -> A }`), there was no warning and no red edge. The domains of one service, whose edges are always written that way, now get a `cyclic-dependency` warning too; their edges are not drawn in red. Neither are the edges of a cycle between the tables of a database or the buckets of a storage, which were (#4404).
