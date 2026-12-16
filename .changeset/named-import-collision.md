---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

An import that names a node whose id another declaration already has is now reported when the two cannot be one node, as an import of the whole file always was (#4044). A `service` without content is filled by a `service` that has some, and is no error. A `system` with two that cannot be one used to draw without a word, with one of the two missing or with both side by side. It is now an error, and the diagram does not draw until one of them is renamed or no longer imported:

- `import { S.Api }`, or `import { Api }` of an `Api` inside `system S`, where `system S` has another `Api`: `duplicate-node-in-system`, unless both are `service`s and at least one of them has no content. Two declarations of any other kind except `database` / `queue` / `storage` (see the end), such as `client Web {}` in two files, collide even when both are empty. The second one used to be left out. Below a `system`'s own children, such as `import { S.Api.Order }`, it is `duplicate-node-id-parent`.
- Two kinds at one id, such as `client Api` and `service Api` in one `system`: the same errors. The two used to be drawn side by side, and `import { S.Api.Order }` used to put `Order` into the `client`. These collide whether they have content or not.
- `import { Api }` of a top-level `service` where the only `system` for it has an `Api` with content of its own: `duplicate-node-in-system`. The definition used to replace that content. To let an import fill the service, declare it without content (`service Api {}`).

In a migration, where `system New` declares `service Api {}` and `system Legacy` has an `Api` with content, `import { Api }` now fills the one in `New` and leaves `Legacy` as it is; it used to replace both. Write an annotation such as `@deprecated` on the `Api` of `Legacy` that has the content: a second `service Api @deprecated {}` in `Legacy`, without content, asks for the definition too, and the two collide. `import { S.DB }` of a `database` / `queue` / `storage` that another file declares too now merges the two, with an `infra-redeclared-across-files` info, where the second one used to be left out.

The `duplicate-node-in-system` error now has the file and line of the declaration that is left out, as `duplicate-node-id-parent` has. It had no location, whichever import form brought the second declaration.
