---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

The argument of `shape: url(./icon.svg)` without quotes, or in single quotes, is read as written, as CSS does. Its `.` and `/` were dropped, and Tidy Style wrote the shortened name back; `url(https://…)` also swallowed the rest of the sheet as a comment. Tidy Style writes the argument in double quotes (#4501).
