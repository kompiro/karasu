---
"@karasu-tools/core": patch
"karasu": patch
---

The draw.io export places a nested container inside its parent: it is stored relative to the parent's origin, where it used to open shifted right and down together with its cards (#3884). Two elements whose ids are non-ASCII and of the same length, such as `編集` and `公開`, now get their own cells, so an edge attaches to the card it names.
