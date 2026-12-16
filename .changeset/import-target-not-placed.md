---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

`import { Api } from "lib.krs"`, where `lib.krs` has `Api` inside `system S` and the importing file has no `system S`, brings nothing in. It used to do so without a word; it is now the warning `import-target-not-placed` (KRS118), which gives the entry to write instead, `{ S.Api }` (#4047). The diagram stays as it was. There is no warning when other `import` lines of the file bring all that `{ S.Api }` would.
