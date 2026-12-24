---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": minor
"karasu-skills": patch
---

A link to a team names its organization, so two teams of one id each have their own (#4241).

- A team's link is `#krs-org-<organization>.<team>` in the app, in shared links and in the exported SVG. With a team `T` in `A` and in `B`, reloading on `B`'s `T` stays there, and its card in the exported SVG opens its own contents.
- **Links made before keep working.** `#krs-org-<team>` opens the team it always has, in the app and in the SVG.
- In an exported SVG the `id` of a team's level is the new form. A script or stylesheet that looks up `krs-org-<team>` now finds the group inside that level that holds its drawing.
- A team whose id is `tree` or `root` reopens on a reload. The app opened Tree View or the top level instead.
- A link shared on a team of a model that has only organizations opens that team. It opened the top level.
- Opening a file with a system from a file that has only organizations or only deployments shows its system view. It could open on the tab of the file before.
- `drill-anchor-shared` (KRS119) is reported in the org view only when both the organization and the team id agree once symbols are replaced.
- `@karasu-tools/core` exports `orgAnchorId`, `anchorPathIndex` and `buildOrgAnchorIndex`, and `ShareTarget` has an optional `organization`.
