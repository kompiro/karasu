---
"karasu-vscode": minor
---

Raise the minimum VS Code version to 1.150. `engines.vscode` keeps tracking
`@types/vscode`, so the extension is typechecked against exactly the API level it
advertises. VS Code auto-updates, so hosts at or above 1.150 are the norm; installs
on 1.140 through 1.149 stay on the previously published version.
