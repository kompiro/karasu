---
"@karasu-tools/core": minor
"karasu": minor
---

In the app, in `karasu serve` and in the VS Code preview, a `database` canvas with more than 60 lines now opens with its tables folded into groups: by boundary, or by the domain of the entities that map to the tables when there are three boundaries or fewer, and by the other of the two when that gives fewer than two groups (#4540). **Group by** has a new choice on a `database` canvas, **Domain**. Going to a folded table from the Outline, a shared link, a document or the editor's cursor opens its group, and in compare mode the groups with a change are open from the start. **Export SVG** on a `database` canvas writes every table, also when groups are folded on screen. The files that the CLI writes are unchanged.
