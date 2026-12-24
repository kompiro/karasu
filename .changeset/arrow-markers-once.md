---
"@karasu-tools/core": patch
"karasu": patch
---

Drawing every page of a large model is faster: the arrowheads of a page are built once per color and width, not once per edge of the model (#4272). The SVG is unchanged.
