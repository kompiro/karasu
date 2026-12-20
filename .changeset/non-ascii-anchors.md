---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

A link to a node with a Japanese or other non-ASCII id opens that node (#4138).

- In the SVG with all views, two nodes whose ids have the same number of characters (`編集`, `公開`) shared one link, so one card opened the other's contents. The link now keeps the letters and digits of every script: `#krs-system-編集`.
- In the app, reloading the page, going Back or Forward, or opening a shared link while inside such a node returned to the top level. It now opens the node.
- Links to ASCII ids are unchanged. An old link in which a non-ASCII id had become underscores (`#krs-system-__`) opens the top level.
- Symbols and spaces still become underscores, so ids that differ only in them (`a/b`, `a.b`) share a link. The SVG now links only the first of the two cards, instead of opening the wrong contents from the second, and the new warning `drill-anchor-shared` (KRS119) names the node left without a level of its own. A node whose id is `root` gets the same warning. In the app, such a link still opens the top level, or the node whose id is exactly `a_b` if there is one.
