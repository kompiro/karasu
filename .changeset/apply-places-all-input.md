---
"@karasu-tools/core": minor
"karasu": minor
"karasu-skills": patch
---

`karasu apply` puts all of its input into the file, or says what it could not place and exits with 1; only a comment can be left out without a warning, when it is not part of what is added or replaces something. A `system` the file has is now merged with the input's instead of replaced, so what only the file has stays; `client`, `organization`, `boundary`, `facet`, `legend` and import lines are no longer dropped; a top-level `database`, `queue` or `storage` is replaced instead of added a second time; and a node the input gives no content keeps the content it has. Nothing is written when the input has a parse error or when the result would have an error the file did not (#4406).
