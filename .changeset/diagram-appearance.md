---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

Edges and ghost cards now look the same wherever they are drawn (#4019, #4023, #4055, #3495, #3660), and the ⊕/⊖ controls on a diagram have names for a screen reader (#4027).

- An edge to a system drawn on the left of its source now leaves and arrives on the sides that face each other. It used to run through both cards, which hid the arrowhead.
- The cards of a ghost system and the ghost entities of the entity view take the colours of the node they show, the author's style rules included. They used to be grey.
- Where one `->` and one `-->` join a card and a ghost, the sync edge is solid and the async one dashed. Both used to be drawn alike.
- On a service's page, an edge that arrives from a ghost system follows the style rules for that edge, and an edge from the service to a ghost user points at the user.
- An arrowhead keeps its size when its line widens, such as under the pointer in the app.
- `compile()` with the `viewPath` of a system draws the edges that its domains imply, as the root view does.
- The ids of the arrowheads in an SVG now name the colour and the width of the line (`arrow-_23666666-1_2e5`). `arrow-default` is gone.
