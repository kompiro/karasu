---
"@karasu-tools/core": patch
"karasu": patch
---

The draw.io export holds the nodes that stand outside every `system`. They are drawn in the "Unassigned" frame, as in the SVG, and each service, domain and usecase among them that has children gets its page. A model without a `system` gave a file with no page before. Where nodes in different places share an id, each page is now named after its own node, and each frame shows its own node's tags and annotations (#4484).
