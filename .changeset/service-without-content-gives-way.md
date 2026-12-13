---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

A `service` without content, such as `service Api {}` in a `system`, is now also filled by its definition in the same `system` of another file (#4045), and not only by `import { Api }` of a top-level `service`. `import "lib.krs"`, `import { S }`, `import { S.Api }` and `import { Api }` all fill it, where they used to report `duplicate-node-in-system` or leave `Api` empty without a diagnostic. A part added by a path import (`import { S.Api.Stock }`) stays when the definition arrives, where it used to disappear without a diagnostic. A top-level `service Api {}` is filled by a top-level definition instead of being drawn beside it.

The tags and annotations written on the service without content still win over the definition's, in whichever order the two arrive, and its facets are now added to the definition's instead of being dropped. An annotation keeps the parameters it was written with. The `label` and the other properties are the definition's, so a `label` written only on the service without content is not shown.

Some things can look different in an existing model. Two files that both declare `service Api {}` in one `system` no longer report `duplicate-node-in-system`: they are one `Api`, with the tags and annotations of the first that has some, and the `label` and the other properties of the first. The same holds when one definition completes both. A definition that arrives after a part and brings a different child with the same id reports `duplicate-node-id-parent` for that child. A definition named by its id goes to the systems that declare the service without content or have an edge of their own from or to it, and leaves alone the parts a path import put into another `system`; a whole `service` that was put there is still replaced without a diagnostic (#4044). When two files define the service differently and the second one is named (`import { S.Api }`), the second one is still left out without a diagnostic (#4044); where `service Api {}` is declared too and the first definition came with a whole-file import, this used to be reported as `duplicate-node-in-system`. In the same way, naming a top-level `service Api` after another file's `system` already filled yours replaces that content without a diagnostic, which used to be reported (#4044).

A `service` that two systems point at by their edges no longer gets a `node-id-multiple-locations` warning when it arrives as a definition and as a declaration without content, in either import order, or when a path import adds a part to it in one of the two systems: it is still one declaration.
