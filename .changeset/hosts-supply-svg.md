---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": minor
---

`karasu serve` and the VS Code preview hand the SVG files that a style sheet names in `shape: url("./icon.svg")` to the preview. `karasu serve` serves an `.svg` file only when a sheet in the served directory names it, and the warning for `--host` says so. The VS Code preview reads one only inside the workspace folders, or the folder of a `.krs` file opened from outside them. `@karasu-tools/core` exports `shapeFilesOf`, which lists the SVG files that a sheet names (#4501).
