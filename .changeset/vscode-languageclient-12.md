---
"karasu-vscode": patch
---

Move the bundled language client to `vscode-languageclient` 12, which uses `minimatch` 11 and so drops the `minimatch` 10 code that GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4 affect. The client's API and the language server protocol are unchanged.
