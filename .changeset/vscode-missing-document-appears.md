---
"karasu-vscode": patch
---

When a `.krs` file was opened from outside the workspace folders, a file in its folder, or below, that it imports or links to and that is created only later shows in the preview without a refresh (#4501).
