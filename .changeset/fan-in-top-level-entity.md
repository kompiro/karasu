---
"@karasu-tools/core": patch
"karasu": patch
---

`shared-infra-fan-in` is reported when the services reach the store through an `entity` in a top-level `domain`, or in another system. The diagram already drew these services' edges to the store, but the diagnostic looked for the entity only beside the services. For the same reason it is no longer reported when two entities of the model share the id: the reference is ambiguous, and `unassigned-resource` says so (#4334).
