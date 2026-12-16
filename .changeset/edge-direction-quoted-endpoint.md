---
"karasu": patch
"karasu-vscode": patch
---

Picking a direction for an edge in the preview (right-click an edge) now updates the rule it wrote before when an endpoint's id contains `{` or `}`, instead of adding another one each time (#3524). It no longer changes text inside a quoted name, a string value or a comment that happens to look like the rule, and the pick takes effect when a later hand-written rule for the same edge also sets its direction.
