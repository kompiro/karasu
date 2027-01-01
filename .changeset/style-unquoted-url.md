---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

A path in `shape: url(./icon.svg)` without double quotes, or in single quotes, is read as written. The `.` and `/` in it were dropped, and `karasu fmt` and Tidy Style wrote the shortened name back; `url(https://…)` also swallowed the rest of the sheet as a comment (#4501).
