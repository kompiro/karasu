---
"karasu-skills": patch
---

The `reverse-architecture` skill now asks for short labels on domain edges and entity relations, and keeps the evidence (functions, files, usecases) in the edge's `description`, so the service drill-down stays readable (#3018). Its validation table also covers the ambiguous and not-found warnings for `owns`, `contains` and `realizes` (`unresolved-realizes` included), and `cross-system-ref-unresolved`, and the skill now says when an id shared by a domain and an infra node does warn (#3692).
