---
"@karasu-tools/core": patch
"karasu": patch
---

`karasu remove`, `karasu apply` and `karasu insert` no longer corrupt the file when a node has no block, as `service Orders [external]` has none; `insert` opens a block for the new child. `karasu remove` no longer joins the line after the node to the line before it, and a node that misses a `{` or a `}` is refused instead of being cut together with its neighbours (#4371)
