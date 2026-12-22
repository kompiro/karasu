---
"@karasu-tools/core": patch
"karasu": patch
---

A usecase level (and an infra block inside a system) now reopens in the app after a reload or from a copied `#krs-system-<id>` URL, instead of the system root. The org compile result carries `systemAnchorPaths`, the level the static bundle opens such an anchor at, and the app restores the hash through it (#4189).
