---
"karasu": minor
"karasu-vscode": minor
---

Diagnostics show their ID (`KRS012`) in the editor and the app, the same one the CLI prints (#3712).

- VS Code's Problems panel shows `karasu(KRS012)`, and the ID links to the diagnostics catalog on the documentation site.
- In the app, the one `karasu serve` opens and the preview in VS Code included, each row of the diagnostic banner and the warnings panel shows the ID right after the severity icon, linking to the same page.
- The link follows the locale; the ID does not.
