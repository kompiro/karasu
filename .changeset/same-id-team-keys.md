---
"@karasu-tools/core": patch
"karasu": patch
---

Two teams that share an id in different organizations no longer share a style, a badge or an owner. Only the annotated one carries its `@deprecated` or `@migration_target` badge, *Group by: team* draws one frame per team instead of one for both, and a service's team chip, detail panel and link name the team that owns it. A node that both teams own is now reported as co-owned (`duplicate-owner-assignment`). A style selector by id (`#T`) and the `#krs-org-T` anchor are unchanged. In the SVG, a team frame's `data-container-id` and `data-collapse-group` now carry the organization along with the team id (#4237).
