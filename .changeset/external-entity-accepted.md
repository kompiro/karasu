---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

`[external]` on an `entity` is no longer reported as having no effect (`tag-not-applicable`, KRS073). On an entity whose `table` is in a store that the model does not declare, the tag silences `unresolved-table-ref` (KRS049), so until now such an entity got a warning with the tag and without it. The diagrams do not change: the card already had the dashed border (#4554).
