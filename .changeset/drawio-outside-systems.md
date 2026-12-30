---
"@karasu-tools/core": patch
"karasu": patch
---

The draw.io export holds the nodes that stand outside every `system`. They are drawn in the "Unassigned" frame, as in the SVG, and each service, domain and usecase among them that has children gets its page. A model without a `system` gave a file with no page before. Where two nodes share an id, a page is now named after its own node (#4484).
