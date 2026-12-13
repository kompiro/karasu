---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

Importing a part of a block and the block itself now gives one complete block, in either order and whichever import form brings each (#3846). `import { Shop.Api.Order } from "lib.krs"` followed by `import "lib.krs"` used to report `duplicate-node-in-system` and drop the rest of `Api`; followed by `import { Shop.Api }` it dropped the rest without a diagnostic. A part and the whole of one `database` / `queue` / `storage` no longer report `infra-redeclared-across-files`. Naming a top-level `service` twice, or after another file already brought it, draws it once (#4030).

Four things can look different in an existing model. When two files bring parts of one `service` or `domain` and a child of each has the same id, that child is now a `duplicate-node-id-parent` error and the rest is merged; where a path import was followed by a named import, the child used to disappear without a word. A path import into a top-level `service` / `domain` no longer adds to a same-id block another file declares: the two stand side by side, with a `node-id-multiple-locations` warning for a `service`. Put the block in a `system` to keep collecting its parts into one. A `service` named by a path import and then imported from a file that declares it shows the `label`, tags and annotations of that file, where it used to keep those of the file the path named. A file that imports a part of a `service` from one file and then the `service` itself from another now brings the second one as a declaration: where the first file's `service` is imported as well, that is a `duplicate-node-in-system` error in either order, where one order used to pass. This also holds when the second file has `service Api {}` without content, until #4045 lets such a `service` give way. A `service` without content no longer empties one that a system already completed from another file.
