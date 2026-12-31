---
"@karasu-tools/core": minor
"karasu": minor
---

`karasu serve` opens the project's documents: a `.md` file that a `link` in a served `.krs` names opens beside the diagram, and adding, changing or deleting it shows without a reload. A `.md` file that no model links to is not served, neither its text nor its name. The warning for `--host` says that the linked documents can be read too. `@karasu-tools/core` exports `documentLinksOf`, which lists the documents that a parsed file links to (#4480). The web app and `karasu serve` name the file of a missing import by its path in the project.
