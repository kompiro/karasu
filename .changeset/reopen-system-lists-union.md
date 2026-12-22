---
"@karasu-tools/core": patch
"karasu": patch
"karasu-skills": patch
---

A `system` reopened across files now keeps the tags, annotations, `facets` and `link` lines of every declaration (closer file's first) instead of only those of whichever declaration the others merged into, and a reopened `organization` keeps every declaration's `link` lines (#3809).
