---
"@karasu-tools/core": patch
"karasu": patch
"karasu-skills": patch
---

A named import that brings a block already there for one of its children (`import { S.XSvc }`, or a deploy unit) now decides the block's `label` / `description` by S3 like every other import, closest to the entry first, with `system-property-conflict` on a conflict, and a path import into a `system` unions its tags, annotations, `facets` and `link` lines too. A `label` / `description` written on a `service` without content now shows where its definition writes none; the definition's own wins otherwise, also where a path import only went through it (#3720).
