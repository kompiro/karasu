---
"@karasu-tools/core": patch
"karasu": patch
---

Compare mode now compares edges between the same two nodes one by one (#4102). A second edge that was added or removed shows as added or removed instead of unchanged, and an edge whose label or arrow kind changed shows as the old edge removed and the new one added.
