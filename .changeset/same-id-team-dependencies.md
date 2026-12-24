---
"@karasu-tools/core": minor
"karasu": minor
---

The team-dependency report (`karasu team-dependencies` and the *Dependencies* mode of the Org view) no longer reads two teams that share an id in different organizations as one team, so the dependency between them is reported. The Markdown table and the graph write such teams with their organization (`A.T`) when their names are the same too. The CSV output has two new columns at the end, `from_team_path` and `to_team_path`; the other columns are unchanged. In `@karasu-tools/core`, the types of the report have new required path fields: `path` on a team, `fromTeamPath` / `toTeamPath` on a dependency, and `teamPaths` / `insideTeamPaths` on an overlap (#4250).
