---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": minor
---

In `karasu serve` and the VS Code preview, an entity in the entity view now opens a detail panel (#4532), with its description, its links and the table it maps to. The panel lists what that `table` links to, so a table definition written once on the `table` is read from the entity too. The cards of the view have the ⓘ, 🔗 and 📖 buttons of the other diagrams. An `entity`, and a relation written in one, now accepts a `link` to a Markdown file of the project, which used to get KRS111. In `compile` and `compileProject`, the node metadata of an entity has the table as `mappedTable`, and `extractEntityView` returns the tables of its cards as `mappedTables`.
