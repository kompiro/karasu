---
"@karasu-tools/core": patch
"karasu": patch
---

Comparing two deploy diagrams now recognises a service's container by the service itself, so adding or removing a same-named service of another system beside it no longer draws the unchanged container, its units and its dependencies twice, as added and as removed (#4370).
