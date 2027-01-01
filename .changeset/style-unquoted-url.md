---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

The argument of `shape: url(./icon.svg)` without quotes, or in single quotes, is read as written, as CSS does. Its `.` and `/` were dropped, and Tidy Style wrote the shortened name back: `url(./database)` drew the `database` icon, and now names no icon and draws a box. `url(https://…)` swallowed the rest of the sheet as a comment. A path that cannot be read whole is an error. Tidy Style writes the argument in double quotes (#4501).
