---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

A `service` without content, such as `service Api {}` in a `system`, is now also filled by its definition in the same `system` of another file (#4045), and not only by `import { Api }` of a top-level `service`. `import "lib.krs"`, `import { S }`, `import { S.Api }` and `import { Api }` all fill it, where they used to report `duplicate-node-in-system` or leave `Api` empty without a diagnostic. A part added by a path import (`import { S.Api.Stock }`) stays when the definition arrives, where it used to disappear without a diagnostic. A top-level `service Api {}` is filled by a top-level definition instead of being drawn beside it.

The tags and annotations written on the service without content still win over the definition's, in whichever order the two arrive, and its facets are now added to the definition's instead of being dropped. An annotation keeps the parameters it was written with. The `label` and the other properties are the definition's, so a `label` written only on the service without content is not shown.

Some things can look different in an existing model. Two files that both declare `service Api {}` in one `system` no longer report `duplicate-node-in-system`: they are one `Api`, with the tags and annotations of the first that has some, and the `label` and the other properties of the first. The same holds when one definition completes both. A definition that arrives after a part and brings a different child with the same id reports `duplicate-node-id-parent` for that child. A definition named by its id (`import { Api }`) goes to the systems that ask for it: those that declare the service without content, and those that have an edge of their own from or to it and neither an `Api` with content of their own nor one of another kind. Only where none asks does it go to the systems where a path import put the service or parts of it, unless that brought content written inside a `system`.

A `service` that two systems only point at by their edges is one declaration, also when its definition, a declaration without content and parts from path imports arrive separately. It no longer gets a `node-id-multiple-locations` warning then, in whichever order they arrive. A system that declares the service itself still counts as a second declaration, and so do two systems that hold different parts of it while no definition has arrived. Where one definition completes a `service` that one system marks `@deprecated` and another `@migration_target`, a link to one of its domains by id alone now opens the one under `@migration_target`, as it does when one file declares both.
