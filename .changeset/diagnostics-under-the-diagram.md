---
"karasu": minor
"karasu-vscode": minor
"karasu-skills": patch
---

Diagnostics no longer cover the diagram in the app (#3179).

- Parse errors, warnings, and informational messages share one list under the diagram, with a count per severity in its header. This applies to the app `karasu serve` opens and to the preview in VS Code too.
- The list starts closed when a model has only informational messages, and open when it has an error or a warning. After that it opens and closes only when you press the header, and an open list keeps its height, so the diagram keeps its size while you type.
- A model with nothing to report shows no list, and the diagram takes the whole height. The header appears with the first finding.
- The diagnostics reference bundled with the skills describes the new list.
