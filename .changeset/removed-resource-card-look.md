---
"@karasu-tools/core": patch
"karasu": patch
---

Compare mode draws what only the old version has as the old version's own page draws it. The card of a removed `resource` keeps its colours, shape, badge and column, where it was drawn in a grey fallback or with the look of another reference to the same table or of an entity of that name. A removed card also keeps its own facets, boundary and team where another node has taken its id. The page of a removed domain or service keeps the frames around its cards, and a removed system keeps its `grid-columns` (#4552).
