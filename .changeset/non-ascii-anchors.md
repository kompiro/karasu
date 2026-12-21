---
"@karasu-tools/core": minor
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

A link to a node with a Japanese or other non-ASCII id opens that node (#4138).

- In the SVG with all views, two nodes whose ids have the same number of characters (`編集`, `公開`) shared one link, so one card opened the other's contents. The link now keeps the letters and digits of every script: `#krs-system-編集`.
- In the app, reloading the page, going Back or Forward, or opening a shared link while inside such a node returned to the top level. It now opens the node.
- Links to ASCII ids are written as before and open the same node, except in the shared case below. An old link in which a non-ASCII id had become underscores (`#krs-system-__`) opens the top level, unless exactly one id of the model has that anchor.
- Symbols and spaces still become underscores, so ids that differ only in them (`a/b`, `a.b`) share a link. The SVG now links only the first of the two cards, instead of opening the wrong contents from the second, and the new warning `drill-anchor-shared` (KRS119) names the node left without a level of its own. A node whose id is `root` gets the same warning. In the app, a link to such an id (`#krs-system-a_b` for `a/b`) opens its node, as long as no other id of the model shares the link; when one does, the link opens the top level rather than the other node. This holds for an ASCII id too: with both `a_b` and `a/b` in the model, `#krs-system-a_b` opens the top level.
- `@karasu-tools/core` exports `modelAnchorIds` (every id of a model a link can name, by view) and `anchorIdIndex` (the id each link names), and the org compile result carries `anchorIds`.
