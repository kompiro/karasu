---
"@karasu-tools/core": patch
"karasu": patch
---

`shared-infra-fan-in` is reported when the services reach the store through an `entity` in a top-level `domain`, or in another system. The diagram already drew these services' edges to the store, but the diagnostic looked for the entity only beside the services (#4334).
