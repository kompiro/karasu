---
"@karasu-tools/core": patch
"karasu": patch
---

A team that shares its id with a team of another organization now opens its own contents in the org view, instead of the first organization's team. In a static SVG the shared `#krs-org-<id>` anchor keeps opening the first of them, and the other card no longer links to it. An org-view path now starts with the organization id (`["Acme", "Web"]`); a path without it still resolves to the first match, unless its first id is also an organization's id (#4149).
