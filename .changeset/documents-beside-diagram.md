---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": minor
---

A `link` can name a Markdown file of the project (`link "./notes/Gallery.md" "Architecture notes"`), relative to the `.krs` file that contains it. The web app opens it beside the diagram from a 📖 button on the card, the detail panel, the drill-path row or the file tree, and a ZIP import keeps the project's `.md` files. In a document, an id written as code highlights its card, and opening a document loads nothing from the web. `karasu check` warns with `link-file-not-found` (KRS121) when the file is not there or is outside the project; these paths no longer get `link-url-scheme-not-allowed`. `karasu serve` and the VS Code preview show the document's name and path in the detail panel (#4479).
