---
"karasu": patch
"karasu-vscode": patch
---

The diagnostics under the diagram name the file or folder of a failed import by its path in the project (`File not found: sub/gone.krs`), or, in the VS Code preview, by its path from the folder of the open file. They used to print the full path in the app's own store (#4480).
