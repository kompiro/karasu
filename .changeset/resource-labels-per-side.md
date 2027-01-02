---
"@karasu-tools/core": patch
"karasu": patch
---

Comparing two models labels each `resource` card on a domain's page from the model it comes from. A removed card was drawn with the label its table or client storage has in the new model, or with its bare id when that is gone; a kept card whose table or storage was relabelled showed the new label but counted as unchanged, and is now marked as changed (#4551).
