---
"@karasu-tools/core": patch
"karasu": patch
"karasu-skills": patch
---

A deploy unit or team that two files declare in one `deploy` / `organization` is now reported at the declaration that was not kept, with its file and line, as `duplicate-node-in-system` is. `duplicate-node-in-deploy` and `duplicate-team-in-organization` from the import merge used to carry no location, so the CLI printed them without a file and the app preview without a line. The same error is now given once, however many files import both declarations, and it points at the one the opened file's model leaves out. This also holds for `duplicate-node-in-system` and `duplicate-node-id-parent`, which could repeat the error or point at the declaration that was kept (#4183).
