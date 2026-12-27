---
"@karasu-tools/core": patch
"karasu": patch
---

`unresolved-handles` no longer depends on the order the edges are written in. When services that call each other re-exported the same domain, one of them could be reported although it reaches the owner through the other (#4335).
