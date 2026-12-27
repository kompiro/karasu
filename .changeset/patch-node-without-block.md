---
"@karasu-tools/core": patch
"karasu": patch
---

`karasu remove`, `karasu apply` and `karasu insert` no longer corrupt the file when a node has no block, as `service Orders [external]` has none; `insert` opens a block for the new child. `karasu remove` no longer joins the line after the node to the line before it. All three now write nothing when a bracket of the file, or of what is piped to `apply`, has no partner, and leave a node that misses its `{` as it is, instead of cutting the nodes beside it. `karasu apply` exits with 1 when it could not replace a node, and still applies the others (#4371)
