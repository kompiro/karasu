---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": minor
"karasu-skills": patch
---

When two files give a `system`, `deploy` or `organization` block different `label` / `description` values, the warning (`KRS013`) now also says where the value in use is declared. The CLI prints it on an indented line under the warning, and the list under the diagram shows it under the message. `karasu check --format json` has a new `related` array on every diagnostic, `[]` when there is nothing to point at; `schemaVersion` stays `1` (#3762).
