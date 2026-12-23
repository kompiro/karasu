---
"@karasu-tools/core": patch
"karasu": patch
---

Reopening an imported `deploy` or `organization` block no longer changes what other files that import the same file see. Before, a file that imported `shared.krs` whole and then reopened its `deploy` or `organization` wrote into `shared.krs`'s resolved model, so the entry could get units, teams, a label or a description that only that other file added (#3847).
