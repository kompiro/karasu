---
"@karasu-tools/core": patch
"karasu": patch
---

An `edge#<id>` rule now styles a line that ends in another system, inside another service, or on a ghost card. Such a rule had no effect, and nothing said so. A line between domains of two services goes by the ids of the two domains, so `edge[to=Item]` now colors it also on a page where another card is called `Item`. Two such lines whose ends have the same ids, and which have no `#<id>` of their own, now raise the `ambiguous-edge-base` warning, as two lines between the cards of one system do (#4502)
