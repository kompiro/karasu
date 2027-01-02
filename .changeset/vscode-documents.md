---
"karasu-vscode": minor
---

The preview opens the project's documents: a `.md` file that a `link` names opens beside the diagram, and an edit of it shows before it is saved. Only files inside the workspace folder that holds the `.krs` file are read, or inside its own folder when no workspace folder holds it; a symlink that leads out is refused. The preview still writes `.krs` and `.krs.style` files only (#4481).
