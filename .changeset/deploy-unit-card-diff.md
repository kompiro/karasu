---
"@karasu-tools/core": patch
"karasu": patch
---

Comparing two deploy diagrams now marks each card of a unit on its own, so a unit that moved to another service is drawn as removed there and added in its new container, instead of removed in both (#4355). `diffDeployViewSlices` also returns the per-card states as `nodesByCard`, and a unit whose cards differ is `changed` in `nodes`.
