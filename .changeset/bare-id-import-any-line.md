---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": minor
"karasu-skills": patch
---

Where `import { Api }` puts its node no longer depends on the order of the `import` lines (#4047, ADR-4047). An id without a path is now placed after all the other imports of the file.

Look at your diagram again if a file writes `import { Api }` above a line that brings the `system` that `Api` goes into, or that adds `service Api {}`, an edge from or to `Api`, or a part of it (`import { S.Api.Order }`) to a `system`, also to one the file declares itself:

- `import { Api } from "lib.krs"`, where `Api` is inside `system S`, above a line that brings `system S`: `Api` used to be missing from the diagram, and is now drawn in `S`.
- `import { Api } from "api.krs"`, where `Api` is a top-level `service`, above a line that brings `service Api {}`, an edge from or to `Api`, or, where no other `system` asks for `Api`, a part of it in a `system S`: the definition used to stand outside `S`, and is now in it. A `node-id-multiple-locations` warning about the two goes away.
- Either import above a line that brings another `Api` with content of its own in `system S` (for a top-level `Api`, only where no other `system` asks for it): this is now the `duplicate-node-in-system` error, and the diagram does not draw. It already was with the two lines the other way round. Remove one of the imports, rename one `Api`, or write the one in `S` as `service Api {}` to have it filled.

Where a node named by its id collides with one that another import form brings, the error now points at the one named by its id, and the other one stays, whatever the order. Of two that are both named by their ids, the one from inside a `system` stays. The order of the nodes, and with it their place in the diagram, can change where a file mixes `import { Api }` with other imports, or names both a node inside a `system` and a top-level `service`. A `database`, `queue` or `storage` in a `system` is put together instead of colliding: where two files at the same distance from the entry both give it a `label` or `description`, the one you import by its id now gives way to the one another import form brings, even where its line is first. `import { S }` of a whole `system` and `import { unit }` of a deploy unit are placed at their line, as before.
