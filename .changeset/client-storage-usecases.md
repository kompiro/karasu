---
"@karasu-tools/core": patch
"karasu": patch
---

The details of a client list every usecase that references each of its storages. A usecase was left out when another one with the same label was already in the list. Usecases with the same label now also name their domain, as `Save (Orders)` (#4550).
