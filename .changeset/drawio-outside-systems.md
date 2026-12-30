---
"@karasu-tools/core": patch
"karasu": patch
---

The draw.io export holds the nodes that stand outside every `system`. They are drawn in the "Unassigned" frame, as in the SVG; a model without a `system` gave a file with no page before. The file now has a page for each node that the SVG has a level for, so a database, queue or storage with children gets one, and a domain that holds only entities no longer gets an empty one. Where nodes in different places share an id, each page is now named after its own node, and each card and frame shows the tags and annotations of its own node (#4484).
