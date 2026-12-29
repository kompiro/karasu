---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

Every edge on a dependency cycle between services is red, whatever the order of the lines. When two cycles shared a node, some of their edges stayed grey and were in no warning. Cycles that share nodes now give one `cyclic-dependency` warning, which shows one of them and names the other nodes (#4389).
