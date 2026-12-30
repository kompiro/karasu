---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": minor
---

A node card now shows as much of its `description` as its lines hold (#3035). It used to cut the text at 50 characters first, which left most of the second line empty, and most of the third on a card in icon mode. Text that does not fit still ends in `…`, and the detail panel still has all of it. `NodeMetadata.descriptionSummary` is now the whole first line without its Markdown marks, not its first 50 characters.
