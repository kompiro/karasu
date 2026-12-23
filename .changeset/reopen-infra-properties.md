---
"@karasu-tools/core": patch
"karasu": patch
"karasu-skills": patch
---

A `database`, `queue` or `storage` declared in several files now takes its `label` and `description` from the file closest to the entry, with values that file leaves unset filled in from deeper ones, and keeps the tags, annotations and `link` lines of every declaration. Before, only the declaration the others merged into counted, so an empty block in the entry hid everything the imported file said (#4234).
