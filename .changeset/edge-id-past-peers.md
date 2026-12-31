---
"@karasu-tools/core": patch
"karasu": patch
---

An `edge#<id>` rule now styles a line that ends in another system, inside another service, or on a ghost card. Such a rule had no effect, and nothing said so. Two such lines with the same ends and no id of their own now raise the `ambiguous-edge-base` warning, as two lines between the cards of one system do (#4502)
