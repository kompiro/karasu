---
"@karasu-tools/core": patch
"karasu": patch
---

A path import such as `import { Shop.Ordering.Payment } from "assembled.krs"` now shows the `label` and `description` that `Ordering` has in `assembled.krs`, also where that file puts `Ordering` together from two files (#4547). Before, it showed those of the declaration that had arrived there first, or none where that one had none.
