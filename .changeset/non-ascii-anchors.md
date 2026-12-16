---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

A link to a node with a Japanese or other non-ASCII id opens that node (#4138).

- In the SVG with all views, two nodes whose ids have the same number of characters (`編集`, `公開`) shared one link, so one card opened the other's contents. The link now keeps the letters and digits of every script: `#krs-system-編集`.
- In the app, reloading the page, going Back or Forward, or opening a shared link while inside such a node returned to the top level. It now opens the node.
- Links to ASCII ids are unchanged. An old link in which a non-ASCII id had become underscores (`#krs-system-__`) opens the top level.
- Ids that differ only in symbols (`a/b`, `a.b`) still share a link. The SVG now links only the first of the two cards, instead of opening the wrong contents from the second.
