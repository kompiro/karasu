---
"karasu": patch
"karasu-vscode": patch
---

Picking a direction for an edge in the preview (right-click an edge) now takes effect when a later rule in the style sheet also sets that edge's direction, and no longer changes text inside a quoted name, a string value or a comment that happens to look like the rule. In VS Code, which writes the sheet to disk, a second pick for an edge whose endpoint id contains `{` or `}` updates the rule instead of adding another one (#3524).
