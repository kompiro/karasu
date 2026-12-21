---
"@karasu-tools/core": patch
"karasu": patch
---

Compare mode now compares edges between the same two nodes one by one (#4102). A second edge that was added or removed shows as added or removed instead of unchanged, and an edge whose label or arrow kind changed shows as the old edge removed and the new one added. The Deploy view's one line per pair of containers is compared the same way (#4175). A service edge derived from domain edges shows as changed when its one domain edge is renamed or replaced, or when a second is added or removed, and lists each domain edge's state (#4179). Added, removed or changed edges are drawn as lines in their diff colour, not as wide bars, and a bent edge takes its diff colour too (#4173).
