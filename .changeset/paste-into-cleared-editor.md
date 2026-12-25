---
"karasu": patch
"karasu-vscode": patch
---

Pasting an organization-only model into a cleared editor now opens the Org tab instead of staying on an empty System tab in the app `karasu serve` opens, and the VS Code preview follows the same edit (#4314). Edits that change the model but not the drawn level now reach the rest of the app too: the Group by menu, the facet controls, the outline and the CRUD matrix no longer keep the previous model until something redraws.
