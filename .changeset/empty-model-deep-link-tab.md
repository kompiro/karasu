---
"karasu": patch
---

In the web app `karasu serve` opens, a link to a tab (such as `#krs-matrix`) now opens that tab for a model with no systems and no teams too, such as an empty or deploy-only file (#3285). Before, the tab was lost, and it opened by itself once a service was added.
