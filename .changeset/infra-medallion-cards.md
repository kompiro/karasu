---
"@karasu-tools/core": minor
"karasu": minor
---

`database`, `queue` and `storage` are now drawn like `user`: a rounded card with a small cylinder, horizontal cylinder or cloud in a circle on its top edge, instead of a cylinder or cloud stretched to the size of the node. The picture keeps its proportions however wide the card is. The shape keywords `cylinder`, `queue` and `cloud` keep their names and change their drawing, so `resource[table]`, `resource[queue]`, `resource[storage]` and any stylesheet of yours that uses these keywords look different too; `hexagon` does not change. These cards are about 13px taller with a short label. An edge that arrives at the middle of the top of such a card, a `user` card included, now ends on the circle instead of beside it, and no edge runs behind the circle. In shape mode, a card of these four kinds that is too narrow for its badge gets wider, so the badge no longer covers the circle. (#4376)
