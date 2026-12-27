---
"@karasu-tools/core": patch
"karasu": patch
---

`karasu remove`, `karasu apply` and `karasu insert` no longer corrupt the file when a node has no block, as `service Orders [external]` has none; `insert` opens a block for the new child. `karasu remove` no longer joins the line after the node to the line before it. All three leave the file as it is when one of its brackets has no partner or the node misses its `{`, instead of cutting the nodes beside it. `karasu apply` also refuses piped content with such a bracket, and exits with 1 when it could not replace a node (#4371)
