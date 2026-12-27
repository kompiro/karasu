---
"@karasu-tools/core": patch
"karasu": patch
---

In icon mode, a node's pictogram keeps its proportions on every card. It was squashed vertically on a card without a description and on deploy units, and stretched sideways on a wide deploy unit; the label beside it now sits at the same place on every card. A long label no longer runs under the annotation chip or the buttons in the card's top-right corner: the chip drops its text and keeps its icon first, and then the label is cut (#4358).
