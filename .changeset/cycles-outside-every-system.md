---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

A dependency cycle between nodes that stand outside every `system` is found: it gets the `cyclic-dependency` warning and red lines, as it does once the same nodes are wrapped in a `system`. A model without a `system`, and a file opened on its own that other files import, can get the warning for the first time. The deploy view now also gives the edges outside every `system` their style, so an async one is dashed there and no longer solid. Where a sync and an async edge join the same two nodes, the one line that view draws has the style of the edge it stands for (#4446).
