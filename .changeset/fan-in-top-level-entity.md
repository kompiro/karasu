---
"@karasu-tools/core": patch
"karasu": patch
---

`shared-infra-fan-in` is reported when the services reach the store through an `entity` in a top-level `domain`. It was reported only when they named the table themselves, or when the entity was inside a service (#4334).
