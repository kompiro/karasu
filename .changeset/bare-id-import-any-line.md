---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": minor
"karasu-skills": patch
---

Where `import { Api }` puts its node no longer depends on the order of the `import` lines (#4047, ADR-4047). An id without a path is now placed after all the other imports of the file.

Look at your diagram again if a file that has no `system` of its own writes `import { Api }` above the line that brings the `system`:

- `import { Api } from "lib.krs"`, where `Api` is inside `system S`, above a line that brings `system S`: `Api` used to be missing from the diagram, and is now drawn in `S`.
- `import { Api } from "api.krs"`, where `Api` is a top-level `service`, above a line that brings a `system S` with `service Api {}` or an edge from or to `Api`: the definition used to stand outside `S`, and is now in it. With `service Api {}` there was a `node-id-multiple-locations` warning, which goes away.
- The same lines, where the `system S` that arrives already has an `Api` with other content: this is now the `duplicate-node-in-system` error, and the diagram does not draw. It already was with the two lines the other way round. Remove one of the imports, rename one `Api`, or write the one in `S` as `service Api {}` to have it filled.

Where a node named by its id collides with one that another import form brings, the error now points at the one named by its id, and the other one stays, whatever the order. The order of the nodes in a `system`, and with it their place in the diagram, can change where a file mixes `import { Api }` with other imports. A model that has its `system` in the file that writes `import { Api }`, as the examples do, draws as before unless it also has other imports. `import { S }` of a whole `system` and `import { unit }` of a deploy unit are placed at their line, as before.
