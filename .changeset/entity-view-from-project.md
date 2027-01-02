---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": patch
---

In `karasu serve` and the VS Code preview, the entity view of a domain is now drawn from the whole project, as the other diagrams are, and no longer from the open file alone (#4533). A domain declared in an imported file gets the Entities toggle, and a relation to an entity of another file draws its ghost card instead of disappearing. While the project has an error, the view keeps its last drawing. `compile` and `compileProject` return the view as `entityView` when `viewPath` names a domain that owns entities.
