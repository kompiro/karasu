---
"@karasu-tools/core": patch
"karasu": patch
---

The edges of a dependency cycle go around the cards between their two ends, with or without Group by. They were straight lines, so a card in between looked like their end, and two services that call each other had both edges on one line (#4385).
