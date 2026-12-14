---
"karasu-skills": patch
---

The `reverse-architecture` skill no longer asks for a hand-written check of dotted edge and relation targets, because `karasu check` now reports every one that no view draws (#3655). Its validation table covers the wider `cross-system-ref-unresolved` and the new `two-way-edge` error. It also covers `ambiguous-edge-base`, which `karasu check` now reports too.
