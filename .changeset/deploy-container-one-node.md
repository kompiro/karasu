---
"@karasu-tools/core": patch
"karasu": patch
---

The label of a deploy container and the tags and annotations the draw.io export gives it now describe one node. A container whose `realizes` names no node shows the reference as written, instead of the label and badges of nodes that only share its last segment. (#4499)
