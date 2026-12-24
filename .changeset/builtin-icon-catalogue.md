---
"@karasu-tools/core": minor
"karasu": minor
---

The names of the 30 built-in icons that `shape: url("<name>")` accepts are listed in the in-app reference (Styles tab), each with its drawing, and in the style specification, so choosing one no longer means opening `icons.json` in the source tree. `getReference()` returns them as `builtinIcons`, and `renderPictogram()` takes the color of the surface behind the icon as an optional fourth argument (#2858). The `client` icon in the outline and the node details no longer loses the bottom edge of its frame.
